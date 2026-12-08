# Unified SVG Icon System & Micro-Interactions — Design Spec

**Date:** 2026-11-28
**Target:** `Site Bookmarklet Toolbar` (`lib/BookmarkletToolbarUI.js`)
**Reference Mockup:** `icon-svg-mockups.html` (Light & Dark themes, interactive states)

---

## 1. Problem & Goals

Several icons across the Manager, Command Palette, Toolbar Strip, Folder Drawer, Popovers, and Dock still rely on OS-dependent Unicode symbols and color emojis (`⠿`, `☆`/`★`, `📁`, `⚙`, `🌐`, `✓`, `⚠`, `</>`, `×`, `?`, `⌘`, `▾`/`▸`, `←`, `↗`, `+`). On Windows in particular, Segoe UI Symbol and Segoe UI Emoji render these at mismatched weights, inconsistent baselines, and low contrast in Light theme.

**Goals:**

1. Replace all remaining UI icon glyphs with a single unified set of Lucide-style `currentColor` stroke SVGs constructed exclusively via `doc.createElementNS('http://www.w3.org/2000/svg', ...)` (zero `innerHTML`, 100% CSP & TrustedHTML safe).
2. Standardize visual weight (`viewBox="0 0 16 16"`, `stroke-width="1.5–1.8"`, `stroke-linecap="round"`, `stroke-linejoin="round"`), sizing (`12px–14px`), and Light/Dark contrast across every surface.
3. Add consistent, lightweight CSS hover/active micro-interactions (`prefers-reduced-motion`-safe) for every interactive icon.
4. Preserve semantic `data-action`, `title`, and `aria-label` attributes so keyboard, screen-reader, unit-test, and Chrome E2E ergonomics improve rather than regress.

**Non-Goals:**

- Do not modify the existing Bookmark Bolt SVG (`createBookmarkBoltSvg`) on the floating Dock handle.
- Do not replace inline prose characters in keyboard hints (e.g. `↑/↓ navigate • Enter run`).

---

## 2. Architecture: Shared SVG Icon Builder

Extend `createActionIconSvg(doc, kind, opts)` in `lib/BookmarkletToolbarUI.js` into a single registry-driven icon builder (e.g. `createIconSvg(doc, kind, { size = 14, className = '' } = {})`):

- Creates `<svg>` via `createSvgElement(doc, 'svg')` (`createElementNS(SVG_NS, tag)` with mock-DOM fallback).
- Sets `viewBox="0 0 16 16"`, `width`, `height`, `fill="none"`, `stroke="currentColor"`, `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`, and class `bt-icon-svg bt-icon-${kind}` (plus any caller `className`).
- Provides a compact `makeIconLabel(doc, iconKind, text, { size, iconPos = 'left' })` helper for icon+text buttons (`New Local Script`, `Settings`, `Matches this page`, `View code`, `Folder`, `Back`, external links) so spacing and alignment (`display: inline-flex; align-items: center; gap: 5px–6px`) are uniform everywhere.

---

## 3. Complete 17-Icon Catalog & Surface Inventory

| # | Icon Key | Replaces | Status | Default Size | Surfaces |
| --- | ---------- | ---------- | -------- | -------------- | ---------- |
| 1 | `edit` | `✎` | Landed (`3d85b8c`) | `14px` | Local script card edit button |
| 2 | `trash` | `🗑` | Landed (`3d85b8c`) | `14px` | Local card delete, removed pack card delete, folder drawer delete |
| 3 | `info` | `ⓘ` | Landed (`3d85b8c`) | `14px` | Library card details button, pack section header details button |
| 4 | `grip` | `⠿` | New | `14px` | Library card drag handle (`.bt-grip`), Toolbar strip pill drag handle |
| 5 | `star` | `☆` / `★` | New | `14px` / `13px` | Library card pin toggle (`.bt-star-btn`), Toolbar strip pinned pill unpin button |
| 6 | `folder` | `📁` | New | `13px` / `12px` | Toolbar strip folder pills, Library card folder badge (`.bt-badge-folder`), Folder drawer header, Dock overflow folder rows |
| 7 | `settings` | `⚙` | New | `14px` | Manager header `Settings`, Command Palette footer `Settings`, Command Palette Settings-group rows |
| 8 | `globe` | `🌐` | New | `13px` | Manager `#mgr-only-site` toggle (`Matches this page`, inactive) |
| 9 | `check` | `✓` | New | `13px` | Manager `#mgr-only-site` toggle (`Matches this page`, active), inline edit confirm button |
| 10 | `warning` | `⚠` | New | `14px` / `13px` | Removed/orphaned pack script card slot, toolbar pill warning indicator, script `ⓘ` popover removal notice |
| 11 | `code` | `</>` | New | `13px` | Pack script `ⓘ` popover `View code` button |
| 12 | `close` | `×` | New | `14px` / `12px` | All 7 modal close buttons (`palette`, `manager`, `settings`, `editor`, `confirm`, `export`, `import`) & folder drawer item remove (`12px`) |
| 13 | `help` | `?` | New | `14px` | Manager `#mgr-search-help` & Command Palette `#palette-search-help` |
| 14 | `command` | `⌘` | New | `14px` | Dock Command Palette trigger button & Command Palette search bar badge |
| 15 | `chevron-down` / `chevron-right` | `▾` / `▸` | New | `12px` | Toolbar strip folder pill, Dock folder dropdown button, Dock overflow inline folder toggle |
| 16 | `arrow-left` | `←` | New | `13px` | Command Palette sub-view `Back` row |
| 17 | `external-link` | `↗` | New | `12px` | Editor `@match docs` link & Pack `ⓘ` popover homepage link |
| 18* | `plus` | `+` | New | `13px` / `12px` | Manager `+ New Local Script` primary button & Toolbar strip `+ Folder` button |

*(Note: `chevron-down` and `chevron-right` share the same chevron geometry with rotation or distinct path, making 17 distinct icon families.)*

---

## 4. Hover, Active & Toggle Micro-Interactions

All transitions are fast (`120ms–220ms ease`) and respect `@media (prefers-reduced-motion: reduce)` by disabling `transform` transitions while preserving color/border state changes.

| Control / Icon | Resting | Hover | Active / Open / Toggled |
| ---------------- | --------- | ------- | ------------------------- |
| **Star (`.bt-star-btn`)** | `color: var(--bt-muted)`, `fill: rgba(251, 191, 36, 0)` (transparent so CSS interpolates smoothly instead of snapping from `none`) | `color: #fbbf24`, `fill: rgba(251, 191, 36, 0.22)`, `<svg>` `transform: scale(1.1)` (`transform-origin: center`) | `.bt-star-active`: `color: #fbbf24`, `fill: rgba(245, 158, 11, 1)` (dark: `rgba(251, 191, 36, 1)`); hover deepens + `<svg>` `scale(1.1)` |
| **Trash (`.bt-mini-btn-danger`)** | `color: var(--bt-fg)`, `border: var(--bt-border)` | `color: var(--bt-danger)`, `border-color: var(--bt-danger)`, `background: rgba(239, 68, 68, 0.1)` (dark: `rgba(248, 113, 113, 0.16)`) | — |
| **Info / Edit (`.bt-mini-btn`)** | `color: var(--bt-fg)`, `border: var(--bt-border)` | `color: var(--bt-primary)`, `border-color: var(--bt-primary)`, `background: var(--bt-hover-bg)` | `.bt-mini-btn-active`: `color: var(--bt-primary)`, `border-color: var(--bt-primary)`, `background: rgba(124, 58, 237, 0.1)` (dark: `rgba(139, 92, 246, 0.18)`) |
| **Settings Gear** | Smooth 8-tooth rounded cog centered at `(8, 8)` (`maxRadius = 6.42`, `stroke-width: 1.35`, zero clipping) with a **static** center `<circle cx="8" cy="8" r="2.2"/>` | Only the outer `.bt-gear-teeth` `<path>` rotates `45deg` (`260ms ease`, `transform-box: view-box; transform-origin: 8px 8px`) while the center ring stays completely static; icon tints `var(--bt-primary)` | — |
| **Drag Grip (`.bt-grip`)** | `color: var(--bt-muted)` | `color: var(--bt-fg)`, subtle `background: var(--bt-hover-bg)`, `border-radius: 4px`, `cursor: grab` | `:active`: `cursor: grabbing` |
| **Site Toggle (`globe` ↔ `check`)** | Muted outline + `globe` SVG | `background: var(--bt-hover-bg)`, `color: var(--bt-fg)` | Emerald green (`#059669` light / `#34d399` dark) + `check` SVG |
| **Folder Pill + Chevron** | Amber folder SVG + muted chevron centered at `(8, 8)` (`M4.2 6.1 8 9.9l3.8-3.8`) | Border intensifies to `var(--bt-amber)` | When folder drawer/dropdown is open, chevron rotates `180deg` (`transform-origin: center`) and tints `var(--bt-amber)` |
| **Folder Badge (`.bt-badge-folder`)** | Amber folder SVG + `var(--bt-border)` | `border-color: var(--bt-primary)`, `background: var(--bt-hover-bg)` | — |
| **Help (`?` `.bt-help-btn`)** | Muted `help` SVG | `border-color: var(--bt-primary)`, `color: var(--bt-primary)` | `.bt-help-btn-active`: soft purple tint bg + purple border/icon |
| **Close (`×` `.bt-close-btn`)** | Muted `close` SVG | `color: var(--bt-fg)`, `background: var(--bt-hover-bg)` | Folder item unplace `×`: red danger tint hover (`var(--bt-danger)`) |
| **Command (`⌘`)** | Muted `command` SVG | `border-color: var(--bt-primary)`, `color: var(--bt-primary)` | Dock trigger keeps amber warning dot when removed placed scripts exist |
| **Back (`arrow-left`)** | Muted arrow | Translates `-2px` on X + tints `var(--bt-primary)` | — |
| **External Link (`external-link`)** | `var(--bt-link)` | Underlines link + nudges icon `translate(1.5px, -1.5px)` | — |
| **`+ Folder` dashed pill** | Dashed border, muted `plus` SVG | `border-color: var(--bt-primary)`, `color: var(--bt-primary)`, soft purple tint bg | — |
| **Warning (`warning`)** | Amber `var(--bt-amber)` (non-interactive status icon) | — | — |

---

## 5. Accessibility, CSP & Testing Contract

1. **CSP & Trusted Types:** Every `<svg>`, `<path>`, and `<circle>` MUST be created with `createSvgElement(doc, tag)`. Zero `innerHTML` / `outerHTML` / data-URI SVGs.
2. **Accessibility:** Every icon-only button MUST set `aria-label` and `title` (plus `aria-pressed` / `aria-expanded` where stateful); every SVG MUST have `aria-hidden="true"`.
3. **Test Selectors:**
   - Replace any remaining `textContent`-based icon queries (`'★'`, `'☆'`, `'📁'`, `'⚙'`, `'⌘'`, `'×'`, `'?'`, `'⚠'`, `'←'`) in `tests/test_bookmarklet_toolbar_ui.js` and `tests/test_bookmarklet_toolbar_chrome_e2e.mjs` with semantic `data-action`, `data-icon`, or `id` selectors, while verifying the expected `.bt-icon-<kind>` SVG is rendered.
   - Verify TrustedHTML / strict CSP YouTube E2E and desktop + mobile Chrome E2E stay 100% green.

---

## 6. Toolbar & Folder Inline Rename UX (Desktop & Mobile)

To make relabeling equally accessible on desktop and mobile touchscreens without crowding pills:

1. **Folder Drawer Header:** Replace double-click on the folder title with a dedicated square `edit` pencil button (`[data-action="rename-folder"]`) right beside `[data-action="delete-folder"]` on both Desktop and Mobile.
2. **Toolbar Strip Script Pills:** Remove the redundant `★` unpin star from Toolbar pills (unpinning remains available via the Library card star or dragging back to Library) and add an inline `edit` pencil button (`[data-action="rename-toolbar-item"]`) to relabel the button (keeping `dblclick` as a desktop shortcut).
3. **Folder Drawer Script Chips:** Remove the `☆` star from Folder chips and add an inline `edit` pencil button (`[data-action="rename-folder-item"]`) beside `[data-action="remove-from-folder"]` (`×`), keeping each chip to 2 compact icons (`[Label] [edit] [×]`).
4. **Helper Copy:**
   - Folder drawer help text: `"Double-click chip to rename"`.
   - Manager header subtitle: plain concise text without legacy Unicode emojis (`"Drag scripts by their handle into Toolbar or Folders, or star a card to pin."`).
