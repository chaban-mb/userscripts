# Site Bookmarklet Toolbar — Manager Overhaul & Unified Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Overhaul the Bookmarklet Manager with sticky grouped Library sections, pack metadata in section headers, uniform single-row cards, orthogonal `This site only` toggle pill, Option A read-only pack code inspection (`</> View code` / `Copy` / `Duplicate` / `Convert`), and a single-source-of-truth search namespace registry with drift-free `?` help popovers shared across Manager and Command Palette.

**Architecture:** `BookmarkletToolbarCore.js` owns the canonical `SEARCH_NAMESPACES` registry, `parseSearchQuery(rawQuery, surface)`, `stripSearchPrefix(rawQuery, surface)`, `matchesScriptSearch(script, parsed, ctx)`, and `syncPackCache` `author` backfilling. `BookmarkletToolbarPacks.js` adds `"author": "chaban"` to the bundled pack. `BookmarkletToolbarUI.js` consumes Core's registry for both Manager (`#mgr-chips`, `#mgr-search`, `#mgr-search-help`, sticky `<section class="bt-lib-group">` headers, uniform cards, and read-only `#editor-backdrop`) and Command Palette (`#palette-search`, `#palette-search-help`, `#palette-chips`, and `Escape` popover tier).

**Tech Stack:** Vanilla JavaScript (ES2022+, strict CSP / Trusted Types — zero `innerHTML`, `adoptedStyleSheets`), Node.js built-in test runner (`node --test`), Python `tools/build_dist.py` + `pytest -p no:pytest-qt`, Headless Chrome CDP E2E (`tests/test_bookmarklet_toolbar_chrome_e2e.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-27-manager-overhaul-design.md`

## Global Constraints

- Edit only `lib/*.js`, `src/*.user.js`, `tests/*`, and `docs/*` inside `.worktrees/manager-overhaul`; never edit `dist/` directly (`python tools/build_dist.py` regenerates `dist/`).
- Preserve strict CSP / Trusted Types safety: zero `innerHTML`, zero inline `<style>` tags (`adoptedStyleSheets` only), zero `eval`.
- Preserve existing `@updateURL`, `@downloadURL`, and `@version` (do not bump `@version`).
- Keep `Command Palette` `#palette-chips` untouched (`All | Scripts | Commands | Settings`); shared script namespaces (`pack:`, `author:`, `folder:`, `match:`, `local:`) map to `Scripts`.
- Keep all Manager Library cards strictly single-row and uniform height (`align-items: start`, no second row on removed pack scripts, zero per-card source/pack badges).
- Do not add a `"Reset filters"` button in empty states (KISS) and do not show a `Read-only (Pack)` pill in the code viewer modal header.

## Review Focus

1. **Legacy cached pack without `author`:** An existing user whose `GM` storage already caches `chaban-bookmarklets` at version `"2026.11.19"` without an `author` field must automatically get `author: "chaban"` backfilled on startup so `by chaban` and `author:chaban` work without bumping the pack version.
2. **`Escape` hierarchy with popovers & modals:** Pressing `Escape` while a script `ⓘ` popover, pack `ⓘ` popover, or `?` search-help popover is open must close **only** that popover (never Manager or Command Palette); pressing `Escape` in the read-only pack code modal must close **only** `#editor-backdrop`.
3. **Editor modal read-only reset:** Opening a pack script via `</> View code` (read-only) and then closing it and clicking `+ New Local Script` or a local script's `✎` button must reset all inputs to `readOnly = false` and restore the standard `Save` footer.
4. **Touch virtual-keyboard guard on Manager chips & `?` help examples:** Tapping `#mgr-chips`, `#mgr-only-site`, or a clickable example inside `#mgr-search-help` / `#palette-search-help` on touch (`pointerdown` `pointerType === 'touch'`, `< 700ms`) must not pop up the virtual keyboard via `.focus()`, while desktop mouse clicks still focus cleanly.
5. **Removed/orphaned pack script card parity & conversion:** A removed pack script (`removed: true`) must render in a normal single-row 2-column cell with `⚠` icon, amber tint, and `🗑` remove button, and show `Convert to Local` (instead of `Duplicate as Local`) in both its `ⓘ` popover and read-only code modal, preserving existing `convertRemovedPackScriptToLocal` behavior.

---

### Task 1: Pack `author` Support & Unified Search Registry in Core + Packs

**Files:**

- Modify: `lib/BookmarkletToolbarPacks.js:10-20`
- Modify: `lib/BookmarkletToolbarCore.js:272-380, 995-1015, 1440-1490`
- Test: `tests/test_bookmarklet_toolbar_core.js`

**Interfaces:**

- Consumes: `Core.getPlacement(layout, scriptId)`, `Core.scriptMatchesUrl(script, url)`.
- Produces:
  - `Core.SEARCH_NAMESPACES` (frozen array of `{ scope, prefix, aliases, surfaces, chipScope, example, description }`)
  - `Core.getSearchNamespaces(surface: 'manager' | 'palette') -> Array<NamespaceDef>`
  - `Core.parseSearchQuery(rawQuery: string, surface: 'manager' | 'palette') -> { scope: string, prefix: string | null, term: string, chipScope: string }`
  - `Core.stripSearchPrefix(rawQuery: string, surface: 'manager' | 'palette') -> string`
  - `Core.matchesScriptSearch(script, parsed, ctx: { packs, layout }) -> boolean`
  - `packCache.author: string` preserved & backfilled by `Core.syncPackCache(...)`

- [ ] **Step 1: Write failing tests in `tests/test_bookmarklet_toolbar_core.js`**

Add a test covering:

- `Core.SEARCH_NAMESPACES` is frozen and `Core.getSearchNamespaces('manager')` / `Core.getSearchNamespaces('palette')` return the spec's exact prefixes (`pack:`, `author:`, `folder:`, `match:`, `local:`, `pinned:`, `unplaced:` for manager; `local:`, `pack:`, `author:`, `folder:`, `match:`, `scripts:`, `recent:`, `commands:`, `settings:` for palette).
- `Core.parseSearchQuery` resolves aliases (`packs:`, `folders:`, `set:`, `cmd:`, `actions:`, `script:`), maps palette script namespaces (`pack:`, `author:`, `folder:`, `match:`, `local:`, `recent:`, `scripts:`) to `chipScope: 'scripts'`, and maps manager `pack:`/`author:`/`match:` to `chipScope: 'all'`.
- `Core.stripSearchPrefix('folder: Edit', 'manager') === 'Edit'` and `Core.stripSearchPrefix('settings: dock', 'palette') === 'dock'`.
- `Core.matchesScriptSearch` matches `script.id`, `script.label`, custom `placedLabel` in `layout`, `placedFolderName` (for `folder:Edit` and general search), `pack.author` (`author:chaban`), `pack:` (`pack:chaban-bookmarklets`), `match:` (`match:spotify`), `pinned:`, and `unplaced:`.
- `Core.syncPackCache` stores `author` and backfills `author` when `cachedPack.version === bundledPack.version` and `cachedPack.author` is missing (Review Focus #1).

- [ ] **Step 2: Run Core unit test to verify it fails**

Run: `node --test tests/test_bookmarklet_toolbar_core.js`  
Expected: FAIL (`Core.SEARCH_NAMESPACES` / `Core.parseSearchQuery` undefined).

- [ ] **Step 3: Implement `author` in `lib/BookmarkletToolbarPacks.js` and unified search + `author` backfill in `lib/BookmarkletToolbarCore.js`**

- Add `"author": "chaban"` to `chaban-bookmarklets` in `lib/BookmarkletToolbarPacks.js`.
- In `lib/BookmarkletToolbarCore.js`:
  - Update `syncPackCache` (including same-version fast path) and pack normalizer (`line ~1007`) to preserve and backfill `author: typeof bundledPack.author === 'string' ? bundledPack.author : ''`.
  - Add frozen `SEARCH_NAMESPACES`, `getSearchNamespaces(surface)`, `parseSearchQuery(rawQuery, surface)`, `stripSearchPrefix(rawQuery, surface)`, and `matchesScriptSearch(script, parsed, ctx)` and export all five from the Core module.

- [ ] **Step 4: Run Core unit test to verify it passes**

Run: `node --test tests/test_bookmarklet_toolbar_core.js`  
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add lib/BookmarkletToolbarPacks.js lib/BookmarkletToolbarCore.js tests/test_bookmarklet_toolbar_core.js
git commit -m "feat(bookmarklet-toolbar): add pack author metadata and unified search namespace registry in Core"
```

---

### Task 2: Grouped Sticky Library Sections, Orthogonal Site Pill, Uniform Cards & `?` Search Help

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js` (Manager CSS, `buildOverlaySkeleton` Manager Library header/chips/help, `renderManagerView` grouped sections & single-row cards, popover builder)
- Test: `tests/test_bookmarklet_toolbar_ui.js`

**Interfaces:**

- Consumes: `Core.getSearchNamespaces('manager')`, `Core.parseSearchQuery(raw, 'manager')`, `Core.stripSearchPrefix(raw, 'manager')`, `Core.matchesScriptSearch(script, parsed, { packs, layout })`.
- Produces:
  - Sticky section containers `<section class="bt-lib-group">` with `.bt-group-hdr` (`position: sticky; top: 0`) and `.bt-group-grid` (`repeat(2, minmax(0, 1fr))`, `align-items: start`, 1-col on `<= 640px`).
  - `#mgr-chips` scope chips (`All (N)`, `Pinned (N)`, `In Folders (N)`, `Local (N)`, `Unplaced (N)`) + vertical divider + orthogonal `#mgr-only-site` toggle button (`aria-pressed`).
  - `#mgr-search-help` (`?` button) opening a drift-free search-syntax popover populated directly from `Core.getSearchNamespaces('manager')` with clickable examples and touch focus guard.
  - Shared `renderSearchHelpPopover(surface, anchorEl, onSelectExample)` helper for reuse in Task 3.

- [ ] **Step 1: Update affected existing tests and add failing Task 2 tests in `tests/test_bookmarklet_toolbar_ui.js`**

- Update line `912` (`pack-badge-label`) to assert the pack section header displays `MusicBrainz Bookmarklets`, `v2026.11.19`, and count.
- Update line `915-920` (`old_removed` conversion) to open `old_removed`'s `ⓘ` popover and click `Convert to Local` (Review Focus #5).
- Add a new test verifying:
  - `Local Scripts` renders before `MusicBrainz Bookmarklets` (alphabetical within each section), pack header shows `v2026.11.19 · by chaban`, live count, and clickable `ⓘ` pack info popover.
  - Pack cards omit source/pack badges (`Local` / `MusicBrainz Bookmarklets`), keep uniform single-row structure, and `old_removed` renders `⚠` + `🗑` on card without a second row (Review Focus #5).
  - `#mgr-chips` counts update when `#mgr-only-site` (`aria-pressed`) is toggled; clicking chips prefixes `#mgr-search` while preserving terms; touch `pointerdown` suppresses `#mgr-search.focus()` while mouse click focuses (Review Focus #4).
  - Clicking `#mgr-search-help` renders every prefix from `Core.getSearchNamespaces('manager')` (drift test), and clicking an example inserts it into `#mgr-search`.
  - CSS rules verify `.bt-group-hdr` has `position: sticky; top: 0` and `.bt-group-grid` has `align-items: start`.

- [ ] **Step 2: Run UI unit tests to verify they fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`  
Expected: FAIL on the new Manager assertions.

- [ ] **Step 3: Implement grouped sticky sections, orthogonal `#mgr-only-site` pill, `#mgr-chips`, uniform cards, and `#mgr-search-help` in `lib/BookmarkletToolbarUI.js`**

- Add CSS for `.bt-lib-group`, `.bt-group-hdr` (`position: sticky; top: 0; z-index: 10; background: var(--bt-bg)`), `.bt-group-grid` (`align-items: start`), `.bt-chips-row`, `.bt-chip-divider`, `.bt-site-toggle`, `.bt-help-btn`, and `.bt-card-meta`.
- Replace `#pack-badge-label` and checkbox `#mgr-only-site` in Manager skeleton with `#mgr-search-help` (`?`) and `#mgr-chips` containing scope chips + divider + `#mgr-only-site` toggle button (`aria-pressed`), wired to a touch `pointerdown` timestamp guard.
- Refactor `renderManagerView()` to filter via `Core.parseSearchQuery(state.mgrSearch, 'manager')` + `Core.matchesScriptSearch`, compute chip counts after `mgrOnlySite`, sort `Local Scripts` first then packs alphabetically (scripts sorted alphabetically by `name` inside each section), omit per-card source badges, right-align card controls, preserve hover truncation tooltip, and keep removed pack cards single-row with `⚠` + `🗑` + popover `Convert to Local`.
- Implement shared `renderSearchHelpPopover(surface, anchorEl, onSelectExample)` using `Core.getSearchNamespaces(surface)` with zero `innerHTML`.

- [ ] **Step 4: Run JS unit tests to verify they pass**

Run: `node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_ui.js`  
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js
git commit -m "feat(bookmarklet-toolbar): add sticky grouped Manager sections, filter chips, site pill, and search help"
```

---

### Task 3: Command Palette Unified Search Parity, `?` Help Popover & `Escape` Popover Tier

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js` (`renderPaletteView`, `#palette-search-help`, `handleKeydown` Escape hierarchy)
- Test: `tests/test_bookmarklet_toolbar_ui.js`

**Interfaces:**

- Consumes: `Core.getSearchNamespaces('palette')`, `Core.parseSearchQuery(raw, 'palette')`, `Core.stripSearchPrefix(raw, 'palette')`, `Core.matchesScriptSearch(script, parsed, { packs, layout })`, and `renderSearchHelpPopover` from Task 2.
- Produces:
  - Command Palette `#palette-search-help` (`?` button in search row, hidden inside sub-views) populated from `Core.getSearchNamespaces('palette')`.
  - Independent `Escape` tier in `handleKeydown` closing `openInfoId` / search-help popover before Manager/Palette (Review Focus #2).

- [ ] **Step 1: Write failing tests in `tests/test_bookmarklet_toolbar_ui.js`**

Add a test verifying:

- Command Palette matches scripts by `label`, custom toolbar `label`, `id`, `pack:`, `author:`, `folder:`, and `match:`, mapping those script namespaces to the existing `Scripts` chip while keeping `#palette-chips` (`All | Scripts | Commands | Settings`) unchanged.
- Clicking `#palette-search-help` displays every prefix from `Core.getSearchNamespaces('palette')` (drift test), hides inside sub-views, and clicking an example inserts it into `#palette-search` (respecting touch focus guard, Review Focus #4).
- Pressing `Escape` while a Manager `ⓘ` popover or `?` search-help popover is open closes **only** that popover and keeps Manager/Palette open (Review Focus #2).

- [ ] **Step 2: Run UI unit tests to verify they fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`  
Expected: FAIL on `#palette-search-help`, `author:`/`folder:` palette parity, and `Escape` popover tier.

- [ ] **Step 3: Wire Core search helpers, `#palette-search-help`, and `Escape` popover tier in `lib/BookmarkletToolbarUI.js`**

- Replace local `parsePaletteQuery` / `PALETTE_PREFIX_RE` with `Core.parseSearchQuery(state.paletteQuery, 'palette')`, `Core.stripSearchPrefix(state.paletteQuery, 'palette')`, and `Core.matchesScriptSearch(...)`.
- Add `#palette-search-help` (`?` button) in `#palette-search-row` (hidden when `activeSub` is set), wired to `renderSearchHelpPopover('palette', ...)`.
- In `handleKeydown(e)`, promote `if (state.openInfoId)` (covering script `ⓘ`, pack `ⓘ`, and `?` help popovers) above `state.paletteOpen || state.managerOpen` with `e.preventDefault(); e.stopPropagation();` so `Escape` dismisses only the popover first.

- [ ] **Step 4: Run JS unit tests to verify they pass**

Run: `node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_adapters.js tests/test_bookmarklet_toolbar_ui.js tests/test_site_bookmarklet_toolbar_entry.js`  
Expected: PASS (0 failures).

- [ ] **Step 5: Commit**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js
git commit -m "feat(bookmarklet-toolbar): unify Command Palette search namespaces, add search help, and fix Escape popover tier"
```

---

### Task 4: Option A Read-Only Pack Code Viewer (`</> View code`), `dist/` Build & Headless Chrome E2E

**Files:**

- Modify: `lib/BookmarkletToolbarUI.js` (pack script `ⓘ` popover actions + read-only mode on `#editor-backdrop`)
- Test: `tests/test_bookmarklet_toolbar_ui.js`
- Test: `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`

**Interfaces:**

- Consumes: existing `#editor-backdrop` DOM (`editorTitle`, `edName`, `edDesc`, `edMatch`, `edCode`), `Core.convertRemovedPackScriptToLocal`, and `showToast`.
- Produces:
  - `openReadOnlyPackCodeModal(script)` setting `state.editorReadOnly = true`, `readOnly = true` on all inputs, hiding `Save`, and showing `Copy code` + `Duplicate as Local` (or `Convert to Local` when `script.removed`).
  - `openEditorModal(...)` resetting `state.editorReadOnly = false` and restoring editable inputs + `Save` footer (Review Focus #3).

- [ ] **Step 1: Write failing unit tests in `tests/test_bookmarklet_toolbar_ui.js` and update/add Chrome E2E tests in `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`**

- Unit test in `tests/test_bookmarklet_toolbar_ui.js`:
  - Opening a pack script's `ⓘ` popover shows `</> View code` and `Duplicate as Local` (local scripts omit both).
  - Clicking `</> View code` opens `#editor-backdrop` with `readOnly === true` on `edName`/`edDesc`/`edMatch`/`edCode`, no `Read-only (Pack)` pill in header, and footer buttons `Copy code` + `Duplicate as Local`.
  - Clicking `Duplicate as Local` switches `#editor-backdrop` to editable New Local mode (`readOnly === false`) pre-filled with `<name> (Copy)` and code; saving creates the local script.
  - Closing read-only mode and opening `+ New Local Script` or local `✎` restores editable mode cleanly (Review Focus #3).
  - For a removed pack script (`old_removed`), `ⓘ` popover and read-only modal show `Convert to Local` and convert it cleanly (Review Focus #5).
- E2E updates in `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`:
  - Update line `2000-2001` (`mgr-only-site`) to click the orthogonal `#mgr-only-site` toggle pill.
  - Add desktop + `412x924` mobile E2E assertions verifying sticky `.bt-group-hdr` (`position: sticky`), pack header `ⓘ` popover, `?` search help popover + `Escape` closing only the popover, `</> View code` read-only modal + `Duplicate as Local`, and mobile touch non-focus on `#mgr-chips`.

- [ ] **Step 2: Run UI unit tests to verify they fail**

Run: `node --test tests/test_bookmarklet_toolbar_ui.js`  
Expected: FAIL on `</> View code` / read-only editor assertions.

- [ ] **Step 3: Implement Option A read-only pack code viewer in `lib/BookmarkletToolbarUI.js`**

- Add `state.editorReadOnly = false` and `state.editorReadOnlyScript = null`.
- Add read-only footer actions (`#editor-copy-code`, `#editor-duplicate-local`, read-only footer note) inside `#editor-backdrop` without any `Read-only (Pack)` header pill.
- Add `</> View code` and `Duplicate as Local` (or `Convert to Local` when `script.removed`) inside pack script `ⓘ` popovers.
- Implement `openReadOnlyPackCodeModal(script)` and ensure `openEditorModal(...)` / `closeEditorModal()` reset `readOnly = false` on all inputs and toggle standard vs read-only footers cleanly.

- [ ] **Step 4: Build `dist/` and run full verification suite**

Run inside `.worktrees/manager-overhaul`:

```powershell
python tools/build_dist.py
node --test tests/test_bookmarklet_toolbar_core.js tests/test_bookmarklet_toolbar_adapters.js tests/test_bookmarklet_toolbar_ui.js tests/test_site_bookmarklet_toolbar_entry.js
pytest -p no:pytest-qt tests/test_build_dist_sync.py
node --test tests/test_bookmarklet_toolbar_chrome_e2e.mjs
```

Expected: All unit tests, `8/8` `pytest` sync tests, and `2/2` Headless Chrome E2E tests pass with 0 failures.

- [ ] **Step 5: Commit**

```bash
git add lib/BookmarkletToolbarUI.js tests/test_bookmarklet_toolbar_ui.js tests/test_bookmarklet_toolbar_chrome_e2e.mjs
git commit -m "feat(bookmarklet-toolbar): add read-only pack code viewer, Duplicate/Convert actions, and Chrome E2E tests"
```
