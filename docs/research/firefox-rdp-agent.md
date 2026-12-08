# Firefox Remote Debugging Protocol (RDP) for AI Agents

## 1. How Firefox RDP Works Over TCP

* **Launch Flag:** Firefox is started with `--start-debugger-server [port|path]`, which starts the DevTools server on TCP port `6000` by default (bound to `127.0.0.1`), or a specified port/Unix domain socket, or WebSocket (`ws:6000`) ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html)).
* **Wire Framing:** Over TCP, RDP uses **length-prefixed JSON packets** with the exact syntax `<length>:<json>` (e.g., `34:{"to":"root","type":"listTabs"}`), where `<length>` is the exact byte length of the JSON payload with no extra whitespace or framing characters ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html)).
* **Actor Model:** Communication is bidirectional between a client and server-side **Actors** (e.g., `root`, `WebExtensionDescriptorActor`, `WebConsoleActor`, `NetworkEventActor`). Clients send requests with `"to": "<actorID>"` and `"type": "<method>"`, and actors emit both responses and asynchronous event notifications.

---

## 2. Required `about:config` / `user.js` Preferences

To enable headless/automated RDP access to pages and extensions:

* `devtools.debugger.remote-enabled` = `true` (default `false`): Enables the remote debugging server.
* `devtools.chrome.enabled` = `true` (default `false`): Enables debugging of browser chrome, `about:*` pages, and **WebExtensions / add-ons** (required for extension background scripts).
* `devtools.debugger.prompt-connection` = `false` (default `true`): Disables the interactive *"Incoming Connection"* confirmation dialog so automated clients/MCP servers can attach without manual UI approval.
* `devtools.debugger.force-local` = `true` (default `true`): Keeps the server bound to `127.0.0.1` only.

*(Sources: [Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html), [VS Code Firefox Debugger](https://marketplace.visualstudio.com/items?itemName=firefox-devtools.vscode-firefox-debug))*

---

## 3. Key RDP Actors & Methods

### A. Listing & Attaching to Extensions / Targets

* **`listAddons` (Root Actor):** Sent to `"root"` to retrieve all installed/temporary WebExtensions, returning `WebExtensionDescriptorActor` descriptors (with extension IDs, internal UUIDs, etc.) — used by `web-ext` ([Mozilla `web-ext`](https://github.com/mozilla/web-ext)).
* **`webExtension` Target / `WebExtensionDescriptorActor`:** Represents an extension in the parent process and acts as the gateway to spawn/attach to its debuggable contexts (background pages/scripts, service workers, popups, devtools pages) ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html)).
* **`listTabs` (Root Actor):** Lists open browser tab targets for page-level attachment.

### B. Streaming Console Logs (`WebConsoleActor`)

* **`startListeners`:** Sent to the target's `WebConsoleActor` with an array of listener types (e.g., `["ConsoleAPI", "PageError", "NetworkActivity"]`) to subscribe to live event streams ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html)).
* **`consoleAPICall`:** Server-pushed notification emitted whenever `console.log()`, `console.warn()`, `console.error()`, etc. is called, containing log level, arguments (or object actor grips), file name, and line number.
* **`pageError`:** Server-pushed notification for uncaught exceptions and runtime errors.

### C. Streaming Network Requests & Responses (`NetworkEventActor`)

* **`networkEvent`:** Server-pushed notification when a request starts, instantiating a dedicated `NetworkEventActor` with initial metadata (actor ID, URL, method, timestamp, XHR/fetch flag) ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools/backend/protocol.html)).
* **`networkEventUpdate`:** Incremental server-pushed updates for that `NetworkEventActor` as the request progresses (`updateType`: `requestHeaders`, `responseHeaders`, `requestCookies`, `responseCookies`, `securityInfo`, `eventTimings`).
* **`getRequestHeaders` / `getResponseContent`:** Client-to-server requests sent to a specific `NetworkEventActor` to fetch full headers or response bodies on demand. Large payloads are returned as `LongStringActor` grips to avoid flooding the socket.

---

## 4. Existing Libraries & MCP Servers

* **`mozilla/firefox-mcp` (`@mozilla/firefox-mcp` / `@mozilla/firefox-devtools-mcp`):** Official Mozilla MCP server for AI agents supporting console, network, debugger, and profiler inspection via WebDriver BiDi and RDP (`RDP_HOST` / `RDP_PORT`) ([GitHub](https://github.com/mozilla/firefox-mcp)).
* **`jpramosi/geckordp` (Python / PyPI):** Low-level Python client implementing Firefox RDP over TCP ([GitHub](https://github.com/jpramosi/geckordp), [PyPI](https://pypi.org/project/geckordp/)).
* **`ractive/ff-rdp` (Rust / Crates.io):** Lightweight CLI utility for direct TCP communication with Firefox RDP ([GitHub](https://github.com/ractive/ff-rdp)).

---

## 5. Security & Limitation Considerations

* **Full Browser Control / RCE:** An authenticated/unprompted RDP client with `devtools.chrome.enabled = true` has full access to browser chrome, extension contexts, cookies, local storage, and arbitrary JS execution.
* **Localhost Binding:** Always keep `devtools.debugger.force-local = true` (`127.0.0.1`). Never expose port `6000` on `0.0.0.0` or untrusted networks; use SSH port forwarding if remote access is needed.
* **Profile Persistence:** Anyone with local write access to `user.js` / `prefs.js` can enable these prefs silently, so dedicated testing/automation profiles are recommended over daily-driver profiles.
