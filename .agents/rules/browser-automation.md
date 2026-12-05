---
trigger: model_decision
description: Browser and Chrome DevTools automation rules, including OAuth/SSO redirects, third-party script black-box boundaries, and Violentmonkey MCP script isolation.
---

# Browser Automation & Debugging Rules

## OAuth & Auto-Login Redirects

When navigating to an authenticated page triggers an OAuth or SSO redirect (for example `*/oauth2/authorize*`, `/login`, or an identity provider URL):
- Do **not** immediately stop and ask the user to log in manually.
- Wait and poll briefly (using `wait_for` for expected destination content or checking `list_pages` URLs over ~5–10 seconds) for an active browser session to auto-login and redirect back to the target page.
- Only ask the user for manual login if the page remains on a login/consent form after the redirect settles.

## Third-Party Scripts & Script Isolation

- **Third-Party Black-Box Boundary**: Treat third-party userscripts (scripts not authored in this repository) strictly as black boxes. **NEVER** load their source code into context—do not call `scripts_get` on them, do not serialize functions or closures via `evaluate_script` (`.toString()`), and do not dump external script/bundle bodies. Observe only external effects: DOM structure and attributes, computed styles, console logs, network requests, and public state or events.
- **Script Isolation via Violentmonkey MCP**: When testing how a page or script behaves with another script disabled or enabled (first-party or third-party), connect to Violentmonkey MCP and toggle `scripts_set_enabled({ id, enabled })` (scoped via `scripts_list({ query })`), reload the page cleanly, and restore the original `enabled` state when done. **NEVER** bypass or neutralize scripts with ad-hoc runtime JS patches (such as stubbing globals, monkey-patching hooks, or mutating internal state via `evaluate_script`).
