# Local Firefox + AI Agent (MCP / WebDriver BiDi) for Network, Console, and Existing Profile Access

## 1. Executive Summary

To connect an AI agent to a **local Firefox instance using your existing profile** with access to **console** and **network** logs:

- **Official MCP Server:** Mozilla maintains [`@mozilla/firefox-devtools-mcp`](https://github.com/mozilla/firefox-mcp) (published on npm as `@mozilla/firefox-devtools-mcp` / `firefox-devtools-mcp`), which uses **WebDriver BiDi** (with Marionette/WebDriver Classic fallback) and supports attaching to an existing Firefox instance via `--connect-existing` and `--marionette-port` ([npm](https://www.npmjs.com/package/firefox-devtools-mcp), [GitHub](https://github.com/mozilla/firefox-mcp)).
- **WebDriver BiDi Coverage:** `session.subscribe` with `log.entryAdded` and `network.*` (`network.beforeRequestSent`, `network.responseCompleted`, `network.fetchError`, etc.) provides full real-time console and network telemetry for **web pages / browsing contexts** ([W3C WebDriver BiDi](https://w3c.github.io/webdriver-bidi/), [MDN](https://developer.mozilla.org/en-US/docs/Web/WebDriver)).
- **Extension Visibility Gap:** WebDriver BiDi targets **browsing contexts** (tabs/frames) and provides a `webExtension` module for installing/listing extensions ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/remote/webdriver-bidi/Extensions.html)), but **extension background scripts / service workers** run in separate extension contexts that are **not** automatically surfaced by standard page-level WebDriver BiDi subscriptions. Full visibility into extension background network requests and console logs requires **Firefox's Remote Debugging Protocol (RDP)** (the protocol behind the **Browser Toolbox** / `--start-debugger-server`) ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools-user/browser_toolbox/index.html)).

---

## 2. Launching & Attaching to an Existing Firefox Profile / Instance

Firefox does not enable remote debugging by default; connections are restricted to loopback (`127.0.0.1` / `localhost`) and only open when explicitly launched with debugging flags ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/remote/index.html)).

### A. WebDriver BiDi + Marionette (for `geckodriver` / `@mozilla/firefox-devtools-mcp`)

1. Close any running instance of the target profile, then launch Firefox with **both** Marionette and Remote Agent (WebDriver BiDi) enabled:

   ```bash
   # Windows
   "C:\Program Files\Mozilla Firefox\firefox.exe" -P "YourProfileName" --marionette --remote-debugging-port 9222

   # macOS / Linux
   firefox -P "YourProfileName" --marionette --remote-debugging-port 9222
   ```

   - `--remote-debugging-port 9222` (or `0` for an ephemeral port logged to `stderr`) starts the Remote Agent exposing WebDriver BiDi at `ws://127.0.0.1:9222/session` ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/remote/Usage.html)).
   - `--marionette` (default port `2828`) is required if attaching via `geckodriver --connect-existing --marionette-port 2828` ([Selenium / GeckoDriver](https://www.selenium.dev/documentation/webdriver/browsers/firefox/)).
   - `-P "YourProfileName"` (or `--profile /path/to/profile`) selects the existing user profile.

2. **Connecting `@mozilla/firefox-devtools-mcp` to the running instance:**

   ```json
   {
     "mcpServers": {
       "firefox-devtools": {
         "command": "npx",
         "args": [
           "-y",
           "@mozilla/firefox-devtools-mcp@latest",
           "--connect-existing",
           "--marionette-port", "2828"
         ]
       }
     }
   }
   ```

   *(Note: `@mozilla/firefox-devtools-mcp` also supports `--profile-path /path/to/profile` if you prefer the MCP server to launch Firefox directly, as well as tool presets such as `slim`, `basic`, `developer`, `mozilla`, and `all`.)* ([npm](https://www.npmjs.com/package/firefox-devtools-mcp), [GitHub](https://github.com/mozilla/firefox-mcp)).

### B. Firefox Remote Debugging Protocol (RDP) / Browser Toolbox

If you need **full browser-chrome and extension background-script** access:

```bash
firefox -P "YourProfileName" --start-debugger-server 6000
```

- `--start-debugger-server [port]` starts Firefox's internal DevTools RDP server (default port `6000`) ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools-user/about_colon_debugging/index.html)).
- To avoid interactive connection prompts when an external client attaches, set in `about:config` (or `user.js`):
  - `devtools.debugger.remote-enabled` = `true`
  - `devtools.chrome.enabled` = `true`
  - `devtools.debugger.prompt-connection` = `false` ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools-user/browser_toolbox/index.html)).

---

## 3. WebDriver BiDi Endpoints, Methods, and Events

WebDriver BiDi communicates over WebSocket (`ws://127.0.0.1:<port>/session`) using JSON-RPC-style messages ([W3C WebDriver BiDi](https://w3c.github.io/webdriver-bidi/)).

### Subscribing to Telemetry (`session.subscribe`)

Clients must explicitly opt in to event streams:

```json
{
  "id": 1,
  "method": "session.subscribe",
  "params": {
    "events": [
      "log.entryAdded",
      "network.beforeRequestSent",
      "network.responseStarted",
      "network.responseCompleted",
      "network.fetchError"
    ]
  }
}
```

- **`log.entryAdded`**: Streams `console.*` calls (`log`, `warn`, `error`, `info`, `debug`) and uncaught JavaScript exceptions with timestamps, levels, arguments, and stack traces ([W3C WebDriver BiDi](https://w3c.github.io/webdriver-bidi/#event-log-entryAdded)).
- **`network.beforeRequestSent`**: Fires before a request is dispatched (including service worker / cache), providing `request` ID, URL, method, headers, initiator, and timestamp ([W3C WebDriver BiDi](https://w3c.github.io/webdriver-bidi/#event-network-beforeRequestSent)).
- **`network.responseStarted` / `network.responseCompleted`**: Provides response status, headers, timing, and MIME type.
- **`network.fetchError`**: Reports failed network requests.
- **`webExtension` module (Firefox-specific extensions)**: Includes `webExtension.install`, `webExtension.uninstall`, and `webExtension.moz:listExtensions` to inspect active/temporary extensions ([Firefox Source Docs](https://firefox-source-docs.mozilla.org/remote/webdriver-bidi/Extensions.html)).

---

## 4. Limitations: Extension Network & Console Visibility

| Capability | WebDriver BiDi (`--remote-debugging-port`) | Firefox RDP / Browser Toolbox (`--start-debugger-server`) |
| --- | --- | --- |
| **Web page console logs** | Full (`log.entryAdded`) | Full |
| **Web page network logs** | Full (`network.*`) | Full |
| **Content script console/network** | Captured in the host page's browsing context | Full |
| **Extension background script / service worker console & network** | **Limited / Not surfaced** by standard browsing-context subscriptions; BiDi's `webExtension` module manages lifecycle rather than streaming background-page DevTools telemetry | **Full** — RDP targets the entire browser chrome, background scripts, and extension workers (the same mechanism used by `about:debugging` → Inspect and Browser Console with "Show Content Messages") ([Extension Workshop](https://extensionworkshop.com/documentation/develop/debugging/), [Firefox Source Docs](https://firefox-source-docs.mozilla.org/devtools-user/browser_toolbox/index.html)) |

---

## 5. Recommended MCP Server Architecture

1. **Primary / Standard Path (Pages + Content Scripts + Existing Profile):**
   Use Mozilla's official **`@mozilla/firefox-devtools-mcp`** with `--connect-existing --marionette-port 2828` against a Firefox instance launched with `-P "<profile>" --marionette --remote-debugging-port 9222`. This gives immediate, maintained MCP tools for navigation, DOM inspection, `log.entryAdded` console logs, and `network.*` traffic.
2. **Extended Path (Full Extension Background Script Network & Console Logs):**
   Pair or extend the MCP server with a lightweight **Firefox RDP client** (connecting to `--start-debugger-server 6000` with `devtools.debugger.prompt-connection = false`) that attaches to the root/addon/webExtension target actors to stream background-script `consoleAPICall` and `networkEvent` packets into the MCP server's log buffer.
3. **Profile Safety:**
   If you want your existing extensions/logins without risking personal data, clone your profile directory and pass `--profile-path /path/to/cloned-profile` to `@mozilla/firefox-devtools-mcp` ([GitHub](https://github.com/mozilla/firefox-mcp)).
