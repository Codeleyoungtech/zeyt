import { useAppStore, AppState } from "./store";

// Memoized selector for active tab
export const useActiveTab = () => {
  return useAppStore((state: AppState) =>
    state.tabs.find((t) => t.id === state.activeTabId)
  );
};

// Memoized selector for active pane
export const useActivePane = () => {
  return useAppStore((state: AppState) => state.activePaneId);
};

// Memoized selector for active tab's panes
export const useActivePanes = () => {
  return useAppStore((state: AppState) => {
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    return {
      root: activeTab?.root,
      activePaneId: activeTab?.activePaneId,
    };
  });
};

// Memoized selector for tabs (extract from store)
export const useTabs = () => {
  return useAppStore((state: AppState) => state.tabs);
};

// Memoized selector for settings
export const useSettings = () => {
  return useAppStore((state: AppState) => state.settings);
};

// Memoized selector for workspaces
export const useWorkspaces = () => {
  return useAppStore((state: AppState) => state.workspaces);
};

// Memoized selector for UI state
export const useUIState = () => {
  return useAppStore((state: AppState) => ({
    isSettingsOpen: state.isSettingsOpen,
    isWorkspaceSwitcherOpen: state.isWorkspaceSwitcherOpen,
    searchPaneId: state.searchPaneId,
    badgedTabIds: state.badgedTabIds,
  }));
};

// Memoized selector for workspace context
export const useWorkspaceContext = () => {
  return useAppStore((state: AppState) => ({
    activeWorkspaceId: state.activeWorkspaceId,
    activeTabId: state.activeTabId,
    activePaneId: state.activePaneId,
  }));
};
