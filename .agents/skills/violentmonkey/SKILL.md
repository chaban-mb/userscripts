---
name: violentmonkey
description: >-
  Violentmonkey live-sync development (`tools/dev_server.js`), "Track external
  edits", and intent-scoped Violentmonkey MCP diagnostics (`vm_status`,
  `scripts_list`, `scripts_get`, `scripts_set_enabled`, `scripts_test_match`,
  `tab_scripts`, `script_logs`). Use when testing userscripts in Violentmonkey,
  isolating scripts by toggling enabled state, verifying `@match`/`@exclude`
  rules, inspecting `-dev` versions, or reading Violentmonkey script logs.
---

# Violentmonkey Live-Sync & Diagnostics

Sync local script edits to Violentmonkey through `tools/dev_server.js` with **"Track external edits"** so changes work across Violentmonkey Sync (via on-the-fly `../lib/*.js` inlining and live `lib/` ETag tracking) and keep extension storage consistent with git. Use the `chrome-devtools` skill for general browser tab, DOM, and console inspection.

## Live Sync & Testing (`dev_server.js`)

Read [`references/violentmonkey_architecture.md`](references/violentmonkey_architecture.md) when investigating Violentmonkey internals, LevelDB namespaces, or ETag/messaging issues; skip for standard live-sync workflows.

1. **Start the local dev server** (if not already running):

   ```bash
   node tools/dev_server.js
   ```

2. **Check which modified scripts need tracking**:
   - Query `http://localhost:8080/api/scripts` (or open `http://localhost:8080/?changed=1`) and inspect installed scripts via `scripts_list({ query })` (requires MCP Authorization below) to see which changed scripts already have an active `-dev.<hash>` (on `dev`) or `-dev.<branch>.<hash>` (on topic branches) `@version`.
   - Skip calling `list_pages` upfront: `new_page` and `navigate_page` already report `## Pages` and `## Extension Pages` (`--categoryExtensions`).
3. **Track untracked scripts**:
   - **If `chrome-devtools` has `--categoryExtensions` enabled** (`## Extension Service Workers` or `## Extension Pages` is visible in `new_page`/`navigate_page`/`list_pages`, or `list_extensions` is available):
     - Open `http://localhost:8080/?changed=1` (reusing the auth tab or via `new_page`), then run `evaluate_script` to click the **"Track in Violentmonkey"** link matching the target script (direct `.user.js` navigation can render raw source instead of triggering Violentmonkey's installer).
     - Once the tab navigates to Violentmonkey `confirm/index.html`, run `evaluate_script` to click the button whose text includes `Track external edits` (single click confirms install and keeps tracking open).
   - **Fallback (without `--categoryExtensions`):** Open `http://localhost:8080/?changed=1` in the browser, present only the untracked scripts, and ask the user to click **"Track in Violentmonkey"** once and enable **"Track external edits"** + **"Reload tab"**.
   - Keep the tracking tab open while editing. Note: `localhost` tracking overwrites `custom.lastInstallURL`, so `@updateURL`/`@downloadURL` must stay intact in `dev_server.js` to preserve upstream GitHub updates.
   - **Done when:** Every modified script shows an active `-dev.<hash>` or `-dev.<branch>.<hash>` `@version` in Violentmonkey.
4. **Verify live behavior**:
   - Open or reload target tabs (using `chrome-devtools` or browser automation) and check console output, DOM state, and script logs.
5. **Mandatory teardown when work finishes**:

   ```bash
   node tools/dev_server.js --stop
   ```

   Also stop any background dev-server task in your runtime. (Use `--kill` only when starting to replace a stale port occupant.)
   - **Done when:** `node tools/dev_server.js --stop` succeeds and the background dev-server task is stopped.

## MCP Authorization Protocol

Requires one approval per browser session:

1. **Check Status**: Call `vm_status`. If `connected: true`, proceed.
2. **Open Authorization Tab**: If `connected: false`, call `new_page("about:blank")` to get a `pageId`, then `navigate_page(pageId, type: "url", url: connectUrl)` (`net::ERR_ABORTED` is expected—using `navigate_page` keeps the tab open so Violentmonkey redirects to `#settings/mcp` instead of `new_page` closing it).
3. **Approve**: Re-check `vm_status` first (the user or an existing session may already have approved, leaving `connected: true` with no prompt button). If still `false` and `#settings/mcp` appears under `## Extension Pages`, click **`Approve`** / **`Authorize`** via `evaluate_script` (`Array.from(document.querySelectorAll('button')).find(b => /^(Approve|Authorize)$/.test(b.textContent.trim()))?.click()`); otherwise ask the user to approve in the opened Violentmonkey settings tab.
4. **Verify & Reuse**: Confirm `vm_status` returns `connected: true` (in parallel with navigating `pageId` to `http://localhost:8080/?changed=1` if `/api/scripts` shows changed scripts to track, or closing `pageId` otherwise).

**Done when:** `vm_status` returns `connected: true`.

## MCP Write Guard

- **Never use `violentmonkey` MCP for full code writes or removals** (`scripts_write` and `scripts_delete` must not replace git/local editing). Sync code changes through `tools/dev_server.js` + **"Track external edits"**; use `violentmonkey` MCP only for intent-scoped diagnostics and lightweight state toggles (`scripts_set_enabled`).

## Diagnostic & Isolation Workflows

Scope every Violentmonkey MCP call to the minimum data needed for the current intent—avoid unfiltered listings, full-source fetches, or unbounded log reads when targeted filters answer the question.

### Installed & Tracked Scripts (`scripts_list`, `scripts_get`)

- Call `scripts_list({ query })` with a `query` substring filter to check `id`, `name`, `version`, `enabled`, `namespace`, and `matches` (for both repo and third-party scripts) without pulling source code.
- Call `scripts_get({ id })` **only for first-party scripts in this repository** when the intent requires verifying installed code (e.g., `dev_server.js` `lib/` inlining or override mismatches)—never for metadata checks that `scripts_list` already answers, and never on third-party scripts.
- Read [`references/data-sync.md`](references/data-sync.md) when diagnosing multi-device sync, `GM_setValue` scope, or override sync conflicts; skip for local `@match` or tab-injection checks.

### Isolated Testing (`scripts_set_enabled`, `tab_reload`)

When isolating whether an issue comes from a first-party or third-party script:

1. Find the script's `id` and record its current `enabled` flag via `scripts_list({ query })`.
2. Toggle only that script via `scripts_set_enabled({ id, enabled: false })` (or `true`).
3. Reload the target tab (`tab_reload({ tabId })` for a granted tab in `tabs_list`, or via `chrome-devtools`) to establish a clean baseline and reproduce.
4. Restore the script's original `enabled` state via `scripts_set_enabled` when testing finishes.

**Done when:** Behavior is verified on a clean reload in the target `enabled` state and the script's original `enabled` state is restored.

### Match Verification (`scripts_test_match`)

- Call `scripts_test_match({ code, url })` against target and excluded URLs, passing **only** the `==UserScript== ... ==/UserScript==` metadata block in `code` (no full script body needed), asserting `matched: true` on targets and `matched: false` on exclusions.
- **`@exclude` Glob Nuance**: While `@match` covers the apex domain with `*.`, `@exclude` uses glob matching where `*.` requires a subdomain. Use `*://*domain.tld/*` to match both apex and subdomains.

### Tab Injection & Logs (`tabs_list`, `tab_scripts`, `script_logs`)

- Use `tabs_list` and `tab_scripts({ tabId })` to confirm which scripts injected into a granted tab.
- Call `script_logs({ tabId, scriptId, sinceLoadId, afterSeq, limit })` scoped by `scriptId` and `sinceLoadId` (from `tab_reload`) or `afterSeq` alongside browser console logs: `script_logs` captures `GM_log` output even in sandboxed `@grant` contexts (requires `@grant GM_log` in the script).

**Done when:** The target script's enabled state, `-dev` version, `@match` result, or tab injection/logs are verified against observed tool output.

## NEVER Rules

- **NEVER load third-party userscript source code into context** — treat third-party scripts as strict black boxes; do not call `scripts_get` on them, serialize their functions/closures via `evaluate_script` (`.toString()`), or dump bundle source. Observe only external DOM, style, console, network, and public state effects.
- **NEVER bypass scripts with ad-hoc runtime JS overrides** (e.g., stubbing globals, monkey-patching prototypes, or stripping listeners via `evaluate_script`) — authorize Violentmonkey MCP and toggle `scripts_set_enabled({ id, enabled })` cleanly with a tab reload.
- **NEVER call `scripts_list` without `query` or `scripts_get` when `scripts_list` metadata suffices** when targeting known scripts.

## Common Rationalizations

| Rationalization | Reality |
| :--- | :--- |
| "I'll inspect the third-party script with `scripts_get` or `fn.toString()` to see how it works." | Third-party scripts are black boxes; never load their source into context. Observe DOM, console, network, and public state only. |
| "I'll stub a global in `evaluate_script` to bypass a script instead of connecting VM MCP." | Ad-hoc JS bypasses leave dirty state and cause false errors; authorize VM MCP and toggle `scripts_set_enabled({ id, enabled })` + reload cleanly. |
| "Editing directly in Violentmonkey's UI instead of `localhost:8080` is faster." | Bypassing `dev_server.js` breaks *"Track external edits"*, skips `@require` resolution, and desyncs extension storage from git. |
| "I'll leave `dev_server.js` running in case they test more." | Orphaned dev servers hold port 8080 and serve stale branches; always run `node tools/dev_server.js --stop` when work finishes. |
