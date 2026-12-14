import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { LigaturesAddon } from "@xterm/addon-ligatures";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import {
  spawnPty,
  writePty,
  resizePty,
  killPty,
  onPtyOutput,
} from "./ptyClient";
import { openUrl } from "@tauri-apps/plugin-opener";
import { sendPaneNotification } from "./notifications";
import { themes, Settings } from "./theme";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useAppStore } from "./store";

export interface TerminalInstance {
  terminal: Terminal;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  webglAddon?: WebglAddon;
  domElement: HTMLElement;
  ghostElement: HTMLElement;
  ptyId: string | null;
  unlisten: (() => void) | null;
  unlistenExit: (() => void) | null;
  cwdInterval: number;
  disposed: boolean;
  watched: boolean;
  tabId: string;
  paneId: string;
  cwd?: string;
  currentSuggestion?: string;
  // Write buffering for PTY input
  writeBuffer: string[];
  writeBufferTimer: number | null;
  suggestionDebounceTimer: number | null;
  // Output batching to avoid DOM thrash when backend emits bursts
  outputBuffer: string;
  outputFrameRequested: boolean;
  decoder: TextDecoder;
  // Performance tracking
  bytesReceived: number;
  rateWindowStart: number;
  rateCheckTimer: number;
  webglDisabledForLoad: boolean;
}

const registry = new Map<string, TerminalInstance>();

// Global WebGL context tracking to avoid exceeding browser limits (and causing context loss)
let activeWebGLContexts = 0;
const MAX_WEBGL_CONTEXTS = 1; // conservative default for old integrated GPUs

export const TerminalRegistry = {
  get: (paneId: string) => registry.get(paneId),

  create: (
    paneId: string,
    tabId: string,
    initialCwd: string,
    settings: Settings,
  ) => {
    if (registry.has(paneId)) return registry.get(paneId)!;

    const themeColors =
      themes[settings.themeId]?.colors || themes["default"].colors;

    const terminal = new Terminal({
      fontFamily: settings.fontFamily,
      fontSize: settings.fontSize,
      cursorStyle: settings.cursorStyle,
      cursorBlink: settings.cursorBlink,
      theme: { ...themeColors },
      allowProposedApi: true,
    });

    const domElement = document.createElement("div");
    domElement.className = "w-full h-full";
    // Important: we don't apply paddings here if the parent does, but we can just use 100%

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    terminal.loadAddon(fitAddon);
    terminal.loadAddon(searchAddon);

    terminal.open(domElement);

    // Ligatures addon MUST be loaded after open
    try {
      const ligaturesAddon = new LigaturesAddon();
      terminal.loadAddon(ligaturesAddon);
    } catch (err) {
      console.warn("Failed to load ligatures addon:", err);
    }

    // WebLinks addon
    const webLinksAddon = new WebLinksAddon((event, uri) => {
      event.preventDefault();
      openUrl(uri).catch((err: any) =>
        console.error("Failed to open URL:", err),
      );
    });
    terminal.loadAddon(webLinksAddon);

    const ghostElement = document.createElement("div");
    ghostElement.style.position = "absolute";
    ghostElement.style.pointerEvents = "none";
    ghostElement.style.color = "#666";
    ghostElement.style.whiteSpace = "pre";
    ghostElement.style.zIndex = "10";
    ghostElement.style.fontFamily = settings.fontFamily;
    ghostElement.style.fontSize = `${settings.fontSize}px`;
    ghostElement.style.lineHeight = "normal";

    // We wrap domElement and ghostElement in a container so we can position ghost text
    const containerElement = document.createElement("div");
    containerElement.style.position = "relative";
    containerElement.style.width = "100%";
    containerElement.style.height = "100%";
    containerElement.appendChild(domElement);
    containerElement.appendChild(ghostElement);

    const instance: TerminalInstance = {
      terminal,
      fitAddon,
      searchAddon,
      domElement: containerElement,
      ghostElement,
      ptyId: null,
      unlisten: null,
      unlistenExit: null,
      cwdInterval: 0,
      disposed: false,
      watched: false,
      tabId,
      paneId,
      writeBuffer: [],
      writeBufferTimer: null,
      suggestionDebounceTimer: null,
      outputBuffer: '',
      outputFrameRequested: false,
      decoder: new TextDecoder(),
      // performance tracking
      bytesReceived: 0,
      rateWindowStart: Date.now(),
      rateCheckTimer: 0,
      webglDisabledForLoad: false,
    };
    registry.set(paneId, instance);

    // Try to load WebGL addon for GPU-accelerated rendering (if enabled in settings)
    requestAnimationFrame(() => {
      if (instance.disposed) return;

      // Respect user setting to disable WebGL if present
      const settings = useAppStore.getState().settings;
      if (!settings.useWebGL) {
        console.log('WebGL disabled in settings; using DOM renderer for pane:', paneId);
        return;
      }

      // Only allow WebGL on the active tab to avoid creating many contexts
      const activeTab = useAppStore.getState().activeTabId;
      if (tabId !== activeTab) {
        console.log('Skipping WebGL for background tab:', tabId, paneId);
        return;
      }

      // Enforce global cap
      if (activeWebGLContexts >= MAX_WEBGL_CONTEXTS) {
        console.warn('Global WebGL context cap reached; skipping WebGL for pane:', paneId);
        return;
      }

      // Quick capability test: attempt to create a small WebGL context
      const canCreateWebGL = (() => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const gl = (canvas.getContext('webgl2') as WebGL2RenderingContext) || (canvas.getContext('webgl') as WebGLRenderingContext);
          if (!gl) return false;
          // Optionally check for obvious software renderers (some Linux setups)
          try {
            const renderer = (gl.getParameter as any)(gl.RENDERER);
            if (renderer && typeof renderer === 'string' && /llvmpipe|software/i.test(renderer)) {
              return false;
            }
          } catch (e) {
            // ignore renderer probe failures
          }
          return true;
        } catch (e) {
          return false;
        }
      })();

      if (!canCreateWebGL) {
        console.warn('WebGL context creation failed — falling back to DOM renderer for pane:', paneId);
        // Automatically disable WebGL globally to avoid repeated attempts and flicker
        try {
          useAppStore.getState().updateSettings({ useWebGL: false });
        } catch (e) {
          // ignore
        }
        return;
      }

      try {
        const webglAddon = new WebglAddon();
        terminal.loadAddon(webglAddon);
        instance.webglAddon = webglAddon;
        activeWebGLContexts++;
        console.log("WebGL renderer enabled for pane:", paneId);

        // Monitor context loss on the terminal's canvas if possible
        try {
          const canvas = terminal.element?.querySelector('canvas');
          if (canvas) {
            canvas.addEventListener('webglcontextlost', () => {
              console.warn('webglcontextlost event received for pane:', paneId);
              try { useAppStore.getState().updateSettings({ useWebGL: false }); } catch (e) {}
            });
          }
        } catch (e) {}
      } catch (err) {
        console.warn(
          "WebGL rendering unavailable (fallback to DOM):",
          err,
        );
        // Fallback to DOM renderer is automatic
      }
    });

    // Title change sync
    terminal.onTitleChange((title) => {
      if (title && title.trim().length > 0) {
        useAppStore.getState().updateTabTitle(tabId, title);
      }
    });

    // Bell detection — fire notification if this pane is watched
    terminal.onBell(() => {
      if (instance.watched) {
        const settings = useAppStore.getState().settings;
        if (settings.notificationsEnabled) {
          sendPaneNotification(
            tabId,
            paneId,
            "Terminal Bell",
            `A terminal in your workspace needs attention.`,
          );
        }
      }
    });

    // Custom Key Handler
    terminal.attachCustomKeyEventHandler((event) => {
      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;

      // Copy (Ctrl+Shift+C or Cmd+C)
      if (
        (!isMac &&
          event.ctrlKey &&
          event.shiftKey &&
          event.key.toLowerCase() === "c") ||
        (isMac && event.metaKey && event.key.toLowerCase() === "c")
      ) {
        if (event.type === "keydown") {
          const selection = terminal.getSelection();
          if (selection) {
            navigator.clipboard.writeText(selection);
            terminal.clearSelection();
          }
        }
        return false;
      }

      // Smart Ctrl+C (Copy if selected, else interrupt)
      if (
        !isMac &&
        event.ctrlKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "c"
      ) {
        const settings = useAppStore.getState().settings;
        if (settings.smartCtrlC) {
          const selection = terminal.getSelection();
          if (selection) {
            if (event.type === "keydown") {
              navigator.clipboard.writeText(selection);
              terminal.clearSelection();
            }
            return false; // prevent default, don't send interrupt
          } else {
            // No selection: send a SIGINT to the backend PTY (best-effort)
            if (event.type === "keydown") {
              if (instance.ptyId) {
                invoke('send_signal', { id: instance.ptyId, sig: 'SIGINT' }).catch((err) => console.error('Failed to send SIGINT:', err));
              }
            }
            return false; // prevent default browser behavior
          }
        }
      }

      // Paste (Ctrl+Shift+V or Cmd+V or Ctrl+V)
      if (
        (!isMac &&
          event.ctrlKey &&
          event.shiftKey &&
          event.key.toLowerCase() === "v") ||
        (!isMac &&
          event.ctrlKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === "v") ||
        (isMac && event.metaKey && event.key.toLowerCase() === "v")
      ) {
        if (event.type === "keydown") {
          navigator.clipboard
            .readText()
            .then((text) => {
              if (instance.ptyId) {
                const encoder = new TextEncoder();
                writePty(instance.ptyId, encoder.encode(text));
              }
            })
            .catch((err) => console.error("Paste failed:", err));
        }
        return false;
      }

      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod) {
        const key = event.key.toLowerCase();

        // Terminal Search (Ctrl+F or Cmd+F)
        if (key === "f") {
          if (event.type === "keydown") {
            event.preventDefault();
            event.stopPropagation();
            useAppStore.getState().setSearchPane(paneId);
          }
          return false;
        }

        if (
          ["t", "w", "d", "k", ","].includes(key) ||
          (key >= "1" && key <= "9")
        ) {
          if (event.type === "keydown") {
            event.preventDefault();
            event.stopPropagation();
            const state = useAppStore.getState();
            if (key === "t") state.addTab();
            else if (key === "w") {
              if (state.activeTabId && paneId) state.closePane(paneId);
            } else if (key === "d") {
              if (state.activeTabId && paneId)
                state.splitPane(event.shiftKey ? "horizontal" : "vertical");
            } else if (key === "k") state.toggleWorkspaceSwitcher();
            else if (key === ",") state.toggleSettings();
            else if (key >= "1" && key <= "9") {
              const idx = parseInt(key) - 1;
              if (state.tabs[idx]) state.setActiveTab(state.tabs[idx].id);
            }
          }
          return false;
        }
      }
      return true;
    });

    const encoder = new TextEncoder();
    
    // PTY write buffering helper for bursty input (e.g. paste)
    const flushWriteBuffer = () => {
      if (instance.writeBuffer.length > 0 && instance.ptyId) {
        const combined = instance.writeBuffer.join("");
        instance.writeBuffer = [];
        instance.writeBufferTimer = null;
        writePty(instance.ptyId, encoder.encode(combined));
      }
    };

    const bufferedWrite = (data: string) => {
      // Single-character typing should go through immediately for low-latency feel.
      if (data.length === 1 && data !== "\r" && instance.ptyId) {
        writePty(instance.ptyId, encoder.encode(data));
        return;
      }
      instance.writeBuffer.push(data);
      if (instance.writeBufferTimer === null) {
        instance.writeBufferTimer = window.setTimeout(flushWriteBuffer, 4);
      }
    };

    terminal.onData((data) => {
      if (instance.ptyId) {
        if (data === "\r") {
          // User hit enter, extract the command from the current line
          if (instance.writeBufferTimer !== null) {
            clearTimeout(instance.writeBufferTimer);
            flushWriteBuffer();
          }
          
          const buffer = terminal.buffer.active;
          const lineY = buffer.cursorY + buffer.baseY;
          const line = buffer.getLine(lineY);
          if (line) {
            const text = line.translateToString(true);
            const match = text.match(/(?:[\$#>%]|\u27F6)\s+(.*)$/);
            let cmd = match ? match[1] : text.trim();
            if (cmd) {
              invoke("save_command", {
                cwd: instance.cwd || ".",
                command: cmd,
              }).catch(console.error);

            }
          }
          // Clear suggestion
          instance.currentSuggestion = undefined;
          instance.ghostElement.textContent = "";
          
          bufferedWrite(data);

          // Keep keyboard focus on the active terminal after command submit.
          // This fixes cases where focus is dropped after Enter and users must click again.
          const state = useAppStore.getState();
          const activeTab = state.activeTabId;
          const activePane = state.tabs.find(t => t.id === tabId)?.activePaneId;
          const searchOpenForThisPane = state.searchPaneId === paneId;
          if (activeTab === tabId && activePane === paneId && !searchOpenForThisPane) {
            requestAnimationFrame(() => {
              try {
                terminal.focus();
              } catch (e) {
                // ignore
              }
            });
          }
        } else if (
          (data === "\t" || data === "\x1b[C") &&
          instance.currentSuggestion
        ) {
          // Tab or Right-Arrow completes the suggestion
          if (instance.writeBufferTimer !== null) {
            clearTimeout(instance.writeBufferTimer);
            flushWriteBuffer();
          }
          writePty(instance.ptyId, encoder.encode(instance.currentSuggestion));
          instance.currentSuggestion = undefined;
          instance.ghostElement.textContent = "";
          return;
        } else {
          bufferedWrite(data);
        }
      }
    });

    // LRU cache for suggestions (max 50 entries)
    const suggestionCache = new Map<string, string[]>();
    const suggestionCacheOrder: string[] = [];
    const maxCacheSize = 50;

    const getSuggestionCached = async (cwd: string, prefix: string): Promise<string[]> => {
      const key = `${cwd}:${prefix}`;
      if (suggestionCache.has(key)) {
        return suggestionCache.get(key)!;
      }
      
      const suggestions = await invoke<string[]>("get_suggestions", {
        cwd,
        prefix,
      });
      
      suggestionCache.set(key, suggestions || []);
      suggestionCacheOrder.push(key);
      
      if (suggestionCacheOrder.length > maxCacheSize) {
        const oldest = suggestionCacheOrder.shift();
        if (oldest) suggestionCache.delete(oldest);
      }
      
      return suggestions || [];
    };

    let suggestionDebounceTimer: number | null = null;
    const updateGhostText = async () => {
      if (!instance.ptyId) return;
      const buffer = terminal.buffer.active;
      const lineY = buffer.cursorY + buffer.baseY;
      const line = buffer.getLine(lineY);

      instance.ghostElement.textContent = "";
      instance.currentSuggestion = undefined;

      if (line) {
        const text = line.translateToString(true);
        const match = text.match(/(?:[\$#>%]|\u27F6)\s+(.*)$/);

        // Only fetch suggestions if we are at the end of the line
        if (match && buffer.cursorX >= text.length) {
          const prefix = match[1];
          if (prefix.length > 1) {
            try {
              const suggestions = await getSuggestionCached(instance.cwd || ".", prefix);
              if (suggestions && suggestions.length > 0) {
                const suggestion = suggestions[0];
                const remaining = suggestion.substring(prefix.length);
                if (remaining.length > 0) {
                  instance.currentSuggestion = remaining;

                  // Position the ghost text exactly over the cursor using requestAnimationFrame
                  requestAnimationFrame(() => {
                    if (instance.currentSuggestion !== remaining) return;
                    const cursorNode =
                      terminal.element?.querySelector(".xterm-cursor");
                    if (cursorNode) {
                      const rect = cursorNode.getBoundingClientRect();
                      const termRect =
                        instance.domElement.getBoundingClientRect();
                      instance.ghostElement.textContent = remaining;
                      instance.ghostElement.style.left = `${rect.left - termRect.left}px`;
                      instance.ghostElement.style.top = `${rect.top - termRect.top}px`;
                    }
                  });
                }
              }
            } catch (e) {
              // Ignore
            }
          }
        }
      }
    };

    terminal.onCursorMove(() => {
      if (suggestionDebounceTimer !== null) {
        clearTimeout(suggestionDebounceTimer);
      }
      // Slightly increased debounce and require at least 2 characters to query suggestions
      suggestionDebounceTimer = window.setTimeout(() => {
        updateGhostText().catch(console.error);
        suggestionDebounceTimer = null;
        instance.suggestionDebounceTimer = null;
      }, 200);
      instance.suggestionDebounceTimer = suggestionDebounceTimer;
    });

    (async () => {
      try {
        instance.ptyId = await spawnPty(
          initialCwd || ".",
          settings.promptStyle,
        );
        if (instance.disposed) {
          killPty(instance.ptyId);
          return;
        }

        instance.unlisten = await onPtyOutput(instance.ptyId, (bytes) => {
          try {
            // Performance: track incoming bytes and batch writes to a single terminal.write per RAF.
            instance.bytesReceived += bytes.length;

            const chunk = instance.decoder.decode(bytes, { stream: true });

            // Fast path for interactive echo: tiny chunks are written immediately.
            if (!instance.outputFrameRequested && instance.outputBuffer.length === 0 && chunk.length <= 8) {
              instance.terminal.write(chunk);
            } else {
              instance.outputBuffer += chunk;
            }

            if (!instance.outputFrameRequested && instance.outputBuffer.length > 0) {
              instance.outputFrameRequested = true;
              requestAnimationFrame(() => {
                try {
                  if (instance.outputBuffer.length > 0) {
                    instance.terminal.write(instance.outputBuffer);
                  }
                } catch (e) {
                  console.error('Terminal write failed:', e);
                } finally {
                  instance.outputBuffer = '';
                  instance.outputFrameRequested = false;
                }
              });
            }

            // Start a rate check timer if not present
            if (!instance.rateCheckTimer) {
              instance.rateWindowStart = Date.now();
              instance.rateCheckTimer = window.setInterval(() => {
                try {
                  const now = Date.now();
                  const elapsed = Math.max(1, now - instance.rateWindowStart);
                  const bytes = instance.bytesReceived;
                  const rateBps = (bytes / (elapsed / 1000)); // bytes per second
                  // thresholds
                  const DISABLE_WEBGL_RATE = 200 * 1024; // 200 KB/s
                  const ENABLE_WEBGL_RATE = 50 * 1024; // 50 KB/s

                  // If currently using WebGL and rate is too high, disable it for this pane
                  if (instance.webglAddon && rateBps > DISABLE_WEBGL_RATE) {
                    try {
                      (instance.webglAddon as any).dispose?.();
                    } catch (e) {}
                    instance.webglAddon = undefined;
                    instance.webglDisabledForLoad = true;
                    if (activeWebGLContexts > 0) activeWebGLContexts--;
                    console.warn('Disabling WebGL for pane due to high output rate:', instance.paneId, rateBps);
                  }

                  // If WebGL was disabled automatically and rate drops below re-enable threshold, try to re-enable
                  if (!instance.webglAddon && instance.webglDisabledForLoad && rateBps < ENABLE_WEBGL_RATE) {
                    const settings = useAppStore.getState().settings;
                    const activeTab = useAppStore.getState().activeTabId;
                    if (settings.useWebGL && instance.tabId === activeTab && activeWebGLContexts < MAX_WEBGL_CONTEXTS) {
                      try {
                        const webglAddon = new WebglAddon();
                        instance.terminal.loadAddon(webglAddon);
                        instance.webglAddon = webglAddon;
                        instance.webglDisabledForLoad = false;
                        activeWebGLContexts++;
                        console.log('Re-enabled WebGL for pane after quiet period:', instance.paneId);
                      } catch (e) {
                        // keep disabled
                        instance.webglDisabledForLoad = true;
                      }
                    }
                  }

                  // Reset counters every second window
                  instance.bytesReceived = 0;
                  instance.rateWindowStart = Date.now();
                } catch (e) {
                  // ignore
                }
              }, 1000);
            }

          } catch (e) {
            // Fallback to direct write if decoding fails
            try { instance.terminal.write(bytes); } catch (e) { /* ignore */ }
          }
        });

        // Listen for process exit — notify if watched and runtime exceeds threshold
        const exitUnlisten = await listen<number>(
          `pty-exited-${instance.ptyId}`,
          (event) => {
            const runtimeSecs = event.payload;
            if (instance.watched) {
              const settings = useAppStore.getState().settings;
              if (
                settings.notificationsEnabled &&
                runtimeSecs >= settings.notificationMinRuntime
              ) {
                sendPaneNotification(
                  tabId,
                  paneId,
                  "Process Finished",
                  `A long-running process exited after ${runtimeSecs}s.`,
                );
              }
            }

          },
        );
        instance.unlistenExit = exitUnlisten;

        resizePty(instance.ptyId, terminal.rows, terminal.cols);
      } catch (err) {
        console.error("Failed to spawn PTY:", err);
        terminal.write(`\r\n\x1b[31mFailed to spawn PTY: ${err}\x1b[0m\r\n`);
      }
    })();

    instance.cwdInterval = window.setInterval(async () => {
      try {
        if (instance.disposed || !instance.ptyId) return;
        const activeTabId = useAppStore.getState().activeTabId;
        // Only poll CWD for panes that are in the active tab to reduce IPC on old machines
        if (activeTabId !== tabId) return;

        // Skip polling if output rate is very high (avoid adding IPC under load)
        if (instance.rateWindowStart && instance.bytesReceived > 50 * 1024) return;

        const currentCwd = await invoke<string>("get_pty_cwd", {
          id: instance.ptyId,
        });
        if (currentCwd && currentCwd !== ".") {
          instance.cwd = currentCwd;
          useAppStore.getState().updatePaneCwd(paneId, currentCwd);
        }
      } catch (e) {
        // ignore polling errors
      }
    }, 10000); // reduced poll frequency to 10s to lower IPC pressure

    return instance;
  },

  destroy: (paneId: string) => {
    const instance = registry.get(paneId);
    if (instance) {
      instance.disposed = true;
      window.clearInterval(instance.cwdInterval);
      if (instance.writeBufferTimer !== null) {
        clearTimeout(instance.writeBufferTimer);
      }
      if (instance.suggestionDebounceTimer !== null) {
        clearTimeout(instance.suggestionDebounceTimer);
      }
      if (instance.rateCheckTimer) {
        clearInterval(instance.rateCheckTimer);
        instance.rateCheckTimer = 0;
      }
      if (instance.unlisten) instance.unlisten();
      if (instance.unlistenExit) instance.unlistenExit();
      if (instance.ptyId) killPty(instance.ptyId).catch(() => {});

      // Dispose WebGL addon and decrement global count
      if (instance.webglAddon) {
        try {
          (instance.webglAddon as any).dispose?.();
        } catch (e) {}
        instance.webglAddon = undefined;
        if (activeWebGLContexts > 0) activeWebGLContexts--;
      }

      instance.terminal.dispose();
      try { instance.domElement.remove(); } catch (e) {}
      registry.delete(paneId);
    }
  },

  destroyAllExcept: (activePaneIds: Set<string>) => {
    // Snapshot keys to avoid mutation-while-iterating issues when destroying entries
    for (const paneId of Array.from(registry.keys())) {
      if (!activePaneIds.has(paneId)) {
        TerminalRegistry.destroy(paneId);
      }
    }
  },

  updateSettings: (settings: Settings) => {
    const themeColors =
      themes[settings.themeId]?.colors || themes["default"].colors;

    // Update basic terminal options
    for (const instance of registry.values()) {
      instance.terminal.options.fontFamily = settings.fontFamily;
      instance.terminal.options.fontSize = settings.fontSize;
      instance.terminal.options.cursorStyle = settings.cursorStyle;
      instance.terminal.options.cursorBlink = settings.cursorBlink;
      instance.terminal.options.theme = { ...themeColors };

      // Handle WebGL enable/disable at runtime
      try {
        if (!settings.useWebGL) {
          if (instance.webglAddon) {
            try {
              (instance.webglAddon as any).dispose?.();
            } catch (e) {
              // ignore
            }
            instance.webglAddon = undefined;
            if (activeWebGLContexts > 0) activeWebGLContexts--;
            console.log('Disabled WebGL renderer for pane:', instance.paneId);
          }
        } else {
          // Try to enable for instances that don't have it yet — but only on active tab and within cap
          const activeTab = useAppStore.getState().activeTabId;
          if (!instance.webglAddon && instance.tabId === activeTab && activeWebGLContexts < MAX_WEBGL_CONTEXTS) {
            try {
              const webglAddon = new WebglAddon();
              instance.terminal.loadAddon(webglAddon);
              instance.webglAddon = webglAddon;
              activeWebGLContexts++;
              console.log('Enabled WebGL renderer for pane:', instance.paneId);
            } catch (e) {
              console.warn('Failed to enable WebGL at runtime for pane:', instance.paneId, e);
              // disable global setting to prevent repeated attempts
              useAppStore.getState().updateSettings({ useWebGL: false });
            }
          }
        }
      } catch (e) {
        // swallow runtime toggling errors
      }
    }
  },

  setWatched: (paneId: string, watched: boolean) => {
    const instance = registry.get(paneId);
    if (instance) {
      instance.watched = watched;
    }
  },

  isWatched: (paneId: string): boolean => {
    return registry.get(paneId)?.watched ?? false;
  },
};
