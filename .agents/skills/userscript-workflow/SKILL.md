---
name: userscript-workflow
description: >-
  Manages userscript scaffolding, `GM.registerMenuCommand` patterns, `@grant`
  architecture, and Greasy Fork publishing info. Use when initializing a new
  userscript, registering GM menu commands, debugging `@grant` permissions or
  GM3->GM4 migration, or generating publishing announcements.
---

# Userscript Workflow & Lifecycle

Manager-agnostic procedures for scaffolding, menu commands, and publishing userscripts.

- **Testing in Violentmonkey**: Use the `violentmonkey` skill for `dev_server.js` live-sync, *"Track external edits"*, and Violentmonkey MCP diagnostics.
- **Git, Commits & Release**: Use the `git-workflow` skill for branching, conventional commits, SemVer bumps, and `tools/workflow.py release`.

## Scaffolding

Initialize a new userscript via the workflow CLI:

```bash
python tools/workflow.py init "<Script Name>" [--description "..."] [--branch]
```

This command creates:

- `src/<Script Name>.user.js`: Complete repository metadata headers (`@namespace`, `@version 1.0.0`, `@tag ai-created`, `@author`, `@license`, `@homepageURL`, `@supportURL`, `@updateURL`, `@downloadURL`), async IIFE closure, and structured `log` helper.
- `docs/descriptions/<Script Name>.md`: Companion Markdown description starting with a one-paragraph overview followed by `## Features` and `## Usage` sections (no top-level `# Title` heading is needed once edited, as `docs/USERSCRIPTS.md` and `publish-info` generate headings from `@name`).
- Canonical commit/branch slug registration in `commit-scopes.md` (deriving `mb-*` for `MusicBrainz *` and `lb-*` for `ListenBrainz *`), plus an optional `<slug>/feat/initial-setup` topic branch off `dev` when `--branch` is passed.

**Done when:** `python tools/workflow.py init` exits `0`, `src/<Script Name>.user.js` and `docs/descriptions/<Script Name>.md` exist, and the slug is registered in `commit-scopes.md`.

## Menu Commands (`GM.registerMenuCommand`)

Use ballot box iconography for toggle states and dynamic re-registration:

- **Active / Enabled**: `☑ <Command Label>` (U+2611)
- **Inactive / Disabled**: `☐ <Command Label>` (U+2610)
- **Value Displays**: `<Setting Name>: <Value>` (e.g. `Theme: Dark`)

### Dynamic Re-Registration Pattern

Script managers do not update menu labels in-place automatically. Declare the required `@grant` directives in the metadata header:

```javascript
// @grant        GM.registerMenuCommand
// @grant        GM.unregisterMenuCommand
// @grant        GM.getValue
// @grant        GM.setValue
```

Then re-register all commands on toggle so labels update without requiring a page reload:

```javascript
let registeredMenuCommandIDs = [];

async function setupMenuCommands() {
    // 1. Unregister all existing commands
    for (const commandId of registeredMenuCommandIDs) {
        try {
            await GM.unregisterMenuCommand(commandId);
        } catch (e) { /* ignore */ }
    }
    registeredMenuCommandIDs = [];

    // 2. Read state
    const isEnabled = await GM.getValue('feature_enabled', true);

    // 3. Register updated command preserving order
    const label = `${isEnabled ? '☑' : '☐'} Enable Feature`;
    const id = await GM.registerMenuCommand(label, async () => {
        await GM.setValue('feature_enabled', !isEnabled);
        await setupMenuCommands();
    });
    registeredMenuCommandIDs.push(id);
}
```

**Done when:** All four `GM.*` grants are declared in the metadata block, menu commands toggle between `☑` and `☐` without a page reload, and state persists across reloads.

## @grant & Storage Architecture

Read [`references/userscript_grant_architecture.md`](references/userscript_grant_architecture.md) when debugging `@grant` permissions, GM3->GM4 migration, GM storage isolation, or cross-tab sync; skip for simple DOM/UI scripts.

- **NEVER** assume Tampermonkey's `GM_*` / `GM.*` auto-aliasing works in Violentmonkey — VM strictly enforces the exact `@grant` syntax declared in the root script header (even for `@require`d libraries).
- **NEVER** blindly search-and-replace `GM_` with `GM.` without auditing callers for `await` — GM4 storage (`GM.getValue`, `GM.setValue`) returns a `Promise`, which is always truthy in conditionals if unawaited.

## Publishing Assistant (Post-Release Only)

If the script has been tested, signed off by the user, released to `main`, and the user is ready for public announcement on Greasy Fork or the MetaBrainz Discourse forum, run:

```bash
python tools/workflow.py publish-info "<Script Name>" [--greasyfork-id <id>]
```

Skip `publish-info` during initial planning, scaffolding, and active development.

**Done when:** `publish-info` outputs the Greasy Fork sync URLs (`dist` code sync URL + `main` Markdown description sync URL) and the formatted Discourse announcement draft.

## NEVER Rules

- **NEVER read `tools/*.py` or `templates/*` source files into context to learn how CLI commands, slug generation, or description formatting work** — execute the documented `python tools/workflow.py <subcommand>` commands (or pass `--help` if a flag is unclear). If a tool command fails or behaves unexpectedly, **stop and report the issue to the user** before inspecting or modifying tool internals.
- **NEVER run or plan around `publish-info` before user sign-off and release to `main`** — `publish-info` is strictly the final post-release step for public Greasy Fork and Discourse announcements.

## Common Rationalizations

| Rationalization | Reality / Required Action |
| :--- | :--- |
| "I'll read `tools/workflow.py`, `tools/build_list.py`, or `templates/*` to see how slugs, headers, or descriptions work before planning." | The Scaffolding section above defines the exact output contract. Run `python tools/workflow.py init` when ready to scaffold; if a tool command fails, stop and report to the user. |
| "I should check `publish-info` formatting while scaffolding or planning a new script." | `publish-info` comes last, only after the user signs off on the script and releases it to `main`. |
| "Tampermonkey aliases `GM_*` and `GM.*`, so I don't need to check `@grant` syntax." | Violentmonkey strictly enforces exact `@grant` names across the root header and `@require`d libraries, and `GM.getValue` returns a `Promise` that must be `await`ed. |
