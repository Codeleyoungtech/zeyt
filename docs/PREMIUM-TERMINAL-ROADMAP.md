# Zeyt — Premium Terminal Roadmap

> **Goal:** Make Zeyt feel as polished and performant as Warp, iTerm2, Kitty, and macOS terminal apps.
> Each section below is ordered by priority (highest ROI first).

---

## 🧠 1. PERFORMANCE

| Priority | Task | Effort | Impact | File(s) |
|----------|------|--------|--------|---------|
| P0 | **Add WebGL GPU-accelerated renderer** | Small | 🏆 Transformative — 5-45x faster rendering | `package.json`, `src/lib/TerminalRegistry.ts` |
| P0 | **Rust release build profile** | Small | 🏆 Faster startup, smaller binary | `src-tauri/Cargo.toml` |
| P0 | **Buffer PTY output writes** | Small | 🏆 Stops stutter on heavy output | `src/lib/TerminalRegistry.ts` |
| P1 | **Debounce ghost text suggestions** | Small | Noticeable lag reduction | `src/lib/TerminalRegistry.ts` |
| P1 | **Optimize CWD interval polling** | Small | Reduces IPC overhead | `src/lib/TerminalRegistry.ts`, `src-tauri/src/lib.rs` |
| P1 | **Lazy tab mounting (virtualize)** | Medium | Better with 10+ tabs | `src/App.tsx`, `src/components/TerminalView.tsx` |
| P1 | **Memoize Zustand selectors** | Medium | Reduces re-render jank | All components using `useAppStore()` |

### 1.1 WebGL Renderer
- Install `@xterm/addon-webgl`
- Load it after `terminal.open()` inside `requestAnimationFrame`
- Handle `WebglAddon` canvas context loss gracefully → fallback to DOM renderer
- Keep a `canvasContextLost` flag and re-create the addon if context is restored

### 1.2 Rust Build Profile (`src-tauri/Cargo.toml`)
```toml
[profile.release]
codegen-units = 1
lto = true
opt-level = "z"    # size-optimized (use "3" if speed-critical)
panic = "abort"
strip = true
```
Also in `src-tauri/tauri.conf.json`:
```json
"build": {
  "removeUnusedCommands": true
}
```

### 1.3 PTY Output Buffering
- Replace direct `terminal.write(bytes)` calls with a buffered approach
- Accumulate writes over ~16ms windows (matching 60fps)
- Use `terminal.write(data, callback)` for backpressure-aware writing

### 1.4 Ghost Text Caching
- Create an LRU cache (max 50 entries) for command suggestions
- Debounce the `invoke('get_suggestions')` call with 150ms timeout
- Remove the `setTimeout(20ms)` — use `requestAnimationFrame` instead

### 1.5 CWD Polling
- Stop polling when the tab is not active
- Consider a Rust-side event (`on_cwd_changed`) instead of polling

### 1.6 Lazy Tab Mounting
- Only render `TerminalView` for:
  - The active tab
  - 1 tab to each side (for swipe/preview)
- Detach/reattach the terminal DOM element using `container.appendChild()` (already works this way!)

### 1.7 Store Selector Optimization
- Replace inline selectors like:
  ```ts
  const activePaneId = useAppStore(state => {
    const tab = state.tabs.find(t => t.id === tabId);
    return tab?.activePaneId;
  });
  ```
- With `useShallow` or extracted selector functions to prevent object creation on every render

---

## 🚀 2. NEW FEATURES

| Priority | Feature | Effort | Why |
|----------|---------|--------|-----|
| P0 | **Command Palette (Ctrl+Shift+P)** | Medium | The defining premium feature. Every modern tool has one. |
| P1 | **Block-based output (MVP)** | Large | Warp's killer feature. Transformative UX. |
| P1 | **Context Menu (right-click)** | Medium | Expected by every user. |
| P1 | **Tab drag-to-reorder** | Medium | Basic UX expectation. |
| P2 | **Quick Terminal (Ctrl+\`)** | Medium | Slides down from top, like Warp. |
| P2 | **Session persistence** | Large | Restore terminals after restart. |
| P2 | **Image preview (imgcat)** | Medium | iTerm2/Kitty feature. |
| P3 | **AI-powered suggestions** | Medium | Context-aware command recommendations. |
| P3 | **Resource monitor** | Medium | Process table overlay. |

### 2.1 Command Palette
- Trigger: `Ctrl+Shift+P`
- Component: `CommandPalette.tsx`
- Overlay with search input at top
- Filterable list of actions: New Tab, Split Pane (V/H), Close Pane, Switch Theme, Open Settings, Toggle Workspace Sidebar, Search Terminal, etc.
- Each action shows its keyboard shortcut
- Navigation: Arrow keys, Enter to execute, Escape to dismiss
- Animate in: `fadeIn` + `slideDown` over 150ms

### 2.2 Block-Based Output (MVP)
- Hook into `onData` to detect command start (prompt pattern) and end (next prompt)
- Render a subtle divider line (1px, 50% opacity) between command blocks
- Show exit code badge: green `✓ 0` or red `✗ 1` next to each block
- Click divider to collapse/expand output
- Right-click a block → "Copy Output" / "Copy Command"

### 2.3 Context Menu
- Component: `ContextMenu.tsx`
- Different menus for:
  - **Terminal surface:** Copy, Paste, Split Right, Split Down, Close Pane, Search, Clear Buffer, Reset
  - **Tab bar:** Close Tab, Close Others, Close to Right, Rename
  - **Workspace sidebar:** Rename, Delete, Show in Finder
- Position at pointer with boundary detection (prevents overflow)

### 2.4 Quick Terminal
- Global hotkey `Ctrl+Backtick` (configurable)
- Slides down from top of screen as an overlay
- Own terminal instance, shares the same TerminalRegistry
- Auto-focuses on open, hides on Escape or second hotkey press

---

## 🎨 3. UI POLISH — Premium Design

| Priority | Task | Effort | Impact |
|----------|------|--------|--------|
| P0 | **Micro-animations CSS system** | Small | 🏆 Instant premium feel |
| P0 | **Custom scrollbar** | Small | Finishing touch |
| P1 | **Tab bar redesign** | Medium | High visual impact |
| P1 | **Frosted glass titlebar** | Small | Premium aesthetic |
| P1 | **Settings panel redesign** | Medium | High polish |
| P1 | **Context-aware cursor glow** | Small | Delightful detail |
| P2 | **Typography system overhaul** | Small | Subtle but noticeable |
| P2 | **Workspace switcher redesign** | Medium | Better UX |
| P2 | **Splash screen** | Small | First impressions |
| P2 | **Dynamic theme palette** | Medium | Consistent theming |

### 3.1 CSS Animation System
Add to `src/index.css`:
```css
@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes slideUp {
  from { transform: translateY(8px); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}

@keyframes slideIn {
  from { transform: translateX(-8px); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}

@keyframes scaleIn {
  from { transform: scale(0.95); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}

@keyframes pulse-subtle {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.7; }
}

@keyframes blink-smooth {
  0%, 100% { opacity: 1; }
  50% { opacity: 0; }
}

@keyframes shimmer {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}
```

Apply with Tailwind: `animate-[fadeIn_0.15s_ease-out]` for new elements.

### 3.2 Custom Scrollbar
```css
/* Thin, rounded, brand-colored */
.custom-scrollbar::-webkit-scrollbar {
  width: 4px;
  height: 4px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: var(--text-dark);
  border-radius: 2px;
  transition: background 0.2s;
}

.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: var(--text-muted);
}

/* Fade out when idle */
.custom-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
  transition: scrollbar-color 0.3s;
}

.custom-scrollbar:hover {
  scrollbar-color: var(--text-dark) transparent;
}
```

### 3.3 Tab Bar Redesign
- **Active tab** seamlessly blends into the terminal background
- **Inactive tabs** have subtle right-side separators (1px `var(--border-color)`)
- **Hover:** inactive tabs get a gentle background lift
- **Drag-to-reorder:** HTML5 drag API on each tab div
- **Tab context menu:** on right-click
- **Pinned tabs:** optional pin icon, persists across workspace switches

### 3.4 Frosted Glass Titlebar
```
background: color-mix(in srgb, var(--bg-surface-2) 85%, transparent);
backdrop-filter: blur(20px);
-webkit-backdrop-filter: blur(20px);
border-bottom: 1px solid var(--border-color);
```
- Ensure the z-index stacking allows the terminal canvas to visually sit behind
- Mac traffic light buttons get a subtle white glow on window focus

### 3.5 Settings Panel Redesign
- **Collapsible sections** with smooth height transitions
- **Live mini-terminal preview** in the sidebar showing current theme/font/size
- **Search highlighting** — as user types, matching sections are emphasized
- **Better groupings:** "Commonly Used" section at top with font size, theme, cursor style
- **Config panel** feels like macOS System Settings — grouped lists with iconography

### 3.6 Typography Overhaul
- UI font: `-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif`
- Terminal font: user's choice (monospace)
- Tab labels: `13px / 400` weight
- Section headers: `11px / 700` weight, uppercase, spaced tracking
- Settings content: `13px / 400` body, `12px / 400` description text
- Use `letter-spacing: 0.02em` on small labels for readability

### 3.7 Cursor Glow Enhancement
- Extend the brand-colored cursor glow to all cursor styles:
  - **Block:** `box-shadow: 0 0 8px var(--brand), inset 0 0 4px rgba(0,0,0,0.3)`
  - **Bar:** left-side glow gradient
  - **Underline:** bottom glow gradient
- Sync with cursor blink animation (smooth CSS `blink-smooth`)

### 3.8 Dynamic Theme Palette
Instead of deriving UI colors from background luminance:
- Add `uiOverrides` field to each theme in `theme.ts`:
```ts
export interface ThemeUIOverrides {
  surface1: string;   // tabs, pane headers
  surface2: string;   // sidebar, settings bg
  surface3: string;   // hover, active states
  border: string;
  borderHighlight: string;
  textSecondary: string;
  textMuted: string;
}
```
- Each theme defines its own UI palette for consistent appearance
- Fall back to luminance derivation if not defined

---

## 🏗️ 4. ARCHITECTURAL IMPROVEMENTS

### 4.1 Unified Keyboard Shortcuts Manager
- Create `src/lib/shortcuts.ts`
- Register all shortcuts in one place
- Map: `{ combo: 'Ctrl+Shift+P', action: 'toggleCommandPalette', handler: () => {...} }`
- Detect `isMac` once, reuse everywhere
- Future-proof: allows user-configurable keybindings

### 4.2 Type-Safe Theme Events
- Create a `themeChange` event that components can listen to
- Currently, theme propagation happens via `useEffect` in `App.tsx` updating CSS variables
- Move to an event-driven approach so `TerminalView` and other components can react independently

### 4.3 Pane Communication Bus
- For features like "Copy from Pane A, paste into Pane B"
- A lightweight event bus for cross-pane actions
- Could be a Zustand slice or a standalone emitter

---

## 📊 PRIORITY MATRIX SUMMARY

```
P0 (Critical - Do First)
├── WebGL renderer                         ⏱ 30min 🔥🔥🔥
├── Rust build profile                     ⏱ 10min 🔥🔥🔥
├── PTY write buffering                    ⏱ 20min 🔥🔥🔥
├── Micro-animations CSS system            ⏱ 30min 🔥🔥
├── Custom scrollbar                       ⏱ 15min 🔥🔥
└── Command Palette                        ⏱ 2-3hr  🔥🔥🔥

P1 (High Value)
├── Ghost text debounce/cache              ⏱ 30min
├── Tab bar redesign + drag reorder        ⏱ 2-3hr
├── Frosted glass titlebar                 ⏱ 30min
├── Context menu                           ⏱ 2-3hr
├── Block-based output (MVP)               ⏱ 4-5hr
├── Settings panel redesign                ⏱ 3-4hr
├── Lazy tab mounting                      ⏱ 1-2hr
├── Store selector memoization             ⏱ 1hr
└── CWD polling optimization               ⏱ 20min

P2 (Polish)
├── Quick Terminal                         ⏱ 2-3hr
├── Session persistence                    ⏱ 4-6hr
├── Image preview                          ⏱ 3-4hr
├── Typography system overhaul             ⏱ 30min
├── Workspace switcher redesign            ⏱ 2hr
├── Dynamic theme palette                  ⏱ 1-2hr
├── Cursor glow enhancement                ⏱ 20min
├── Splash screen                          ⏱ 1hr
└── AI-powered suggestions                 ⏱ 3-4hr

P3 (Future)
├── Resource monitor                       ⏱ 3-4hr
├── Multi-select copy                      ⏱ 2hr
├── Color picker in themes                 ⏱ 1-2hr
└── Keyboard shortcut customization        ⏱ 3-4hr
```

---

## 🎯 RECOMMENDED SPRINT ORDER

**Sprint 1 (Foundation — 2-3 hrs):**
1. WebGL renderer (`@xterm/addon-webgl`)
2. Rust profile optimization
3. PTY write buffering
4. CSS animation system + custom scrollbar
5. Cursor glow enhancement

**Sprint 2 (Premium UX — 3-4 hrs):**
1. Command Palette
2. Frosted glass titlebar
3. Context menu
4. Tab drag-to-reorder

**Sprint 3 (Visual Overhaul — 4-5 hrs):**
1. Tab bar redesign
2. Settings panel redesign
3. Typography overhaul
4. Dynamic theme palette
5. Workspace switcher polish

**Sprint 4 (Next-Gen Features — 5-8 hrs):**
1. Block-based output MVP
2. Quick Terminal
3. Lazy tab mounting
4. Ghost text caching

**Sprint 5 (Power User — 6-10 hrs):**
1. Session persistence
2. Image preview
3. AI-powered suggestions
4. Resource monitor
