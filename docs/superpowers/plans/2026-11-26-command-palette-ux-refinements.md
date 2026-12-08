# Command Palette UX Refinements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refine the Command Palette in `lib/BookmarkletToolbarUI.js` so settings stay open and update in-place, sub-menus restore exact root entry state on back, section labels and badges carry pure signal, root search supports colon namespaces synced with filter chips, and `PageUp`/`PageDown`/`Home`/`End` navigate without scrolling the host page.

**Architecture:** All runtime changes live inside `lib/BookmarkletToolbarUI.js`'s palette subsystem (`buildOverlaySkeleton`, `handleKeydown`, `openPalette`, `exitPaletteSubView`, `executePaletteEntry`, `renderPaletteView`). Approach 1 stores a lightweight root return snapshot (`paletteReturnState`) instead of a general navigation stack, pairs it with a pure `parsePaletteQuery(rawQuery)` helper driving synced filter chips, and delegates palette list navigation keys cleanly without bubbling or scrolling the page.

**Tech Stack:** Vanilla ES2022 JS inside IIFE (`lib/BookmarkletToolbarUI.js`), Node `node:test` + custom Shadow DOM mock (`tests/test_bookmarklet_toolbar_ui.js`), Headless Chrome CDP E2E (`tests/test_bookmarklet_toolbar_chrome_e2e.mjs`), `python tools/build_dist.py`, `pytest -p no:pytest-qt tests/test_build_dist_sync.py`.

**Spec:** [docs/superpowers/specs/2026-11-26-command-palette-ux-design.md](../specs/2026-11-26-command-palette-ux-design.md)

## Global Constraints

- Edit only `lib/BookmarkletToolbarUI.js`, `tests/test_bookmarklet_toolbar_ui.js`, and `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`; never edit `dist/` directly (`python tools/build_dist.py` generates it).
- Strict CSP & Trusted Types compliance: DOM construction only (`createElement`, `textContent`, `replaceChildren`); no `innerHTML`, `outerHTML`, `cssText`, or `<style>` tags.
- Preserve existing Shadow DOM `Escape` hierarchy (`Settings` over `Manager` vs standalone `Settings`, sub-view step-back, root close) and editable-target input isolation.
- Keep keyboard additions strictly to `PageUp`, `PageDown`, and `Home`/`End` (empty search or `Ctrl+Home`/`Ctrl+End`) — KISS; no extra shortcuts.
- Work and commit atomically on `dev` without bumping `@version`.

## Review Focus

1. **Mouse-clicked scrolled entry + `← Back` restoration:** Clicking a sub-menu row (`sub-dock-position`) near the bottom of a scrolled palette list without moving selection by arrow keys first must save the clicked row's `entryId`, `index`, `query`, and `scrollTop`, and exiting via `← Back` or `Esc` must restore `scrollTop` *before* `scrollIntoView({ block: 'nearest' })` (pinned in Task 1).
2. **`Home`/`End` text-cursor safety vs list jump:** Pressing `Home` or `End` while `#palette-search` contains text (`"mb"`) must NOT call `preventDefault()` or jump `paletteIndex`, whereas pressing `Home`/`End` when `#palette-search` is empty OR `Ctrl+Home`/`Ctrl+End` even with non-empty text MUST call `preventDefault()` + `stopPropagation()` and jump to first/last item (pinned in Task 3).
3. **Fallback when return `entryId` is filtered/removed after toggle:** If a user enters a sub-view (or exits when the saved `entryId` is absent), `exitPaletteSubView()` falls back cleanly to clamped `Math.min(savedIndex, items.length - 1)` without throwing or sticking at `-1` (pinned in Task 1).
4. **Touch tap non-focus behavior across row clicks, sub-menu entry/back, and filter chips:** When `pointerType === 'touch'` was recently observed, tapping boolean toggles, sub-menu entries, `← Back`, or filter chips must NOT invoke `#palette-search.focus()`, while subsequent mouse clicks or keyboard `Escape` DO restore desktop focus cleanly (pinned in Task 1 & Task 2).
5. **`settings:` bare namespace includes direct-search options with zero query term:** Typing `settings:` (empty term) or clicking the `Settings` chip must show both parent `Settings` rows and expanded direct-search choices (`Dock Position: Bottom Right`, etc.) under the single `Settings` header (no `Settings Options` header), while sub-menu view hides `#palette-chips` (pinned in Task 2).

---

### Task 1: In-Place Settings, Return Snapshot, Click-Sync, Touch Focus Guard & Signal Badges

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js:2494-2548, 3863-3950, 5094-5596, 6842-6864`
- Test: `tests/test_bookmarklet_toolbar_ui.js:3545-3669`

**Interfaces:**

- Consumes: `overlayEls.paletteBackdrop`, `overlayEls.paletteSearch`, `overlayEls.paletteList`, `overlayEls.paletteHint` (newly wired ref from `buildOverlaySkeleton`).
- Produces (internal to `createToolbarUI` closure in `lib/BookmarkletToolbarUI.js`):
  - State fields: `state.paletteReturnState` (`{ entryId, index, query, scrollTop } | null`), `pendingPaletteScrollTop` (`number | null`), `lastPaletteTouchAt` (`number`).
  - Helper `isPaletteTouchInteraction() -> boolean`: checks `lastPaletteTouchAt` (`Date.now() - lastPaletteTouchAt < 700`) or `win.matchMedia?.('(pointer: coarse)')?.matches`? *(Note: on desktop touchscreen/hybrid or unit tests use `lastPaletteTouchAt` window `< 700ms` set on `pointerdown` when `e.pointerType === 'touch'` so desktop mouse users on touch laptops are not blocked by `coarse` media queries).*
  - Helper `focusPaletteSearchIfDesktop()`: calls `overlayEls.paletteSearch.focus({ preventScroll: true })` (wrapped cleanly for mock DOMs ignoring options if needed) ONLY when `!isPaletteTouchInteraction()` and `state.paletteOpen`.
  - Updated `executePaletteEntry(entry, entryIndex)`: syncs `state.paletteIndex = entryIndex` (when finite), preserves `state.paletteOpen = true` on `toggle-dock-site`, `toggle-default-visible`, `toggle-folder-hover`, `toggle-keep-folder-open`, and `entry.onApplyOption`, re-renders palette in place, and calls `focusPaletteSearchIfDesktop()` on desktop interactions.
  - Updated `exitPaletteSubView()`: restores `state.paletteQuery`, syncs `overlayEls.paletteSearch.value`, matches `paletteReturnState.entryId` (fallback to clamped `paletteReturnState.index`), sets `pendingPaletteScrollTop = paletteReturnState.scrollTop`, clears `paletteReturnState`, re-renders, and calls `focusPaletteSearchIfDesktop()`.
  - Updated `renderPaletteView()`: supports `entry.badge === null` (omits badge `<span>`), omits `⚙` prefix when `state.paletteSubView` is active (`entry.noIcon === true`), sets sub-menu footer hint `'↑/↓ navigate • Enter select • Esc back'` vs root `'↑/↓ navigate • Enter run'`, restores `pendingPaletteScrollTop` vs `prevPaletteScroll` cleanly without resetting scrolled positions on non-0 clicks.

- [ ] **Step 1: Write failing unit tests in `tests/test_bookmarklet_toolbar_ui.js`**

Add assertions covering Goals 1, 2, 3 (click-sync, desktop re-focus, touch non-focus), and Review Focus #1, #3, #4 inside a dedicated test (`'Command Palette keeps settings open in place, restores sub-menu entry point, omits noisy sub-menu badges, and respects touch focus guard'`) and update existing sub-menu expectations in `tests/test_bookmarklet_toolbar_ui.js:3623-3661`:

- Track `paletteSearch.focus` calls (`focusCount`) via wrapper on `overlayRoot.getElementById('palette-search')`.
- Test clicking `toggle-default-visible` and `toggle-folder-hover`: `paletteBackdrop` stays visible (`!classList.contains('hidden')`), clicked row gains `.bt-palette-item-active`, badge updates (`Shown` -> `Hidden`, `Off` -> `On`), `scrollTop` stays preserved (e.g. `120`), and desktop `focus` was called.
- Test entering `sub-dock-orientation` while root `paletteSearch.value = 'dock'` and `paletteList.scrollTop = 96`:
  - Sub-menu footer hint equals `'↑/↓ navigate • Enter select • Esc back'`.
  - `sub-back` row has `querySelector('.bt-badge') === null` and `textContent` starts with `'← Back'`.
  - Active option row (`Auto`) has badge `'Active'`; inactive options (`Horizontal`, `Vertical`) have `querySelector('.bt-badge') === null` and do NOT start with `'⚙'`.
  - Clicking `Vertical` updates `dockOrientation` to `'vertical'`, keeps `#palette-backdrop` and `sub-dock-orientation` sub-view OPEN, moves `'Active'` badge from `Auto` to `Vertical`.
  - Clicking `sub-back` (or pressing `Escape`) restores `paletteSearch.value === 'dock'`, highlights `[data-command-id="sub-dock-orientation"]`, and restores `paletteList.scrollTop === 96` before `scrollIntoView`.
- Test Review Focus #3: if `state`/entries change so saved `entryId` disappears before `exitPaletteSubView` (e.g., toggle site/url to `file:///tmp` before backing out of `sub-dock-position` entered at a high index), index clamps safely to `[0, items.length - 1]` without throwing.
- Test Review Focus #4 (touch non-focus): dispatch `pointerdown` with `pointerType: 'touch'` on `[data-command-id="toggle-folder-hover"]`, then `.click()`: assert `focusCount` did NOT increment, while a later mouse `click` (`pointerType: 'mouse'`) DOES increment `focusCount`.

- [ ] **Step 2: Run UI unit tests to verify they fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`
Expected: FAIL on palette closing after toggles/options, missing `← Back` snapshot restore, and noisy `Back`/`Option` badges.

- [ ] **Step 3: Implement in-place updates, snapshot restore, click-sync, touch guard, and badge signal rules in `lib/BookmarkletToolbarUI.js`**

- Track `paletteReturnState: null` on `state`, plus closure vars `let pendingPaletteScrollTop = null;` and `let lastPaletteTouchAt = 0;`. Reset `paletteReturnState = null` on `openPalette()`, backdrop/close dismiss, `handleKeydown` close, and modal transitions (`openManager`, `openSettings`, etc.).
- Attach `pointerdown` listener on `paletteList` (and later `paletteChips`) updating `lastPaletteTouchAt = e?.pointerType === 'touch' ? Date.now() : 0;` cleanly.
- Update `openExportModal`, `openImportModal`, `openEditorModal`, `openManager`, `openSettings`, `triggerRunScript`: close palette (`paletteReturnState = null`).
- Update `toggle-dock-site`, `toggle-default-visible`, `toggle-folder-hover`, `toggle-keep-folder-open` in `executePaletteEntry`: keep `state.paletteOpen = true`, call `renderPaletteView()`, then `focusPaletteSearchIfDesktop()`.
- Update sub-menu option application (`typeof entry.onApplyOption === 'function'`): keep `state.paletteOpen = true` and `state.paletteSubView` unchanged when already in sub-view (and keep `state.paletteOpen = true` when clicked from root direct-search!), call `entry.onApplyOption()`, `renderPaletteView()`, then `focusPaletteSearchIfDesktop()`. *(Note: `setDockOrientation` and `setDockExpandMode` already call `renderAll()`, and `setDockSnapZone` calls `renderToolbarView()` — calling `renderPaletteView()` right after `entry.onApplyOption()` keeps badge and palette open cleanly in all cases).*
- Store `entry.id` cleanly on `sub-back` / option / script items and capture `{ entryId: entry.id || entry.script?.id || null, index: resolvedIdx, query: state.paletteQuery, scrollTop: overlayEls.paletteList.scrollTop || 0 }` before entering `sub-dock-*` with `pendingPaletteScrollTop = 0`.
- Implement `exitPaletteSubView()`: restore `state.paletteQuery`, set `#palette-search.value`, store target `returnEntryId` / clamped `returnIndex` and `pendingPaletteScrollTop`, clear `state.paletteSubView` and `state.paletteReturnState`, call `renderPaletteView()` resolving the active index by `entryId` before applying `scrollTop`, and call `focusPaletteSearchIfDesktop()`.
- Update `renderPaletteView()` DOM builder to accept `badge: null`, `noIcon: true` (for sub-menu options), update `overlayEls.paletteHint.textContent`, and preserve `list.scrollTop = pendingPaletteScrollTop ?? prevPaletteScroll` before `activeRowEl.scrollIntoView({ block: 'nearest' })`.

- [ ] **Step 4: Run all JS unit tests to verify Task 1 passes**

Run: `node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_adapters.js tests/test_bookmarklet_toolbar_ui.js tests/test_site_bookmarklet_toolbar_entry.js`
Expected: PASS (all unit tests pass; update any existing test assertions in lines `3639-3661` that previously asserted palette closed after `set-orientation:vertical` or `set-position:bottom-right`).

- [ ] **Step 5: Commit Task 1**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js
git commit -m "feat(bookmarklet-toolbar): keep Command Palette open on settings, restore sub-menu entry, and clean sub-menu badges"
```

---

### Task 2: Root Section Labels, Signal Badges, Colon Namespaces & Synced Filter Chips

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js:1726-1818, 3844-3917, 5268-5596`
- Test: `tests/test_bookmarklet_toolbar_ui.js:843-892, 3545-3669`

**Interfaces:**

- Consumes: Task 1's `state.paletteReturnState`, `pendingPaletteScrollTop`, `focusPaletteSearchIfDesktop()`, `isPaletteTouchInteraction()`, and `badge: null` support.
- Produces:
  - Pure helper `parsePaletteQuery(rawQuery) -> { scope: 'all' | 'scripts' | 'recent' | 'local' | 'commands' | 'settings', term: string }`:
    - Matches leading `/^(settings?|set|commands?|cmds?|actions?|scripts?|recent|local):(?:\s*(.*))?$/i`.
  - DOM elements in Command Palette: `#palette-chips` (`.bt-palette-chips`) below `#palette-search` row with buttons `.bt-palette-chip[data-palette-scope="all|scripts|commands|settings"]` (`hidden` whenever `state.paletteSubView` is active), plus CSS styles in `buildStyles()`.
  - Updated root group names: `'Recently Run'`, `'Scripts'`, `'Commands'`, `'Settings'` (both parent settings and direct-search setting options under `'Settings'`, removing `'Matching Library'`, `'Actions'`, and `'Settings Options'`).
  - Updated root `#palette-search` placeholder: `'Search scripts, commands, or settings…'`.
  - Root badge rules: `Commands` (`open-manager`, `open-settings`, `new-local-script`, `open-export`, `open-import`) set `badge: null`; `Settings` (`record-hotkey`, `toggle-dock-site` with `'Shown'|'Hidden'`, `toggle-default-visible`, `toggle-folder-hover`, `toggle-keep-folder-open`, `sub-dock-*`) display live badges; root direct-search options display `'Active'` when current and `null` otherwise.

- [ ] **Step 1: Write/update failing unit tests in `tests/test_bookmarklet_toolbar_ui.js`**

- Update `tests/test_bookmarklet_toolbar_ui.js:843-864` to assert `['Recently Run', 'Scripts', 'Commands', 'Settings']`.
- Add assertions in `tests/test_bookmarklet_toolbar_ui.js`:
  - Root search placeholder equals `'Search scripts, commands, or settings…'`.
  - Under `Commands`, `open-manager` / `open-settings` / `open-export` / `open-import` / `new-local-script` have NO `.bt-badge`, while `Settings` rows (including `toggle-dock-site` -> `'Shown'` / `'Hidden'`) DO have live `.bt-badge` text.
  - Typing `settings:` (bare scope) shows only `'Settings'` group (with both parent settings and expanded `Dock Orientation: ...` / `Dock Position: ...` options, no `'Settings Options'` header, and inactive direct-search options have no `.bt-badge`), and `#palette-chips [data-palette-scope="settings"]` has `.bt-palette-chip-active`.
  - Typing `set:vertical`, `commands:import`, `scripts:`, `recent:`, and `local:` filter to their respective scopes cleanly.
  - Clicking `#palette-chips [data-palette-scope="settings"]` when `#palette-search.value` is `'hover'` updates query to `'settings:hover'`, activates the `Settings` chip, and clicking `All` restores `'hover'`.
  - Entering `sub-dock-orientation` hides `#palette-chips` (`.classList.contains('hidden') === true`), and exiting restores `#palette-chips` visible and synced with the restored query namespace!
  - Touch tap on a filter chip skips `#palette-search.focus()` (Review Focus #4).

- [ ] **Step 2: Run UI unit tests to verify they fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`
Expected: FAIL on section header mismatch (`Matching Library`, `Actions`), missing `#palette-chips`, and unparsed `settings:` namespace prefix.

- [ ] **Step 3: Implement `parsePaletteQuery`, `#palette-chips` DOM/CSS, root sections, and badge rules in `lib/BookmarkletToolbarUI.js`**

- Add `.bt-palette-chips`, `.bt-palette-chip`, and `.bt-palette-chip-active` CSS rules inside `buildStyles()`.
- Render `#palette-chips` inside `paletteModal` right between `paletteSearchRow` and `paletteList`; bind `pointerdown` touch detection + `click` scope swapper preserving trailing `term` and updating `overlayEls.paletteSearch.value`, `state.paletteQuery`, `state.paletteIndex = 0`, `pendingPaletteScrollTop = 0`, then calling `renderPaletteView()` and `focusPaletteSearchIfDesktop()`.
- Implement `parsePaletteQuery(rawQuery)` and wire it inside `renderPaletteView()` for root filtering (`scope` + `term`), placeholder text (`'Search scripts, commands, or settings…'`), `'Recently Run'`, `'Scripts'`, `'Commands'`, and `'Settings'` groups, signal-only badges, and empty-state message when no items match.

- [ ] **Step 4: Run all JS unit tests to verify Task 2 passes**

Run: `node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_adapters.js tests/test_bookmarklet_toolbar_ui.js tests/test_site_bookmarklet_toolbar_entry.js`
Expected: PASS (58+ unit tests, 0 failures).

- [ ] **Step 5: Commit Task 2**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js
git commit -m "feat(bookmarklet-toolbar): add colon search namespaces, synced filter chips, and cleaner palette section labels"
```

---

### Task 3: KISS Keyboard Navigation (`PageUp`/`PageDown`/`Home`/`End`), Scroll Prevention, Chrome E2E & `dist/` Rebuild

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js:3917-3950, 4800-4862`
- Modify: `tests/test_bookmarklet_toolbar_ui.js`
- Modify: `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`
- Rebuild: `dist/` (via `python tools/build_dist.py`, verified synced)

**Interfaces:**

- Consumes: Task 1 & 2 palette UI (`overlayEls.paletteList`, `overlayEls.paletteSearch`, `state.paletteItems`, `state.paletteIndex`).
- Produces:
  - Helper `handlePaletteNavigationKey(e) -> boolean`:
    - Computes `pageStep = Math.max(1, Math.floor((overlayEls?.paletteList?.clientHeight || 272) / 48))`.
    - Handles when `state.paletteOpen && !state.settingsOpen && !state.managerOpen && !state.editorOpen && !state.exportOpen && !state.importOpen && !state.recordingHotkey`:
      - `PageDown`: clamps to `Math.min(list.length - 1, state.paletteIndex + pageStep)` (no wrap), calls `e.preventDefault()` + `e.stopPropagation()`, returns `true`.
      - `PageUp`: clamps to `Math.max(0, state.paletteIndex - pageStep)` (no wrap), calls `e.preventDefault()` + `e.stopPropagation()`, returns `true`.
      - `Home` / `End`: if `e.ctrlKey || !inSearchInputWithText` (where `inSearchInputWithText = isFromSearchInput && Boolean(overlayEls?.paletteSearch?.value)`), jumps to `0` / `list.length - 1`, calls `e.preventDefault()` + `e.stopPropagation()`, returns `true`; otherwise returns `false` so text-cursor `Home`/`End` inside `#palette-search` works untouched (Review Focus #2).
      - Also ensures `ArrowDown`, `ArrowUp`, `Enter` inside palette call `e.stopPropagation()` alongside `e.preventDefault()` so host shortcuts never see them.
  - Invokes `handlePaletteNavigationKey(e)` from both `paletteSearch` `keydown` and top-level `handleKeydown(e)` (when palette is open and no sub-modal is on top) so `PageUp`/`PageDown`/`Home`/`End` work and never scroll the host page even if focus moved off `#palette-search`.

- [ ] **Step 1: Write failing unit & E2E tests**

- In `tests/test_bookmarklet_toolbar_ui.js`, add test cases verifying:
  - With 15+ items (`paletteList.clientHeight = 240`, `pageStep = 5`), `PageDown` moves selection `0 -> 5 -> 10 -> 14` (clamping at last index without wrapping), and `PageUp` moves `14 -> 9 -> 4 -> 0` (clamping at `0` without wrapping), both setting `defaultPrevented === true` and `stopPropagation()` even when dispatched directly on `paletteSearch` or `paletteList`.
  - When `paletteSearch.value === ''`, `End` jumps to `list.length - 1` and `Home` jumps to `0` (`defaultPrevented === true`).
  - When `paletteSearch.value === 'dock'` and event targets `paletteSearch`, plain `Home` / `End` leaves `paletteIndex` unchanged and `defaultPrevented === false`, while `Ctrl+End` / `Ctrl+Home` jumps to last/first item and sets `defaultPrevented === true` (Review Focus #2).
  - Empty palette (`list.length === 0`) still intercepts `PageDown` / `PageUp` (`preventDefault` + `stopPropagation`) without throwing or scrolling the page.
- In `tests/test_bookmarklet_toolbar_chrome_e2e.mjs` (both Desktop Scenario 8 / new Scenario 9 and Mobile E2E):
  - **Desktop real Chrome E2E:** Open Command Palette on a tall scrollable page (`window.scrollY === 0` after `window.scrollTo(0, 0)`), test `PageDown` / `PageUp` / `End` / `Home` move `.bt-palette-item-active` and scroll `#palette-list` while `window.scrollY === 0` (page did NOT scroll!); test typing `settings:` + `Home` with text preserves cursor (`window.scrollY === 0`), test clicking `toggle-folder-hover` keeps `#palette-backdrop` open & updates badge to `'On'` with `#palette-search === shadowRoot.activeElement`, test scrolling `#palette-list`, clicking `sub-dock-position`, clicking `Top Right` (stays in sub-menu & moves `'Active'` badge), then clicking `← Back` / `Esc` restores scrolled position & query!
  - **Mobile (`412x924`, `hasTouch: true`) real Chrome E2E:** Verify `#palette-chips` fits cleanly within 412px without horizontal overflow, tapping `Settings` chip switches to `settings:` scope, tapping `Keep Folder & More Open After Run` updates `'On'` in-place WITHOUT focusing `#palette-search` (`sr.activeElement !== sr.getElementById('palette-search')`), and tapping `← Back` from a sub-menu also avoids focusing `#palette-search` on touch.

- [ ] **Step 2: Run UI unit tests to verify the new navigation assertions fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`
Expected: FAIL (`PageDown`/`PageUp`/`Home`/`End` not handled yet).

- [ ] **Step 3: Implement `handlePaletteNavigationKey` in `lib/BookmarkletToolbarUI.js`**

Wire `handlePaletteNavigationKey(e)` into `paletteSearch` `keydown` and `handleKeydown(e)` (`overlayShadow` / `doc`), plus `e.stopPropagation()` on `ArrowDown` / `ArrowUp` / `Enter` inside palette navigation.

- [ ] **Step 4: Rebuild `dist/` & run full verification suite**

Run:

```powershell
python tools/build_dist.py; node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_adapters.js tests/test_bookmarklet_toolbar_ui.js tests/test_site_bookmarklet_toolbar_entry.js; pytest -p no:pytest-qt tests/test_build_dist_sync.py; node --test tests/test_bookmarklet_toolbar_chrome_e2e.mjs
```

Expected: ALL pass (`build_dist.py` exit 0, all JS unit suites pass, `8/8` pytest sync pass, `2/2` Chrome E2E pass).

- [ ] **Step 5: Commit Task 3**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js tests/test_bookmarklet_toolbar_chrome_e2e.mjs
git commit -m "feat(bookmarklet-toolbar): add PageUp/PageDown/Home/End palette navigation with page-scroll prevention and E2E tests"
```
