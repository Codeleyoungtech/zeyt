import Titlebar from "./components/Titlebar";
import TabBar from "./components/TabBar";
import PaneTree from "./components/PaneTree";
import SettingsPanel from "./components/SettingsModal";
import CommandPalette from "./components/CommandPalette";
import ContextMenu from "./components/ContextMenu";
import QuickTerminal from "./components/QuickTerminal";
import WorkspaceSidebar from "./components/WorkspaceSwitcher";
import GPUFallbackBanner from "./components/GPUFallbackBanner";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore, PaneNode } from "./lib/store";
import { useEffect, useState } from "react";
import { TerminalRegistry } from "./lib/TerminalRegistry";
import { ensureNotificationPermission, setupNotificationFocusListener } from "./lib/notifications";
import { themes } from "./lib/theme";

function getLuminance(hex: string) {
  const rgb = parseInt(hex.replace('#', ''), 16);
  const r = (rgb >> 16) & 0xff;
  const g = (rgb >>  8) & 0xff;
  const b = (rgb >>  0) & 0xff;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export default function App() {
  const { tabs, workspaces, activeTabId, addTab, loadSettings, loadWorkspaces, toggleWorkspaceSwitcher, toggleSettings, settings, updatePaneCwd } = useAppStore();
  const [appWindow, setAppWindow] = useState<any>(null);

  useEffect(() => {
    // Initialize Tauri window only when running inside Tauri
    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI__) {
        const w = getCurrentWindow();
        setAppWindow(w);
      } else {
        setAppWindow(null);
      }
    } catch (e) {
      // getCurrentWindow can throw if Tauri metadata is unavailable in web context
      setAppWindow(null);
    }
  }, []);

  const handleResize = (direction: any) => (e: React.PointerEvent) => {
    if (!appWindow) return;
    e.preventDefault();
    e.stopPropagation();
    appWindow.startResizeDragging(direction);
  };

  // Initialize & Load CLI arguments
  useEffect(() => {
    loadSettings();
    loadWorkspaces();
    ensureNotificationPermission();
    setupNotificationFocusListener();

    // Load initial working directory from CLI arguments
    (async () => {
      try {
        const cwd = await invoke<string>("get_initial_cwd");
        if (cwd && cwd !== "." && activeTabId && tabs.length > 0) {
          const activeTab = tabs.find((t) => t.id === activeTabId);
          if (activeTab) {
            updatePaneCwd(activeTab.activePaneId, cwd);
          }
        }
      } catch (error) {
        console.warn("Could not get initial working directory:", error);
      }
    })();

    // If opened with restore_tab param (from Move to New Window), rehydrate tab from sessionStorage
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('restore_tab')) {
        const key = 'zeyt:restore_tab';
        const tabJson = sessionStorage.getItem(key);
        if (tabJson) {
          try {
            const tab = JSON.parse(tabJson);
            // Import into store (add as a tab and set active)
            useAppStore.getState().importTab(tab);
            sessionStorage.removeItem(key);
          } catch (e) {
            console.error('Failed to parse restore tab JSON', e);
          }
        }
      }
    } catch (e) {
      // ignore in non-browser env
    }
  }, [loadSettings, loadWorkspaces, activeTabId, tabs, updatePaneCwd]);

  // Global Keybindings
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (settings?.workspaceSwitcherMode === 'sidebar') {
          const searchInput = document.getElementById('workspace-sidebar-search');
          if (searchInput) searchInput.focus();
        } else {
          toggleWorkspaceSwitcher();
        }
      } else if (e.key === ',') {
        e.preventDefault();
        toggleSettings();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [toggleWorkspaceSwitcher, toggleSettings, settings?.workspaceSwitcherMode]);

  // Terminal Settings & Global App UI Update
  useEffect(() => {
    TerminalRegistry.updateSettings(settings);
    
    // Global UI Sync
    const currentTheme = themes[settings.themeId] || themes['default'];
    const root = document.documentElement;
    
    // Derive UI mix color based on luminance
    const isLight = getLuminance(currentTheme.colors.background) > 128;
    
    root.style.setProperty('--app-bg', currentTheme.colors.background);
    root.style.setProperty('--app-fg', currentTheme.colors.foreground);
    
    // For dark themes, mix with white to increase lightness for surface levels.
    // For light themes, mix with black to decrease lightness for surface levels.
    root.style.setProperty('--ui-bg-mix', isLight ? 'black' : 'white');
    root.style.setProperty('--ui-border-mix', isLight ? 'black' : 'white');
    
    // Apply user font to the entire UI
    root.style.setProperty('--font-sans', settings.fontFamily);
    root.style.setProperty('--font-mono', settings.fontFamily);
    
  }, [settings]);

  // Terminal Garbage Collection
  useEffect(() => {
    const activePaneIds = new Set<string>();

    const collect = (node: PaneNode) => {
      if (node.type === 'leaf') activePaneIds.add(node.id);
      else {
        collect(node.first);
        collect(node.second);
      }
    };

    tabs.forEach(tab => collect(tab.root));
    workspaces.forEach(ws => {
      ws.tabs.forEach(tab => collect(tab.root));
    });

    TerminalRegistry.destroyAllExcept(activePaneIds);
  }, [tabs, workspaces]);

  // If no tabs exist, create a new one automatically
  useEffect(() => {
    if (tabs.length === 0) {
      addTab();
    }
  }, [tabs.length, addTab]);

  return (
    <div className="w-screen h-screen bg-transparent relative flex flex-col">
      <SettingsPanel />
      <CommandPalette />
      <ContextMenu />
      <QuickTerminal />
      <GPUFallbackBanner />
      {settings?.workspaceSwitcherMode !== 'sidebar' && <WorkspaceSidebar />}
      {/* Invisible resize handles */}
      <div className="absolute top-0 left-0 w-full h-2 cursor-n-resize z-50" onPointerDown={handleResize('North')} />
      <div className="absolute bottom-0 left-0 w-full h-2 cursor-s-resize z-50" onPointerDown={handleResize('South')} />
      <div className="absolute top-0 left-0 w-2 h-full cursor-w-resize z-50" onPointerDown={handleResize('West')} />
      <div className="absolute top-0 right-0 w-2 h-full cursor-e-resize z-50" onPointerDown={handleResize('East')} />
      <div className="absolute top-0 left-0 w-3 h-3 cursor-nw-resize z-50" onPointerDown={handleResize('NorthWest')} />
      <div className="absolute top-0 right-0 w-3 h-3 cursor-ne-resize z-50" onPointerDown={handleResize('NorthEast')} />
      <div className="absolute bottom-0 left-0 w-3 h-3 cursor-sw-resize z-50" onPointerDown={handleResize('SouthWest')} />
      <div className="absolute bottom-0 right-0 w-3 h-3 cursor-se-resize z-50" onPointerDown={handleResize('SouthEast')} />

      {/* Main App Container */}
      <div className="flex-1 w-full flex flex-col min-h-0 overflow-hidden bg-[var(--bg-base)]">
        <Titlebar />
        <div className="flex-1 w-full flex flex-row min-h-0">
          {settings?.workspaceSwitcherMode === 'sidebar' && <WorkspaceSidebar />}
          <div className="flex-1 h-full flex flex-col min-w-0">
            <TabBar />
          <div className="flex-1 w-full min-h-0 relative">
            {tabs.map(tab => (
              <div 
                key={tab.id}
                className={
                  tab.id === activeTabId 
                    ? "absolute inset-0 z-10" 
                    : "absolute inset-0 z-0 opacity-0 pointer-events-none"
                }
              >
                <PaneTree node={tab.root} tabId={tab.id} />
              </div>
            ))}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
