# Command Palette UX Refinements — Short Design

Date: 2026-11-26  
Scope: Small change (~60–80 lines in `lib/BookmarkletToolbarUI.js`, plus unit & E2E tests)  
Branch: `dev`

## Intent & Why

Adjusting settings from the Command Palette currently kicks the user out of the palette on every toggle or choice, discards their root position/search query when backing out of a multi-choice sub-menu, clutters sub-menu rows with redundant `Back`/`Option` badges, and mixes commands and settings under awkward section headers (`Matching Library`, `Actions`, `Settings Options`).

These changes make tweaking settings from the Command Palette feel fluid, scannable, and predictable across keyboard, mouse cursor, and mobile touch.

## Goals

1. **Stay open on setting changes**
   - Boolean toggles (`toggle-dock-site`, `toggle-default-visible`, `toggle-folder-hover`, `toggle-keep-folder-open`) and multi-choice options (`set-orientation:*`, `set-expand:*`, `set-position:*` both inside sub-menus and via root direct-search) keep the Command Palette open and update state and badges in place.
   - Multi-choice sub-menus (`Dock Orientation`, `Dock Expand Mode`, `Dock Position`) remain inside the sub-menu after picking an option so users can preview changes live (e.g., trying dock positions) and leave with `← Back` or `Esc`.
2. **Restore entry point on back**
   - Entering a multi-choice sub-menu saves `paletteReturnState = { entryId, index, query, scrollTop }`.
   - Exiting via `← Back` or `Esc` restores `paletteQuery` (and syncs `#palette-search.value`), highlights the saved `entryId` in the re-rendered root list (falling back to clamped `index` if the item disappeared, e.g., if the entry row is no longer present), and restores `paletteList.scrollTop`.
3. **Consistent mouse, keyboard, and touch behavior**
   - Clicking or tapping any row syncs `state.paletteIndex` to that row's index before running `executePaletteEntry` so mouse clicks, touch taps, and `Enter` behave identically and preserve `scrollTop` across in-place re-renders (`list.scrollTop = 0` only on fresh open, search input changes, or entering a sub-menu).
   - Entering a sub-menu keeps focus on the top item (`index 0`, `← Back`), consistent with initial focus behavior elsewhere in the palette.
   - On desktop (mouse click / keyboard), re-focus `#palette-search` with `{ preventScroll: true }` after in-place updates and sub-menu enter/exit transitions so typing, `↑`/`↓`, `Enter`, and `Esc` continue seamlessly despite DOM re-render.
   - On touch devices (tracked via `pointerdown` `pointerType === 'touch'` or coarse pointer), suppress automatic `#palette-search.focus()` on row/back taps so the mobile virtual keyboard does not pop up while toggling settings or backing out.
4. **Cleaner section labels & search placeholder**
   - Root sections:
     - `Recently Run` (matching scripts recently executed)
     - `Scripts` (renamed from `Matching Library`)
     - `Commands` (`Open Manager`, `Open Settings`, `New Local Script`, `Export Configuration`, `Import Configuration`)
     - `Settings` (`Change Command Palette Shortcut`, `Hide/Show Dock on Current Site`, `Default Dock Visibility`, `Open Folders & More on Hover`, `Keep Folder & More Open After Run`, `Dock Orientation`, `Dock Expand Mode`, `Dock Position`)
   - When the root search query is non-empty, matching direct-search options (`Dock Orientation: Vertical`, `Dock Position: Bottom Right`, etc.) appear inside `Settings` instead of spawning a separate `Settings Options` header.
   - Update search input placeholder in root view to `"Search scripts, commands, or settings…"` and preserve keyword matching for `command`, `action`, and `setting`/`settings`.
5. **Signal-only badges, icons & sub-menu hint** *(explicitly marked agent calls)*
   - Support `badge: null` in `renderPaletteView()` so rows can omit the badge element completely rather than defaulting to `'Command'`.
   - Sub-menus: `← Back` and inactive options omit badges; only the currently active choice shows `Active`. Individual option rows omit the `⚙` prefix *(agent call)*.
   - Root `Commands`: omit redundant `Command` badge pills *(agent call)*; keep the `⚙` icon on root `Commands` and `Settings` rows.
   - Root `Settings`: display live state badges (`Alt+B`, `Shown`/`Hidden` on `Hide/Show Dock on Current Site` *(agent call)* and `Default Dock Visibility`, `On`/`Off`, `Auto`/`Horizontal`/`Vertical`, etc.). Direct-search setting options show `Active` when active and omit `Set` when inactive.
   - Sub-menu footer hint: `↑/↓ navigate • Enter select • Esc back` (root keeps `↑/↓ navigate • Enter run`) *(agent call)*.

## Non-Goals

- Keeping the palette open when running a bookmarklet script (running scripts still closes the palette).
- Keeping the palette open on modal navigation commands (`Open Manager`, `Open Settings`, `New Local Script`, `Export Configuration`, `Import Configuration`, `Change Command Palette Shortcut`).
- Supporting 2+ level nested Command Palette sub-menus.

## Anti-Goals

- Popping up the mobile virtual keyboard when tapping settings or `← Back`.
- Jumping `scrollTop` back to `0` on row clicks, in-place setting toggles, or stepping back from a sub-menu.
- Stranding keyboard focus on `document.body` after desktop cursor clicks inside the palette list.

## Constraints

- Strict CSP & Trusted Types compliance in `lib/BookmarkletToolbarUI.js` (DOM construction only; no `innerHTML`, `outerHTML`, `cssText`, or `<style>` tags).
- Preserve existing Shadow DOM `Escape` layering and editable-target keystroke isolation.
- Commit only on `dev` without bumping `@version` (`dist/` rebuilt via `tools/build_dist.py` when implementing).

## Approaches Considered

1. **Approach 1 — Root Return-Snapshot + Clicked-Row Index Sync (Picked):**
   - Store a single `paletteReturnState` snapshot (`{ entryId, index, query, scrollTop }`) on `state` when entering a sub-view, clear it on open/close, sync `paletteIndex` on row clicks, preserve `scrollTop` across in-place renders, and allow `badge: null` in `renderPaletteView()`.
   - *Trade-off:* Clean, ~60–80 lines in `lib/BookmarkletToolbarUI.js`, fits the 1-level drill-down hierarchy directly without stack machinery.
2. **Approach 2 — General Navigation Stack (`paletteNavStack[]`) (Rejected):**
   - Replace `paletteSubView` with a stack of view frames pushing/popping on drill-down and back.
   - *Trade-off:* Useful only for arbitrary multi-level nested menus; unnecessary complexity for the existing 1-level settings sub-menus.

## What's Left to Implementation

- Implement the state, focus/touch guard, section grouping, badge/label, and snapshot restore logic in `lib/BookmarkletToolbarUI.js`.
- Update existing palette label/behavior assertions and add unit + Headless Chrome E2E tests covering mouse click, keyboard navigation/restore, and touch non-focus in `tests/test_bookmarklet_toolbar_ui.js` and `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`.
- Rebuild `dist/` via `python tools/build_dist.py` and run unit, `test_build_dist_sync.py`, and Chrome E2E suites.
