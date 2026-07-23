import React, { useEffect, useState, useRef } from "react";
import { useAppStore } from "../lib/store";

interface Command {
  id: string;
  label: string;
  shortcut: string;
  category: string;
  handler: () => void;
}

const CommandPalette: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const { addTab, toggleWorkspaceSwitcher, toggleSettings, closePane, splitPane, activeTabId, activePaneId } = useAppStore();

  const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;

  const commands: Command[] = [
    {
      id: "new-tab",
      label: "New Tab",
      shortcut: isMac ? "⌘T" : "Ctrl+T",
      category: "Tabs",
      handler: () => addTab(),
    },
    {
      id: "split-vertical",
      label: "Split Pane (Vertical)",
      shortcut: isMac ? "⌘D" : "Ctrl+D",
      category: "Panes",
      handler: () => {
        if (activeTabId && activePaneId) splitPane("vertical");
      },
    },
    {
      id: "split-horizontal",
      label: "Split Pane (Horizontal)",
      shortcut: isMac ? "⌘⇧D" : "Ctrl+Shift+D",
      category: "Panes",
      handler: () => {
        if (activeTabId && activePaneId) splitPane("horizontal");
      },
    },
    {
      id: "close-pane",
      label: "Close Pane",
      shortcut: isMac ? "⌘W" : "Ctrl+W",
      category: "Panes",
      handler: () => {
        if (activeTabId && activePaneId) closePane(activePaneId);
      },
    },
    {
      id: "workspace-switcher",
      label: "Toggle Workspace Switcher",
      shortcut: isMac ? "⌘K" : "Ctrl+K",
      category: "Workspace",
      handler: () => toggleWorkspaceSwitcher(),
    },
    {
      id: "settings",
      label: "Open Settings",
      shortcut: isMac ? "⌘," : "Ctrl+,",
      category: "App",
      handler: () => toggleSettings(),
    },
  ];

  const filteredCommands = commands.filter((cmd) =>
    cmd.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
    cmd.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setIsOpen(true);
        setSearchQuery("");
        setSelectedIndex(0);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMac]);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    if (selectedIndex >= filteredCommands.length) {
      setSelectedIndex(Math.max(0, filteredCommands.length - 1));
    }
  }, [filteredCommands.length, selectedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setIsOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filteredCommands.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        prev === 0 ? filteredCommands.length - 1 : prev - 1
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const cmd = filteredCommands[selectedIndex];
      if (cmd) {
        cmd.handler();
        setIsOpen(false);
      }
    }
  };

  const executeCommand = (cmd: Command) => {
    cmd.handler();
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 backdrop-blur-sm animate-fadeIn pt-20">
      <div className="w-full max-w-2xl rounded-lg shadow-2xl overflow-hidden bg-[var(--bg-surface-2)] animate-slideDown">
        {/* Search Input */}
        <div className="border-b border-[var(--border-color)] p-4">
          <input
            ref={inputRef}
            type="text"
            placeholder="Search commands..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="w-full bg-transparent text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none text-lg"
          />
        </div>

        {/* Commands List */}
        <div className="max-h-96 overflow-y-auto custom-scrollbar">
          {filteredCommands.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-muted)]">
              No commands found
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-color)]">
              {filteredCommands.map((cmd, idx) => (
                <button
                  key={cmd.id}
                  onClick={() => executeCommand(cmd)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full px-4 py-3 flex items-center justify-between transition-colors duration-100 ${
                    idx === selectedIndex
                      ? "bg-[var(--bg-surface-3)]"
                      : "hover:bg-[var(--bg-surface-3)]"
                  }`}
                >
                  <div className="flex flex-col items-start">
                    <span className="text-[var(--text-primary)] font-medium">
                      {cmd.label}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {cmd.category}
                    </span>
                  </div>
                  <span className="text-xs text-[var(--text-dark)] font-mono">
                    {cmd.shortcut}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--border-color)] px-4 py-2 bg-[var(--bg-base)] text-xs text-[var(--text-muted)] flex items-center justify-between">
          <span>↑↓ Navigate • ⏎ Execute • Esc Close</span>
          <span>{filteredCommands.length} commands</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
