# Site Bookmarklet Toolbar — Manager Overhaul & Unified Search Design

**Date:** 2026-11-27  
**Branch / Worktree:** `site-bookmarklet-toolbar/feat/manager-overhaul` (`.worktrees/manager-overhaul`)  
**Mockup:** `manager-layout-mockups.html`

---

## 1. Problem Statement

The Bookmarklet Manager's Library grid currently repeats a truncated `MusicBrainz Bookmar...` badge on every pack card even though pack metadata is already shown at the top of the Library. Combined with a 2-column grid and inline floating controls, long script titles truncate aggressively and look identical across sibling scripts (`Convert supported artist URLs t...`, `Open current page in Harmony ...`, `Open current artist page in SA...`).

Additionally:

- Manager search only indexes `name`, `description`, `packId`/`pack.name`, and `match` — missing script `label` (and custom toolbar labels), `id`, placed `folder` name, and pack `author`.
- Command Palette search and Manager search do not share a unified namespace parser or searchable-field definition, risking drift between surfaces and documentation.

---

## 2. Goals & Non-Goals

### Goals

1. **Grouped Library Sections with Pack Headers:** Group Library cards under clear section headers (`Local Scripts` first when non-empty, followed by installed packs sorted alphabetically by display name). Move pack metadata (`name`, `v<version>`, `by <author>`, filtered count, and `ⓘ` pack info popover) into each pack's section header and remove repetitive per-card source/pack badges.
2. **Cleaner Card Layout:** Preserve the 2-column desktop grid (collapsing to 1 column on mobile) while right-aligning card metadata/actions (`📁 Folder`, `✎`, `🗑`, `ⓘ`) so script titles receive maximum horizontal width with single-line ellipsis + hover tooltip.
3. **Pack `author` Metadata:** Add optional `author` support to bundled packs (`"author": "chaban"` in `BookmarkletToolbarPacks.js`) and preserve/backfill it in `BookmarkletToolbarCore.js`.
4. **Unified Search & Parity Across Manager + Command Palette:** Share a single declarative namespace registry and query parser in `BookmarkletToolbarCore.js` so Manager and Command Palette index the same script/pack fields and support consistent colon namespaces.
5. **Drift-Free Search Help:** Render concise in-UI search syntax help directly from the namespace registry (`?` popover in Manager & Command Palette), verified by unit tests so documentation cannot drift from parser behavior.
6. **Read-Only Pack Code Inspection & Forking (Option A):** Allow users to inspect bundled pack script source code and duplicate any pack script into a customizable Local Script via the existing `ⓘ` info popover and read-only Script Editor modal without adding extra buttons to every card.

### Non-Goals

- Changing Toolbar drag-and-drop semantics, folder drawer mechanics, or export/import JSON schema version (`schemaVersion: 1` remains compatible; optional `author` is additive).
- Adding multi-pack installation UI or remote pack fetching (the grouped header design prepares for multiple packs without adding remote management now).

---

## 3. UI & Layout Design

### 3.1 Library Header & Filter Chips

- **Top row:** `LIBRARY` label, expanded search input (`placeholder: "Search name, label, id, @match, folder:, pack:, author:…"`), and compact **`?`** search-syntax help button.
  - The standalone `Pack v2026.11.19 ⓘ` pill is removed from the top bar because pack details now live in each pack's section header.
- **Filter chips row (`#mgr-chips`):** Compact pill buttons with live counts (computed after the `This site only` toggle and before text/chip filtering so `All (N)` always equals the sum of visible section counts):
  - Mutually exclusive scope chips: `All (N)` · `Pinned (N)` · `In Folders (N)` · `Local (N)` · `Unplaced (N)`
  - Subtle vertical divider (`|`) followed by an orthogonal toggle pill **`🌐 This site only`** (becomes **`✓ This site only`** with green tint when active) that combines cleanly with any scope chip or search query (replacing the raw HTML checkbox while preserving `#mgr-only-site` behavior/accessibility).
  - Clicking a scope chip updates `#mgr-search` with the corresponding colon prefix (preserving any search term) and re-renders. Typing a matching colon prefix highlights the corresponding chip.
  - Chip clicks and `?` help example clicks use the same touch `pointerdown` focus guard (`pointerType === 'touch'`, `< 700ms`) so mobile taps never pop up the virtual keyboard.

### 3.2 Grouped Section Headers (Sticky)

- **Order:**
  1. `Local Scripts` (omitted when 0 local scripts match) — subtitle `Custom bookmarklets`, live count pill.
  2. Installed packs sorted alphabetically by `pack.name || pack.id` (each omitted when 0 scripts in that pack match) — title `pack.name`, meta `v<version> · by <author>` (omitting missing parts cleanly), live count pill, and clickable **`ⓘ`** pack info button opening the pack details popover (name, id, version, author, description, clickable homepage link).
- Scripts within `Local Scripts` and within each Pack section are sorted alphabetically by `name`.
- Each group renders in its own `<section class="bt-lib-group">` container containing:
  - A **sticky section header** (`.bt-group-hdr`: `position: sticky; top: 0; z-index: 10; background: var(--bt-bg)`) so scrolling through the Library smoothly hands off section headers at the top edge of the scroll container.
  - A 2-column desktop card grid (`.bt-group-grid`: `repeat(2, minmax(0, 1fr))`, `align-items: start`), collapsing to 1 column on mobile (`<= 640px`).

### 3.3 Library Cards & Orphaned/Removed Pack Scripts

- Every card occupies a **strictly single-row**, uniform-height grid cell:
  - Left: drag grip (`⋮⋮`), pin toggle (`★`/`☆`), single-line ellipsis title (`flex: 1 1 auto; min-width: 0`).
  - Right (aligned container): optional `📁 <Folder>` badge (clicking selects that folder in the sticky drawer), `✎` + `🗑` buttons (local scripts) or `🗑` remove button (orphaned/removed pack scripts), and `ⓘ` script info button (popover shows full name, description, `id`, `label`, and `@match` patterns).
  - **Zero per-card source/pack badges** (`Local` / `MusicBrainz Bookmarklets` are already communicated by the section header).
  - **Orphaned / removed pack scripts (`removed: true`):** Keep their original script name prefixed with the `⚠` icon and subtle amber card tint, plus the established **`🗑`** remove icon button on the card. Inside their `ⓘ` popover and read-only code viewer modal, display a `⚠ Removed from bundled pack` notice and replace `Duplicate as Local` with **`Convert to Local`**.
  - **Hover truncation tooltip:** Preserves the existing instant hover tooltip showing the full untruncated title whenever `title.scrollWidth > title.clientWidth`, automatically suppressed while any popover or drag is active.

### 3.4 Read-Only Pack Code Viewer & Duplicate/Convert as Local (Option A)

- Inside a pack script's `ⓘ` info popover, add a compact action row with **`</> View code`** and **`Duplicate as Local`** (or **`Convert to Local`** when `removed: true`). Local scripts already have `✎` on the card and do not show these actions.
- Clicking **`</> View code`** closes the popover and opens the existing Script Editor modal (`#editor-backdrop`) in **read-only mode**:
  - Header shows the script title and close button (no redundant `Read-only (Pack)` pill).
  - Name, Description, `@match`, and JavaScript Code inputs are `readOnly = true` (scrollable & text-selectable, non-editable).
  - Footer shows `"Bundled pack script (read-only). Duplicate to customize."` alongside **`Copy code`** (copies `script.code` to clipboard with toast confirmation) and **`Duplicate as Local`** (or **`Convert to Local`** for orphaned scripts).
- Clicking **`Duplicate as Local`** opens `#editor-backdrop` in normal editable **"New Local Script"** mode pre-filled with `<name> (Copy)`, description, `@match` patterns, and code so the user can review/edit and save under `Local Scripts`. Clicking **`Convert to Local`** on a removed pack script runs the existing `Core.convertRemovedPackScriptToLocal` conversion cleanly.
- Reopening the Editor modal for a normal Local Script or `+ New Local Script` resets `readOnly = false` and restores the standard `Save` footer cleanly.

### 3.5 Escape Key Hierarchy for Popovers

- Pressing `Escape` while a script `ⓘ` popover, pack `ⓘ` popover, or `?` search-help popover is open closes **only that popover** (stopping propagation) without dismissing the underlying Manager modal or Command Palette.

---

## 4. Unified Search Registry & Drift-Free Docs (`BookmarkletToolbarCore.js`)

### 4.1 Declarative `SEARCH_NAMESPACES` Registry

`BookmarkletToolbarCore.js` exports a frozen `SEARCH_NAMESPACES` array where each entry defines:

- `scope`: canonical scope key
- `prefix`: canonical display prefix (e.g. `'pack:'`)
- `aliases`: accepted prefix names without colon (e.g. `['pack', 'packs']`)
- `surfaces`: `['manager']`, `['palette']`, or `['manager', 'palette']`
- `chipScope`: mapped chip key (`'all'`, `'scripts'`, `'commands'`, `'settings'`, `'local'`, `'pinned'`, `'folder'`, `'unplaced'`)
- `example`: short example string (e.g. `'pack:chaban'`)
- `description`: concise 4–8 word explanation for the `?` help popover

| Prefix | Aliases | Surfaces | Behavior |
| :--- | :--- | :--- | :--- |
| `local:` | `local` | Palette, Manager | Local custom scripts only |
| `pack:` | `pack`, `packs` | Palette, Manager | Pack scripts matching pack `id`, `name`, `author`, or `description` |
| `author:` | `author` | Palette, Manager | Scripts whose pack (or script) `author` matches |
| `folder:` | `folder`, `folders` | Palette, Manager | Scripts placed in a folder matching term (or any folder if term empty) |
| `match:` | `match` | Palette, Manager | Scripts whose `@match` patterns include term |
| `pinned:` | `pinned` | Manager | Scripts pinned directly to the top-level toolbar |
| `unplaced:` | `unplaced` | Manager | Scripts neither pinned on toolbar nor placed in any folder |
| `scripts:` | `scripts`, `script` | Palette | All matching scripts (`Recently Run` + `Scripts`) |
| `recent:` | `recent` | Palette | Recently run scripts only |
| `commands:` | `commands`, `command`, `cmds`, `cmd`, `actions`, `action` | Palette | Palette `Commands` section |
| `settings:` | `settings`, `setting`, `set` | Palette | Palette `Settings` section + direct-search options |

### 4.2 Shared Parser & Matcher Helpers

- `Core.getSearchNamespaces(surface)`: returns registry entries enabled for `'manager'` or `'palette'`.
- `Core.parseSearchQuery(rawQuery, surface)`: dynamically builds/uses the prefix matcher from `getSearchNamespaces(surface)` and returns `{ scope, prefix, term, chipScope }`.
- `Core.stripSearchPrefix(rawQuery, surface)`: strips any recognized prefix for `surface` cleanly (used by filter chips in both Manager and Palette).
- `Core.matchesScriptSearch(script, parsed, ctx)`: shared script predicate used by **both** Manager and Command Palette, indexing:
  - `script.id`, `script.name`, `script.label`, custom `placedLabel` (from `layout`), `script.description`, `script.match[]`, `placedFolderName`, `script.source`, and pack `id` / `name` / `author` / `description`.

### 4.3 Drift-Free In-UI Help Popover

- Both Manager (next to `#mgr-search`) and Command Palette (compact `?` icon button in search row or footer) provide a lightweight **`?`** button that toggles a fixed, viewport-clamped help popover built purely with DOM nodes (CSP / Trusted Types safe, zero `innerHTML`).
- Its rows are generated directly by iterating `Core.getSearchNamespaces(surface)`, guaranteeing the UI docs always list the exact prefixes, aliases, and examples supported by `Core.parseSearchQuery`.
- Clicking an example inside the `?` popover can optionally insert that prefix into the search box and close the popover.

---

## 5. Pack `author` Field & Cache Backfill

- `lib/BookmarkletToolbarPacks.js`: add `"author": "chaban"` to `chaban-bookmarklets`.
- `lib/BookmarkletToolbarCore.js`:
  - `syncPackCache(cachedPack, bundledPack, layout)` stores `author: typeof bundledPack.author === 'string' ? bundledPack.author : ''`.
  - When `cachedPack.version === bundledPack.version`, still update `cachedPack` if `author` (or `description`/`homepage`) was missing in storage so existing installs pick up `"chaban"` without needing a pack version bump.

---

## 6. Verification Plan

1. **Core unit tests (`tests/test_bookmarklet_toolbar_core.js`):**
   - `SEARCH_NAMESPACES`, `getSearchNamespaces('manager' | 'palette')`, `parseSearchQuery`, `stripSearchPrefix`, and `matchesScriptSearch` across `label`, custom toolbar label, `id`, `author`, `pack:`, `folder:`, `match:`, `pinned:`, `unplaced:`.
   - `syncPackCache` preserves and backfills `author` cleanly on existing cached packs.
2. **UI unit tests (`tests/test_bookmarklet_toolbar_ui.js`):**
   - Grouped section rendering (`Local Scripts` first, then packs alphabetically with version/author/count/`ⓘ` pack popover), zero per-card pack badges, right-aligned card actions.
   - Manager `#mgr-chips` counts & bidirectional prefix sync (`local:`, `pinned:`, `folder:`, `unplaced:`, `pack:`, `author:`, `match:`).
   - Command Palette parity for `pack:`, `author:`, `folder:`, `match:`, and `label`/`id` matching.
   - Drift-prevention test: asserts every prefix in `Core.getSearchNamespaces('manager')` and `Core.getSearchNamespaces('palette')` appears in the corresponding rendered `?` help popover.
   - Read-only pack code viewer: clicking `</> View code` inside a pack script's `ⓘ` popover opens `#editor-backdrop` in read-only mode with `Copy code` and `Duplicate as Local`, and clicking `Duplicate as Local` transitions cleanly to editable new-local mode pre-filled with the pack script's fields.
3. **Build & E2E (`tools/build_dist.py`, `tests/test_build_dist_sync.py`, `tests/test_bookmarklet_toolbar_chrome_e2e.mjs`):**
   - Rebuild `dist/`, pass `pytest -p no:pytest-qt tests/test_build_dist_sync.py`, and add desktop + `412x924` mobile Chrome E2E checks for grouped Manager sections, pack header popover, `?` search help popover, and filter chips.
