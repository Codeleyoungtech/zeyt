mod pty;
mod settings;
mod workspaces;
mod history;

#[tauri::command]
fn get_cli_args() -> Vec<String> {
    std::env::args().collect()
}

#[tauri::command]
fn get_initial_cwd() -> String {
    let args: Vec<String> = std::env::args().collect();
    // Check if a path argument is provided (skip program name and known flags)
    for arg in args.iter().skip(1) {
        if !arg.starts_with('-') {
            // Argument is a path, not a flag
            return arg.clone();
        }
    }
    // Default to current working directory
    std::env::current_dir()
        .ok()
        .and_then(|p| p.to_str().map(|s| s.to_string()))
        .unwrap_or_else(|| String::from("."))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            history::init_history(app.handle());
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            pty::spawn_pty,
            pty::write_pty,
            pty::resize_pty,
            pty::kill_pty,
            pty::get_pty_cwd,
            pty::kill_all_ptys_cmd,
            pty::send_signal,
            settings::load_settings,
            settings::save_settings,
            workspaces::load_workspaces,
            workspaces::save_workspaces,
            settings::send_os_notification,
            history::save_command,
            history::get_suggestions,
            history::clear_history,
            get_cli_args,
            get_initial_cwd,
        ])
        // Ensure active PTYs are killed when the main window is closed to avoid orphaned processes.
        .on_window_event(|_window, event| {
            use tauri::WindowEvent;
            match event {
                WindowEvent::CloseRequested { .. } => {
                    // Best-effort background cleanup of PTYs when window close is requested.
                    // Do not block the close (prevent_close) — allow the OS/window manager to proceed.
                    // This avoids hangs on shutdown if cleanup stalls.
                    std::thread::spawn(|| {
                        pty::kill_all_ptys();
                    });
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
