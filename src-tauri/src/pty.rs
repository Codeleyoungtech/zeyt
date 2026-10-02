use portable_pty::{native_pty_system, CommandBuilder, PtySize, MasterPty, Child};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{LazyLock, Mutex};
use std::time::Instant;
use tauri::Emitter;
use uuid::Uuid;

/// Holds the master PTY handle (for resize), writer (for input), and child process (for kill).
#[allow(dead_code)]
struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    spawned_at: Instant,
    initial_cwd: String,
    cwd_file: Option<String>,
}

static PTY_REGISTRY: LazyLock<Mutex<HashMap<String, PtySession>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Spawns a new PTY session and returns its UUID.
///
/// Tries to choose a sensible shell per-platform. Emits `pty-output-{id}` events with `Vec<u8>` payloads.
#[tauri::command]
pub fn spawn_pty(app: tauri::AppHandle, cwd: String, prompt_style: String) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();

    // Platform-aware default shell selection
    let shell = if cfg!(target_os = "windows") {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    } else if cfg!(target_os = "macos") {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string())
    } else {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string())
    };

    let pty_system = native_pty_system();

    let pty_size = PtySize {
        rows: 24,
        cols: 80,
        pixel_width: 0,
        pixel_height: 0,
    };

    let pair = pty_system
        .openpty(pty_size)
        .map_err(|e| format!("Failed to open PTY: {}", e))?;

    let mut cmd = CommandBuilder::new(&shell);
    cmd.cwd(&cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn command: {}", e))?;

    // Drop slave — we only interact via the master side
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Failed to clone reader: {}", e))?;

    let mut writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Failed to take writer: {}", e))?;

    // Prepare a per-pty tracking file in the system temp dir to track CWD changes.
    let cwd_file_path = std::env::temp_dir().join(format!("zeyt-{}.cwd", id));
    let cwd_file_str = cwd_file_path.to_string_lossy().to_string();

    // Write the initial cwd to the tracking file so it's immediately available
    let _ = std::fs::write(&cwd_file_path, cwd.as_bytes());

    // Inject prompt override and tracking code per-platform.
    // Be conservative: only add tracking that is best-effort and does not crash the shell.
    #[cfg(not(target_os = "windows"))]
    {
        // For bash/zsh: try to update PROMPT_COMMAND (bash) or precmd (zsh) to write cwd
        let inject = format!(
            "export ZEYT_CWD_TRACK_FILE=\"{}\"\n\n\n# Try to keep existing PROMPT_COMMAND and append our tracker for bash\nif [ -n \"$BASH_VERSION\" ]; then\n  if [ -z \"$PROMPT_COMMAND\" ]; then\n    PROMPT_COMMAND=\"pwd > \"$ZEYT_CWD_TRACK_FILE\"\"\n  else\n    PROMPT_COMMAND=\"pwd > \"$ZEYT_CWD_TRACK_FILE\"; $PROMPT_COMMAND\"\n  fi\nfi\n\n# For zsh, create a precmd hook\nif [ -n \"$ZSH_VERSION\" ]; then\n  function zeyt_pre_cmd() {{ pwd > \"$ZEYT_CWD_TRACK_FILE\"; }}\n  autoload -Uz add-zsh-hook 2>/dev/null || true\n  if command -v add-zsh-hook >/dev/null 2>&1; then\n    add-zsh-hook precmd zeyt_pre_cmd 2>/dev/null || true\n  else\n    precmd_functions+=(zeyt_pre_cmd) 2>/dev/null || true\n  fi\nfi\n",
            cwd_file_str.replace("$", "\\$")
        );
        let _ = writer.write_all(inject.as_bytes());
    }

    #[cfg(target_os = "windows")]
    {
        // For PowerShell we set an env var and attempt to set a global prompt function that writes cwd.
        // This will be best-effort; if the user's profile already defines prompt, it may be overridden.
        let escaped = cwd_file_str.replace("\\", "\\\\");
        let inject = format!(
            "$env:ZEYT_CWD_TRACK_FILE = '{}';\nfunction global:prompt {{\n  try {{ Set-Content -LiteralPath $env:ZEYT_CWD_TRACK_FILE -Value (Get-Location).Path -ErrorAction SilentlyContinue }} catch {{ }}\n  return \"PS> \"\n}}\n",
            escaped
        );
        let _ = writer.write_all(inject.as_bytes());
    }

    // Optionally inject prompt style changes if requested (Unix only)
    if !cfg!(target_os = "windows") && prompt_style != "default" {
        let cmd = match prompt_style.as_str() {
            "minimal" => " export PS1='\\W ❯ '; export PROMPT='%1~ ❯ '; clear\r",
            "path" => " export PS1='\\w ❯ '; export PROMPT='%~ ❯ '; clear\r",
            "symbol" => " export PS1='❯ '; export PROMPT='❯ '; clear\r",
            _ => "",
        };
        if !cmd.is_empty() {
            let _ = writer.write_all(cmd.as_bytes());
        }
    }

    // Store session in registry
    {
        let mut registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
        registry.insert(
            id.clone(),
            PtySession {
                master: pair.master,
                writer,
                child,
                spawned_at: Instant::now(),
                initial_cwd: cwd.clone(),
                cwd_file: Some(cwd_file_str.clone()),
            },
        );
    }

    // Clone app handle for the reader thread so it's owned by the thread
    let thread_app = app.clone();
    let event_id = id.clone();
    let spawn_instant = Instant::now();

    // Spawn reader thread that emits output events. This thread will attempt to clean up the
    // registry entry if it detects EOF or an emit failure to avoid leaking sessions.
    std::thread::spawn(move || {
        let mut buf = [0u8; 65536];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break, // EOF
                Ok(n) => {
                    let data = buf[..n].to_vec();
                    let event_name = format!("pty-output-{}", event_id);
                    if thread_app.emit(&event_name, data).is_err() {
                        // If emitting to the frontend fails (app may be shutting down), stop the loop
                        break;
                    }
                }
                Err(_) => break,
            }
        }

        // Process exited or reader failed — emit exit event with runtime in seconds.
        // If emit fails, continue; we still attempt to tidy registry.
        let runtime_secs = spawn_instant.elapsed().as_secs();
        let exit_event = format!("pty-exited-{}", event_id);
        let _ = thread_app.emit(&exit_event, runtime_secs);

        // Ensure the PTY registry does not leak this session if it is still present.
        if let Ok(mut registry) = PTY_REGISTRY.lock() {
            if let Some(mut sess) = registry.remove(&event_id) {
                // best-effort: try to kill the child if it still exists
                let _ = sess.child.kill();
                let _ = sess.child.wait();
                // try to remove tracking file
                if let Some(f) = sess.cwd_file {
                    let _ = std::fs::remove_file(f);
                }
            }
        }
    });

    Ok(id)
}

/// Writes data to the PTY identified by `id`.
#[tauri::command]
pub fn write_pty(id: String, data: Vec<u8>) -> Result<(), String> {
    let mut registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
    let session = registry
        .get_mut(&id)
        .ok_or_else(|| format!("PTY session not found: {}", id))?;

    session
        .writer
        .write_all(&data)
        .map_err(|e| format!("Write error: {}", e))?;

    session
        .writer
        .flush()
        .map_err(|e| format!("Flush error: {}", e))?;

    Ok(())
}

/// Resizes the PTY identified by `id` to the given dimensions.
#[tauri::command]
pub fn resize_pty(id: String, rows: u16, cols: u16) -> Result<(), String> {
    let registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
    let session = registry
        .get(&id)
        .ok_or_else(|| format!("PTY session not found: {}", id))?;

    session
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Resize error: {}", e))?;

    Ok(())
}

/// Kills the PTY session identified by `id`, terminating the child process
/// and removing the session from the registry.
#[tauri::command]
pub fn kill_pty(id: String) -> Result<(), String> {
    let mut registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
    let mut session = registry
        .remove(&id)
        .ok_or_else(|| format!("PTY session not found: {}", id))?;

    // Kill the child process. This also causes the reader thread to get EOF and exit.
    session
        .child
        .kill()
        .map_err(|e| format!("Kill error: {}", e))?;

    // Wait for the child to fully terminate to avoid zombies
    let _ = session.child.wait();

    // Remove tracking file if present
    if let Some(f) = session.cwd_file {
        let _ = std::fs::remove_file(f);
    }

    // master + writer are dropped here when session goes out of scope

    Ok(())
}

/// Attempts to kill all active PTY sessions. Useful when the application is closing.
pub fn kill_all_ptys() {
    if let Ok(mut registry) = PTY_REGISTRY.lock() {
        // Drain the registry and attempt best-effort kills
        let sessions: Vec<(String, PtySession)> = registry.drain().collect();
        drop(registry);
        for (_id, mut sess) in sessions {
            let _ = sess.child.kill();
            let _ = sess.child.wait();
        }
    }
}

/// Gets the current working directory of the PTY session by inspecting /proc/{pid}/cwd or using best-effort fallsbacks
#[tauri::command]
pub fn get_pty_cwd(id: String) -> Result<String, String> {
    let registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
    if let Some(session) = registry.get(&id) {
        // First, try using the tracking file if present and readable
        if let Some(ref fpath) = session.cwd_file {
            if let Ok(s) = std::fs::read_to_string(fpath) {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Ok(trimmed.to_string());
                }
            }
        }

        // Next, try Linux /proc approach
        if let Some(pid) = session.child.process_id() {
            #[cfg(target_os = "linux")]
            {
                if let Ok(cwd) = std::fs::read_link(format!("/proc/{}/cwd", pid)) {
                    return Ok(cwd.to_string_lossy().to_string());
                }
            }

            // macOS: fall back to lsof -p <pid> and parse the cwd line (best-effort)
            #[cfg(target_os = "macos")]
            {
                use std::process::Command;
                if let Ok(output) = Command::new("lsof").args(["-p", &pid.to_string(), "-Fn"]).output() {
                    if output.status.success() {
                        let out = String::from_utf8_lossy(&output.stdout);
                        // 'n' lines include file paths; look for the first that is a directory and likely the cwd
                        for line in out.lines() {
                            if let Some(rest) = line.strip_prefix('n') {
                                // Heuristic: if path exists and is a dir, return it
                                if std::fs::metadata(rest).map(|m| m.is_dir()).unwrap_or(false) {
                                    return Ok(rest.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }

        // As a last resort return the initial cwd the PTY was spawned with
        return Ok(session.initial_cwd.clone());
    }
    Ok(".".to_string())
}

/// Exposed command to request a best-effort kill of all PTYs from the frontend
#[tauri::command]
pub fn kill_all_ptys_cmd() -> Result<(), String> {
    // Call the internal implementation which performs the actual draining and kills
    kill_all_ptys();
    Ok(())
}

/// Exposed command to send a signal (SIGINT/SIGTERM) to a specific PTY child process
#[tauri::command]
pub fn send_signal(id: String, sig: String) -> Result<(), String> {
    // Lock mutably because on some platforms we may call child.kill()
    let mut registry = PTY_REGISTRY.lock().map_err(|e| format!("Lock error: {}", e))?;
    let session = registry.get_mut(&id).ok_or_else(|| format!("PTY session not found: {}", id))?;

    #[cfg(unix)]
    {
        if let Some(pid) = session.child.process_id() {
            let signo = match sig.as_str() {
                "SIGINT" => libc::SIGINT,
                "SIGTERM" => libc::SIGTERM,
                _ => libc::SIGTERM,
            };
            let res = unsafe { libc::kill(pid as libc::pid_t, signo) };
            if res != 0 {
                return Err(format!("Failed to send signal {} to pid {}", signo, pid));
            }
            return Ok(());
        }
    }

    #[cfg(windows)]
    {
        // Windows: fall back to terminate the process (best-effort)
        session.child.kill().map_err(|e| format!("Kill error: {}", e))?;
        let _ = session.child.wait();
        return Ok(());
    }

    Err("Unable to send signal on this platform".to_string())
}
