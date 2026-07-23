import { useAppStore, AppState } from "./store";

// Active tab object (returns reference from store)
export const useActiveTab = () => useAppStore((s: AppState) => s.tabs.find(t => t.id === s.activeTabId));

// Active IDs
export const useActiveTabId = () => useAppStore((s: AppState) => s.activeTabId);
export const useActivePaneId = () => useAppStore((s: AppState) => s.activePaneId);
export const useActiveWorkspaceId = () => useAppStore((s: AppState) => s.activeWorkspaceId);

// Tabs array
export const useTabs = () => useAppStore((s: AppState) => s.tabs);

// Settings
export const useSettings = () => useAppStore((s: AppState) => s.settings);

// Workspaces
export const useWorkspaces = () => useAppStore((s: AppState) => s.workspaces);

// UI primitives
export const useIsSettingsOpen = () => useAppStore((s: AppState) => s.isSettingsOpen);
export const useIsWorkspaceSwitcherOpen = () => useAppStore((s: AppState) => s.isWorkspaceSwitcherOpen);
export const useSearchPaneId = () => useAppStore((s: AppState) => s.searchPaneId);
export const useBadgedTabIds = () => useAppStore((s: AppState) => s.badgedTabIds);
