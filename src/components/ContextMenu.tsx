import React, { useEffect, useState, useRef } from "react";
import { useAppStore } from "../lib/store";

interface MenuItem {
  id: string;
  label?: string;
  icon?: string;
  divider?: boolean;
  handler?: () => void;
}

interface ContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  items: MenuItem[];
  type: "terminal" | "tab" | "workspace" | null;
}

const ContextMenu: React.FC = () => {
  const [menu, setMenu] = useState<ContextMenuState>({
    isOpen: false,
    x: 0,
    y: 0,
    items: [],
    type: null,
  });
  const menuRef = useRef<HTMLDivElement>(null);
  // Select only the primitives this component needs to avoid re-render storms
  const closePane = useAppStore((s) => s.closePane);
  const activePaneId = useAppStore((s) => s.activePaneId);
  const closeTab = useAppStore((s) => s.closeTab);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const duplicateTab = useAppStore((s) => s.duplicateTab);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const closeTabsToRight = useAppStore((s) => s.closeTabsToRight);

  useEffect(() => {
    const debounceRef = { timer: 0 as any } as { timer: any };
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();

      // Debounce quick repeated contextmenu events (fixes slow double-firing)
      if (debounceRef.timer) {
        clearTimeout(debounceRef.timer);
      }
      debounceRef.timer = setTimeout(() => {
        const target = e.target as HTMLElement;
        let items: MenuItem[] = [];
        let type: "terminal" | "tab" | "workspace" = "terminal";

        // Detect context menu type
        if (target.closest("[data-context-type='tab']")) {
        type = "tab";
        items = [
          {
            id: "duplicate",
            label: "Duplicate Tab",
            handler: () => {
              if (activeTabId) duplicateTab(activeTabId);
            },
          },
          { id: "divider1", divider: true },
          {
            id: "close-tab",
            label: "Close Tab",
            handler: () => {
              if (activeTabId) closeTab(activeTabId);
            },
          },
          {
            id: "close-others",
            label: "Close Other Tabs",
            handler: () => {
              if (activeTabId) closeOtherTabs(activeTabId);
            },
          },
          {
            id: "close-right",
            label: "Close Tabs to the Right",
            handler: () => {
              if (activeTabId) closeTabsToRight(activeTabId);
            },
          },
          { id: "divider2", divider: true },
          {
            id: "split-with",
            label: "Split with Current Tab",
            handler: () => {
              if (activeTabId) {
                // Activate the tab then split its active pane vertically
                const state = useAppStore.getState();
                state.setActiveTab(activeTabId);
                state.splitPane('vertical');
              }
            },
          },
          {
            id: "move-window",
            label: "Move to New Window",
            handler: () => {
              if (!activeTabId) return;
              const state = useAppStore.getState();
              const tab = state.tabs.find((t) => t.id === activeTabId);
              if (!tab) return;
              try {
            // Serialize tab into sessionStorage for the new window to pick up
            const key = 'zeyt:restore_tab';
            sessionStorage.setItem(key, JSON.stringify(tab));
            // Open a new browser window/tab which will run the same app and restore
            window.open(window.location.href + '?restore_tab=1', '_blank');
          } catch (e) {
            console.error('Failed to open new window:', e);
          }
            },
          },
        ];
      } else if (target.closest("[data-context-type='workspace']")) {
        type = "workspace";
        items = [
          {
            id: "rename",
            label: "Rename Workspace",
            handler: () => {
              // TODO: implement rename
            },
          },
          { id: "divider1", divider: true },
          {
            id: "delete",
            label: "Delete Workspace",
            handler: () => {
              // TODO: implement delete
            },
          },
        ];
      } else {
        // Terminal surface
        type = "terminal";
        items = [
          {
            id: "copy",
            label: "Copy",
            handler: () => {
              // TODO: implement copy
            },
          },
          {
            id: "paste",
            label: "Paste",
            handler: () => {
              // TODO: implement paste
            },
          },
          { id: "divider1", divider: true },
          {
            id: "split-right",
            label: "Split Right",
            handler: () => {
              // TODO: implement split right
            },
          },
          {
            id: "split-down",
            label: "Split Down",
            handler: () => {
              // TODO: implement split down
            },
          },
          { id: "divider2", divider: true },
          {
            id: "close-pane",
            label: "Close Pane",
            handler: () => {
              if (activePaneId) closePane(activePaneId);
            },
          },
          {
            id: "clear",
            label: "Clear Buffer",
            handler: () => {
              // TODO: implement clear buffer
            },
          },
        ];
      }

      // Calculate position with boundary detection
      let x = e.clientX;
      let y = e.clientY;

      setMenu({
        isOpen: true,
        x,
        y,
        items,
        type,
      });
      }, 30);
    };

    window.addEventListener("contextmenu", handleContextMenu);
    return () => window.removeEventListener("contextmenu", handleContextMenu);
  }, [activePaneId, activeTabId, closePane, closeTab, duplicateTab, closeOtherTabs, closeTabsToRight]);

  // Close menu on click outside
  useEffect(() => {
    const handleClick = () => {
      setMenu((prev) => ({ ...prev, isOpen: false }));
    };

    if (menu.isOpen) {
      window.addEventListener("click", handleClick);
      return () => window.removeEventListener("click", handleClick);
    }
  }, [menu.isOpen]);

  if (!menu.isOpen) return null;

  // Boundary detection
  let x = menu.x;
  let y = menu.y;

  if (menuRef.current) {
    const rect = menuRef.current.getBoundingClientRect();
    if (x + rect.width > window.innerWidth) {
      x = Math.max(0, window.innerWidth - rect.width - 8);
    }
    if (y + rect.height > window.innerHeight) {
      y = Math.max(0, window.innerHeight - rect.height - 8);
    }
  }

  return (
    <div
      ref={menuRef}
      className="fixed z-40 bg-[var(--bg-surface-2)] border border-[var(--border-color)] rounded shadow-lg min-w-48 transition-opacity duration-75"
      style={{
        left: `${x}px`,
        top: `${y}px`,
      }}
    >
      {menu.items.map((item) => {
        if (item.divider) {
          return (
            <div
              key={item.id}
              className="h-px bg-[var(--border-color)] my-1"
            />
          );
        }

        return (
          <button
            key={item.id}
            onClick={() => {
              item.handler?.();
              setMenu((prev) => ({ ...prev, isOpen: false }));
            }}
            className="w-full px-4 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-3)] transition-colors"
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};

export default ContextMenu;
