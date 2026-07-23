import { useEffect, useRef, useState } from "react";
import { useAppStore, AppState } from "../lib/store";

export const QuickTerminal: React.FC = () => {
  const quickTerminalOpen = useAppStore((state: AppState) => state.quickTerminalOpen);
  const setQuickTerminalOpen = useAppStore((state: AppState) => state.setQuickTerminalOpen);
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const [terminalInitialized, setTerminalInitialized] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Backquote" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setQuickTerminalOpen(!quickTerminalOpen);
      }
      if (e.code === "Escape" && quickTerminalOpen) {
        setQuickTerminalOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [quickTerminalOpen, setQuickTerminalOpen]);

  useEffect(() => {
    if (quickTerminalOpen && terminalRef.current && !terminalInitialized) {
      // Initialize quick terminal instance
      setTerminalInitialized(true);
      // Import here to avoid initialization issues
      import("../lib/TerminalRegistry").then(({ TerminalRegistry }) => {
        const settings = useAppStore.getState().settings;
        const quickTermId = "quick-terminal-main";
        let terminal = TerminalRegistry.get(quickTermId);
        if (!terminal) {
          terminal = TerminalRegistry.create(quickTermId, "quick-terminal", ".", settings);
        }
        if (terminal && terminalRef.current) {
          // Clear the container and append the terminal DOM element
          terminalRef.current.innerHTML = "";
          terminalRef.current.appendChild(terminal.domElement);
          // Focus the terminal
          terminal.terminal.focus();
        }
      });
    }
  }, [quickTerminalOpen, terminalInitialized]);

  return (
    <>
      {/* Backdrop */}
      {quickTerminalOpen && (
        <div
          className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40 transition-opacity"
          style={{
            opacity: quickTerminalOpen ? 1 : 0,
            pointerEvents: quickTerminalOpen ? "auto" : "none",
          }}
          onClick={() => setQuickTerminalOpen(false)}
        />
      )}

      {/* Quick Terminal Container */}
      <div
        ref={containerRef}
        className="fixed top-0 left-0 right-0 z-50 overflow-hidden"
        style={{
          height: quickTerminalOpen ? "45vh" : "0",
          transition: "height 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
          borderBottom: quickTerminalOpen ? "1px solid var(--border-color)" : "none",
        }}
      >
        {/* Titlebar for Quick Terminal */}
        <div className="bg-surface-2 border-b border-border-color px-4 py-2 flex items-center justify-between">
          <span className="text-sm font-semibold text-text-primary">Quick Terminal</span>
          <button
            onClick={() => setQuickTerminalOpen(false)}
            className="text-xs px-2 py-1 rounded hover:bg-surface-3 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Terminal Content */}
        <div
          ref={terminalRef}
          className="w-full h-[calc(100%-36px)] bg-bg-primary overflow-hidden"
          style={{
            animation: quickTerminalOpen ? "slideDown 0.3s ease-out" : "slideUp 0.3s ease-in",
          }}
        />
      </div>
    </>
  );
};
export default QuickTerminal;
