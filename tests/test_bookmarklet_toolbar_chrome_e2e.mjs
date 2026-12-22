import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function buildInlinedUserscript() {
    const pyCode = [
        'import sys',
        'sys.stdout.reconfigure(encoding="utf-8")',
        'sys.path.insert(0, "tools")',
        'import build_dist',
        'sys.stdout.write(build_dist.inline_userscript("src/Site Bookmarklet Toolbar.user.js"))',
    ].join('; ');
    return execFileSync('python', ['-c', pyCode], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
    });
}

function createTestServer() {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');

        if (url.pathname === '/unmatched') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Example Unmatched Site</title></head>
<body>
    <main id="content"><h1>Welcome to Example.com</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/mobile') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mobile Release - MusicBrainz</title>
<style>
    body { margin: 0; font-family: sans-serif; padding: 12px; box-sizing: border-box; }
</style>
</head>
<body>
    <header><strong>MusicBrainz Mobile</strong></header>
    <main id="page"><h1>Release Editor</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/mb-release') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Release Title - MusicBrainz</title>
<style>
    body { margin: 0; font-family: sans-serif; }
    div.header {
        display: flex;
        align-items: stretch;
        justify-content: space-between;
        padding: 8px 16px;
        background: #f5f5f5;
        border-bottom: 1px solid #ccc;
    }
    div.header .logo {
        font-weight: bold;
        padding-right: 16px;
        display: flex;
        align-items: center;
    }
    div.header .right {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    div.header .right .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    div.header .right .top .links-container {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
    }
    div.header .right .top .search-container {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
    }
    div.header .right .bottom {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-top: 4px;
        border-top: 1px solid #e0e0e0;
    }
</style>
<script>
    window.MB = {
        _releaseEditor: {
            _tab: '#information',
            _tabCalls: [],
            activeTabID() {
                return this._tab;
            },
            nextTab() {
                this._tab = '#tracklist';
                this._tabCalls.push('nextTab');
                return this._tab;
            },
        },
    };
</script>
</head>
<body>
    <div class="header">
        <div class="logo">MusicBrainz</div>
        <div class="right">
            <div class="top">
                <div class="links-container">
                    <a href="/user/chaban">chaban</a>
                    <a href="/logout">Log Out</a>
                </div>
                <div class="search-container">
                    <input type="text" id="header-search" placeholder="Search MusicBrainz">
                    <button type="button">Search</button>
                </div>
            </div>
            <div class="bottom">
                <a href="/search">Search</a>
                <a href="/edit/open">Editing</a>
                <a href="/doc/MusicBrainz_Documentation">Documentation</a>
            </div>
        </div>
    </div>
    <div id="page">
        <h1>Release Editor</h1>
        <a class="positive" href="/edit/1/approve">Approve 1</a>
    </div>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-strict') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "script-src 'none'",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Strict CSP Page</title></head>
<body>
    <div class="header">
        <div class="right">
            <div class="top">
                <div class="links-container">User</div>
                <div class="search-container"><input type="text"></div>
            </div>
            <div class="bottom">Nav</div>
        </div>
    </div>
    <h1>Strict CSP Test Frame</h1>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/trusted-types') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "require-trusted-types-for 'script'",
            });
            res.end(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Trusted Types Page</title>
<script>
    window.MB = {
        _releaseEditor: {
            _tab: '#information',
            _tabCalls: [],
            activeTabID() {
                return this._tab;
            },
            nextTab() {
                this._tab = '#tracklist';
                this._tabCalls.push('nextTab');
                return this._tab;
            },
        },
    };
</script>
</head>
<body>
    <div class="header">
        <div class="right">
            <div class="top">
                <div class="links-container">User</div>
                <div class="search-container"><input type="text"></div>
            </div>
            <div class="bottom">Nav</div>
        </div>
    </div>
    <h1>Trusted Types Test Frame</h1>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-style-strict') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "style-src 'self'",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Strict Style CSP Page</title></head>
<body>
    <main id="page"><h1>Strict Style CSP Frame</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-script-blob') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "script-src 'self' 'unsafe-eval' blob:",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Blob Script CSP Page</title></head>
<body>
    <main id="page"><h1>Blob Script CSP Frame</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-script-strict') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "script-src 'self'",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Strict Script CSP Page</title></head>
<body>
    <main id="page"><h1>Strict Script CSP Frame</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-github') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy':
                    "default-src 'none'; base-uri 'self'; script-src github.githubassets.com 'sha256-6nkh0w49y4npXaU0CPIq0z+XDtPnpaDFECgj6Y9vmx4='; style-src 'unsafe-inline' github.githubassets.com",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>GitHub Hash CSP Page</title></head>
<body>
    <main id="page"><h1>GitHub Strict Hash CSP Frame</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/csp-github-eval') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy':
                    "default-src 'none'; base-uri 'self'; script-src 'unsafe-eval' github.githubassets.com 'sha256-6nkh0w49y4npXaU0CPIq0z+XDtPnpaDFECgj6Y9vmx4='; style-src 'unsafe-inline' github.githubassets.com",
            });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>GitHub Userscript-World CSP Page</title></head>
<body>
    <main id="page"><h1>GitHub Userscript-World CSP Frame</h1></main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/iframe-host') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Iframe Host Page</title></head>
<body>
    <main id="page">
        <h1>Top Frame</h1>
        <iframe id="same-origin-frame" src="/mb-release" style="width: 600px; height: 300px;"></iframe>
    </main>
</body>
</html>`);
            return;
        }

        if (url.pathname === '/mobile-no-viewport') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Mobile Release Without Viewport Meta - MusicBrainz</title>
</head>
<body>
    <header><strong>MusicBrainz Non-Viewport Page</strong></header>
    <main id="page">
        <h1>Release Editor</h1>
        <p style="width: 980px;">Wide legacy layout content</p>
    </main>
</body>
</html>`);
            return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
    });

    return new Promise((resolve, reject) => {
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, port: addr.port });
        });
    });
}

async function launchHeadlessChrome() {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-chrome-e2e-'));
    const args = [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--host-resolver-rules=MAP musicbrainz.org 127.0.0.1,MAP *.musicbrainz.org 127.0.0.1,MAP example.com 127.0.0.1',
        'about:blank',
    ];

    const proc = spawn(CHROME_PATH, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    const browserWsUrl = await new Promise((resolve, reject) => {
        let stderrText = '';
        const timer = setTimeout(() => {
            reject(new Error(`Timed out waiting for Chrome DevTools listening URL. stderr: ${stderrText}`));
        }, 15000);

        proc.stderr.on('data', (chunk) => {
            stderrText += chunk.toString('utf8');
            const match = stderrText.match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (match) {
                clearTimeout(timer);
                resolve(match[1]);
            }
        });

        proc.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });

        proc.on('exit', (code) => {
            clearTimeout(timer);
            reject(new Error(`Chrome exited prematurely with code ${code}. stderr: ${stderrText}`));
        });
    });

    const parsedWs = new URL(browserWsUrl);
    const debugPort = parsedWs.port;

    let pageWsUrl = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const targets = await res.json();
        const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (pageTarget) {
            pageWsUrl = pageTarget.webSocketDebuggerUrl;
            break;
        }
        await new Promise((r) => setTimeout(r, 100));
    }

    if (!pageWsUrl) {
        proc.kill();
        throw new Error('Could not find debuggable page target in headless Chrome');
    }

    const ws = new WebSocket(pageWsUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve, { once: true });
        ws.addEventListener('error', reject, { once: true });
    });

    let nextId = 1;
    const pending = new Map();
    const eventListeners = new Map();

    ws.addEventListener('message', (event) => {
        const raw = typeof event.data === 'string' ? event.data : event.data.toString('utf8');
        const msg = JSON.parse(raw);
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) {
                reject(new Error(`CDP error (${msg.error.code}): ${msg.error.message}`));
            } else {
                resolve(msg.result);
            }
        } else if (msg.method) {
            const handlers = eventListeners.get(msg.method);
            if (handlers) {
                for (const fn of [...handlers]) {
                    fn(msg.params || {});
                }
            }
        }
    });

    function send(method, params = {}) {
        const id = nextId++;
        return new Promise((resolve, reject) => {
            pending.set(id, { resolve, reject });
            ws.send(JSON.stringify({ id, method, params }));
        });
    }

    function onEvent(method, handler) {
        if (!eventListeners.has(method)) {
            eventListeners.set(method, new Set());
        }
        eventListeners.get(method).add(handler);
        return () => eventListeners.get(method)?.delete(handler);
    }

    await send('Page.enable');
    await send('Runtime.enable');

    async function close({ removeUserDataDir = true, graceful = false } = {}) {
        if (graceful) {
            try {
                await send('Browser.close');
            } catch {}
        }
        try {
            ws.close();
        } catch {}
        if (!graceful) {
            try {
                proc.kill();
            } catch {}
        }
        await new Promise((resolve) => {
            if (proc.exitCode !== null || proc.killed) {
                resolve();
                return;
            }
            proc.once('exit', resolve);
            setTimeout(() => {
                try {
                    proc.kill();
                } catch {}
                resolve();
            }, 3000);
        });
        if (removeUserDataDir) {
            try {
                fs.rmSync(userDataDir, { recursive: true, force: true });
            } catch {}
        }
    }

    return { send, onEvent, close, userDataDir };
}

async function createSessionHelpers(cdp, inlinedUserscript) {
    // Cross-origin GM storage backed by Node + CDP binding + page localStorage fallback
    let gmBackingStore = {};
    await cdp.send('Runtime.addBinding', { name: '__btSyncGmStore' });
    cdp.onEvent('Runtime.bindingCalled', (params) => {
        if (params.name === '__btSyncGmStore' && typeof params.payload === 'string') {
            try {
                gmBackingStore = JSON.parse(params.payload);
            } catch {}
        }
    });

    async function evaluate(expression) {
        const res = await cdp.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });
        if (res.exceptionDetails) {
            const desc =
                res.exceptionDetails.exception?.description ||
                res.exceptionDetails.text ||
                'Runtime.evaluate exception';
            throw new Error(`Browser evaluation failed: ${desc}`);
        }
        return res.result?.value;
    }

    function buildGmBootstrapScript() {
        const serializedStore = JSON.stringify(gmBackingStore);
        return `
(() => {
    const STORAGE_LS_KEY = '__UserJS_BM_GM_Store__';
    const initialFromNode = ${serializedStore};
    let merged = { ...initialFromNode };
    try {
        const rawLs = window.localStorage.getItem(STORAGE_LS_KEY);
        if (rawLs) {
            const parsedLs = JSON.parse(rawLs);
            if (parsedLs && typeof parsedLs === 'object') {
                merged = { ...parsedLs, ...initialFromNode };
            }
        }
    } catch {}

    window.__gmStore = merged;
    window.__gmMenuCommands = [];

    function persistStore() {
        const json = JSON.stringify(window.__gmStore);
        try {
            window.localStorage.setItem(STORAGE_LS_KEY, json);
        } catch {}
        if (typeof window.__btSyncGmStore === 'function') {
            try {
                window.__btSyncGmStore(json);
            } catch {}
        }
    }
    persistStore();

    window.GM = {
        info: {
            script: {
                name: 'Site Bookmarklet Toolbar',
                version: '1.0.0',
            },
        },
        async getValue(key, fallback) {
            if (Object.prototype.hasOwnProperty.call(window.__gmStore, key)) {
                return structuredClone(window.__gmStore[key]);
            }
            return fallback;
        },
        async setValue(key, value) {
            window.__gmStore[key] = structuredClone(value);
            persistStore();
        },
        async deleteValue(key) {
            delete window.__gmStore[key];
            persistStore();
        },
        registerMenuCommand(caption, onClick) {
            window.__gmMenuCommands.push({ caption, onClick });
            return caption;
        },
    };

    window.__invokeGmMenu = (caption) => {
        const cmd = window.__gmMenuCommands.find((c) => c.caption === caption);
        if (!cmd) {
            throw new Error('Menu command not found: ' + caption);
        }
        cmd.onClick();
        return true;
    };
})();
`;
    }

    async function navigateAndInject(url) {
        const loadPromise = new Promise((resolve) => {
            const off = cdp.onEvent('Page.loadEventFired', () => {
                off();
                resolve();
            });
        });
        await cdp.send('Page.navigate', { url });
        await loadPromise;
        await evaluate(buildGmBootstrapScript());
        await evaluate(inlinedUserscript);
        await evaluate('new Promise((r) => setTimeout(r, 60))');
    }

    async function reloadAndInject() {
        const loadPromise = new Promise((resolve) => {
            const off = cdp.onEvent('Page.loadEventFired', () => {
                off();
                resolve();
            });
        });
        await cdp.send('Page.reload', {});
        await loadPromise;
        await evaluate(buildGmBootstrapScript());
        await evaluate(inlinedUserscript);
        await evaluate('new Promise((r) => setTimeout(r, 60))');
    }

    return { evaluate, navigateAndInject, reloadAndInject };
}

async function touchTap(cdp, x, y) {
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y, id: 1 }],
    });
    await new Promise((r) => setTimeout(r, 20));
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
    });
}

async function touchDrag(cdp, fromX, fromY, toX, toY, steps = 8) {
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: fromX, y: fromY, id: 1 }],
    });
    for (let i = 1; i <= steps; i += 1) {
        const x = fromX + ((toX - fromX) * i) / steps;
        const y = fromY + ((toY - fromY) * i) / steps;
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x, y, id: 1 }],
        });
        await new Promise((r) => setTimeout(r, 12));
    }
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
    });
}

test('Real Headless Chrome E2E Verification for Site Bookmarklet Toolbar', async () => {
    const inlinedUserscript = buildInlinedUserscript();
    const { server, port } = await createTestServer();
    const cdp = await launchHeadlessChrome();
    const { evaluate, navigateAndInject, reloadAndInject } = await createSessionHelpers(
        cdp,
        inlinedUserscript
    );

    try {
        // =====================================================================
        // Scenario 1: Unmatched page first run -> zero Shadow DOM toolbar host created
        // =====================================================================
        await navigateAndInject(`http://example.com:${port}/unmatched`);

        const scenario1 = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const overlayHost = document.getElementById('userjs-bt-overlay-host');
            const packCache = window.__gmStore['UserJS.BookmarkletToolbar.Pack.chaban-bookmarklets'];
            const layout = window.__gmStore['UserJS.BookmarkletToolbar.Layout'] || [];
            const menuCaptions = window.__gmMenuCommands.map((m) => m.caption);
            return {
                hasToolbarHost: toolbarHost !== null,
                hasOverlayHost: overlayHost !== null,
                packScriptCount: packCache && packCache.scripts ? Object.keys(packCache.scripts).length : 0,
                layoutLength: layout.length,
                menuCaptions,
            };
        })()`);

        assert.equal(scenario1.hasToolbarHost, false, 'Unmatched page must not create toolbar host');
        assert.equal(scenario1.hasOverlayHost, false, 'Unmatched page must not create overlay host on startup');
        assert.equal(scenario1.packScriptCount, 25, 'Bundled pack should sync 25 scripts on first run');
        assert.equal(scenario1.layoutLength, 0, 'Initial layout must be empty');
        assert.deepEqual(scenario1.menuCaptions, [
            'Open Command Palette',
            'Open Bookmarklet Manager',
            'Open Settings',
            'Toggle Dock on This Site',
        ]);

        // =====================================================================
        // Scenario 2: Open Manager via mocked menu command -> search Library for "Approve",
        // pin via ☆ -> MusicBrainz div.header .right .top and .search-container remain
        // completely untouched while generic dock mounts collapsed at bottom-center,
        // expands on click & hover, and shows placed buttons + Command Palette trigger.
        // =====================================================================
        await navigateAndInject(`http://musicbrainz.org:${port}/mb-release`);

        const beforePinMetrics = await evaluate(`(() => {
            const topRow = document.querySelector('div.header .right .top');
            const links = topRow.querySelector('.links-container');
            const search = topRow.querySelector('.search-container');
            const bottom = document.querySelector('div.header .right .bottom');
            return {
                hasToolbarBeforePin: document.getElementById('userjs-bt-toolbar-host') !== null,
                linksRect: links.getBoundingClientRect().toJSON(),
                searchRect: search.getBoundingClientRect().toJSON(),
                bottomRect: bottom.getBoundingClientRect().toJSON(),
            };
        })()`);

        assert.equal(beforePinMetrics.hasToolbarBeforePin, false, 'Toolbar should not mount before any script is placed');

        const afterPinMetrics = await evaluate(`(async () => {
            window.__invokeGmMenu('Open Bookmarklet Manager');
            const overlayHost = document.getElementById('userjs-bt-overlay-host');
            const sr = overlayHost?.shadowRoot;
            const managerBackdrop = sr?.getElementById('manager-backdrop');
            const managerVisible = Boolean(managerBackdrop && !managerBackdrop.classList.contains('hidden'));

            const searchInput = sr.getElementById('mgr-search');
            searchInput.value = 'Approve';
            searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

            const cards = [...sr.querySelectorAll('#library-grid [data-library-card]')];
            const approveCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/approve_all_edits"]');
            const starBtn = approveCard?.querySelector('.bt-star-btn');
            starBtn.click();

            await new Promise((r) => setTimeout(r, 30));

            const topRow = document.querySelector('div.header .right .top');
            const links = topRow.querySelector('.links-container');
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const search = topRow.querySelector('.search-container');
            const bottom = document.querySelector('div.header .right .bottom');

            const childOrder = [...topRow.children].map((el) => el.id || el.className);
            const dockContainer = toolbarHost?.shadowRoot?.getElementById('bt-toolbar-container');
            const handleBtn = toolbarHost?.shadowRoot?.querySelector('.bt-dock-handle');

            const getActionBtns = () =>
                [...(toolbarHost?.shadowRoot?.querySelectorAll('button') || [])]
                    .filter((b) => !b.classList.contains('bt-dock-handle'))
                    .map((b) => ({
                        scriptId: b.dataset.scriptId || null,
                        action: b.dataset.action || null,
                        text: b.textContent.trim(),
                    }));

            const collapsedState = {
                parentTag: toolbarHost?.parentElement?.tagName || null,
                isBodyChild: toolbarHost?.parentElement === document.body,
                hasCollapsedClass: dockContainer?.classList.contains('bt-toolbar-dock-collapsed') || false,
                ariaExpanded: handleBtn?.getAttribute('aria-expanded') || null,
                dockRect: toolbarHost?.getBoundingClientRect().toJSON() || null,
                handleRect: handleBtn?.getBoundingClientRect().toJSON() || null,
                hasAnchorPill: Boolean(dockContainer?.querySelector('.bt-dock-anchor-pill')),
                hasItemsBar: Boolean(dockContainer?.querySelector('.bt-dock-items-bar')),
                actionBtns: getActionBtns(),
            };

            // Expand on click
            handleBtn.click();
            await new Promise((r) => setTimeout(r, 240));
            const expandedHandleBtn = toolbarHost.shadowRoot.querySelector('.bt-dock-handle');
            const clickExpandedState = {
                hasCollapsedClass: dockContainer?.classList.contains('bt-toolbar-dock-collapsed') || false,
                ariaExpanded: expandedHandleBtn?.getAttribute('aria-expanded') || null,
                handleRect: expandedHandleBtn?.getBoundingClientRect().toJSON() || null,
                hasAnchorPill: Boolean(dockContainer?.querySelector('.bt-dock-anchor-pill')),
                hasItemsBar: Boolean(dockContainer?.querySelector('.bt-dock-items-bar')),
                itemsBarRect: dockContainer?.querySelector('.bt-dock-items-bar')?.getBoundingClientRect().toJSON() || null,
                actionBtns: getActionBtns(),
            };

            // Collapse via click, then expand via hover (mouseenter)
            toolbarHost.shadowRoot.querySelector('.bt-dock-handle').click();
            await new Promise((r) => setTimeout(r, 25));
            dockContainer.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
            await new Promise((r) => setTimeout(r, 25));
            const hoverExpandedState = {
                hasCollapsedClass: dockContainer?.classList.contains('bt-toolbar-dock-collapsed') || false,
                ariaExpanded: toolbarHost.shadowRoot.querySelector('.bt-dock-handle')?.getAttribute('aria-expanded') || null,
                actionBtns: getActionBtns(),
            };

            // Leave hover and pin open via click for subsequent scenarios
            dockContainer.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
            await new Promise((r) => setTimeout(r, 25));
            toolbarHost.shadowRoot.querySelector('.bt-dock-handle').click();
            await new Promise((r) => setTimeout(r, 25));

            return {
                managerVisible,
                filteredCardIds: cards.map((c) => c.dataset.libraryCard),
                childOrder,
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
                collapsedState,
                clickExpandedState,
                hoverExpandedState,
                topRowRect: topRow.getBoundingClientRect().toJSON(),
                linksRect: links.getBoundingClientRect().toJSON(),
                searchRect: search.getBoundingClientRect().toJSON(),
                bottomRect: bottom.getBoundingClientRect().toJSON(),
            };
        })()`);

        assert.equal(afterPinMetrics.managerVisible, true, 'Manager modal must open via menu command');
        assert.deepEqual(afterPinMetrics.filteredCardIds, ['pack:chaban-bookmarklets/approve_all_edits']);
        assert.deepEqual(afterPinMetrics.childOrder, [
            'links-container',
            'search-container',
        ], 'MusicBrainz header .top children must remain untouched');
        assert.equal(afterPinMetrics.collapsedState.isBodyChild, true, 'Generic dock must mount on document.body');
        assert.equal(afterPinMetrics.collapsedState.hasCollapsedClass, true, 'Dock must start collapsed');
        assert.equal(afterPinMetrics.collapsedState.ariaExpanded, 'false');
        assert.equal(afterPinMetrics.collapsedState.hasAnchorPill, true, 'bottom-center must render .bt-dock-anchor-pill');
        assert.equal(afterPinMetrics.collapsedState.hasItemsBar, false);
        assert.deepEqual(afterPinMetrics.collapsedState.actionBtns, []);

        // Verify collapsed dock sits at bottom-center
        const dockCenter =
            (afterPinMetrics.collapsedState.dockRect.left +
                afterPinMetrics.collapsedState.dockRect.right) /
            2;
        assert.ok(
            Math.abs(dockCenter - afterPinMetrics.viewportWidth / 2) <= 30,
            `Dock should be horizontally centered at bottom-center (center=${dockCenter}, viewport=${afterPinMetrics.viewportWidth})`
        );
        assert.ok(
            afterPinMetrics.collapsedState.dockRect.bottom >= afterPinMetrics.viewportHeight - 30,
            `Dock should sit near bottom edge (bottom=${afterPinMetrics.collapsedState.dockRect.bottom}, viewport=${afterPinMetrics.viewportHeight})`
        );

        // Verify click-to-expand and hover-to-expand (two-tier center: [⌘, ...scripts] in .bt-dock-items-bar)
        assert.equal(afterPinMetrics.clickExpandedState.hasCollapsedClass, false);
        assert.equal(afterPinMetrics.clickExpandedState.ariaExpanded, 'true');
        assert.equal(afterPinMetrics.clickExpandedState.hasAnchorPill, true);
        assert.equal(afterPinMetrics.clickExpandedState.hasItemsBar, true);
        assert.equal(afterPinMetrics.clickExpandedState.actionBtns.length, 2);
        assert.equal(afterPinMetrics.clickExpandedState.actionBtns[0].action, 'open-palette');
        assert.equal(afterPinMetrics.clickExpandedState.actionBtns[1].scriptId, 'pack:chaban-bookmarklets/approve_all_edits');
        assert.equal(afterPinMetrics.clickExpandedState.actionBtns[1].text, 'Approve All');
        assert.equal(
            Math.abs(afterPinMetrics.clickExpandedState.handleRect.left - afterPinMetrics.collapsedState.handleRect.left) < 0.01,
            true,
            `Handle left must shift 0px at bottom-center (${afterPinMetrics.collapsedState.handleRect.left} -> ${afterPinMetrics.clickExpandedState.handleRect.left})`
        );
        assert.equal(
            Math.abs(afterPinMetrics.clickExpandedState.handleRect.top - afterPinMetrics.collapsedState.handleRect.top) < 0.01,
            true,
            `Handle top must shift 0px at bottom-center (${afterPinMetrics.collapsedState.handleRect.top} -> ${afterPinMetrics.clickExpandedState.handleRect.top})`
        );

        assert.equal(afterPinMetrics.hoverExpandedState.hasCollapsedClass, false);
        assert.equal(afterPinMetrics.hoverExpandedState.ariaExpanded, 'true');
        assert.equal(afterPinMetrics.hoverExpandedState.actionBtns.length, 2);

        // Verify Manager Overhaul UX at desktop 1280x780 (sticky section headers flush at top with zero gap, tooltip flips below header, pack ⓘ popover, ? search help + Escape, Option A read-only code viewer)
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280,
            height: 780,
            deviceScaleFactor: 1,
            mobile: false,
        });
        const managerOverhaulCheck = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            const searchInput = sr.getElementById('mgr-search');
            searchInput.value = '';
            searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            await new Promise((r) => setTimeout(r, 20));

            const libSection = sr.querySelector('.bt-library-section');
            const stickySection = sr.querySelector('.bt-sticky-section');
            libSection.scrollTop = 240;
            await new Promise((r) => setTimeout(r, 20));
            const groupHdr = sr.querySelector('#library-grid .bt-group-hdr');
            const stickyPos = groupHdr ? getComputedStyle(groupHdr).position : null;
            const libScrollTopAfterScroll = libSection ? libSection.scrollTop : 0;
            const libTopAfterScroll = libSection ? libSection.getBoundingClientRect().top : -1;
            const hdrTopAfterScroll = groupHdr ? groupHdr.getBoundingClientRect().top : -1;
            const stickyBottomAfterScroll = stickySection ? stickySection.getBoundingClientRect().bottom : 9999;

            // Verify truncated card right below a stuck .bt-group-hdr AND right below an unstuck .bt-group-hdr both flip tooltip below card
            const samblCard = [...sr.querySelectorAll('#library-grid .bt-library-card')].find((c) => {
                const t = c.querySelector('.bt-card-title');
                return t && t.scrollWidth > t.clientWidth + 1;
            });
            let stuckTooltipCheck = null;
            if (samblCard && groupHdr) {
                const hdrR0 = groupHdr.getBoundingClientRect();
                const cardR0 = samblCard.getBoundingClientRect();
                libSection.scrollTop += cardR0.top - (hdrR0.bottom + 8);
                await new Promise((r) => setTimeout(r, 20));
                samblCard.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
                const hdrR = groupHdr.getBoundingClientRect();
                const cardR = samblCard.getBoundingClientRect();
                const tipEl = samblCard.querySelector('.bt-card-tooltip');
                const tipR = tipEl ? tipEl.getBoundingClientRect() : null;
                stuckTooltipCheck = {
                    truncated: samblCard.dataset.truncated,
                    tooltipPos: samblCard.dataset.tooltipPos,
                    hdrBottom: hdrR.bottom,
                    cardTop: cardR.top,
                    tipTop: tipR ? tipR.top : -1,
                    tipBottom: tipR ? tipR.bottom : -1,
                };
                samblCard.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
            }

            // Filter to "Harmony" so Convert URLs... sits directly below unstuck .bt-group-hdr (exact Screenshot 2 scenario)
            searchInput.value = 'Harmony';
            searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            await new Promise((r) => setTimeout(r, 20));
            const harmonyCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/convert_to_harmony_links"]');
            const harmonyHdr = harmonyCard?.closest('.bt-lib-group')?.querySelector('.bt-group-hdr');
            let tooltipCheck = null;
            if (harmonyCard && harmonyHdr) {
                harmonyCard.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
                const hdrR = harmonyHdr.getBoundingClientRect();
                const cardR = harmonyCard.getBoundingClientRect();
                const tipEl = harmonyCard.querySelector('.bt-card-tooltip');
                const tipR = tipEl ? tipEl.getBoundingClientRect() : null;
                tooltipCheck = {
                    truncated: harmonyCard.dataset.truncated,
                    tooltipPos: harmonyCard.dataset.tooltipPos,
                    hdrBottom: hdrR.bottom,
                    cardTop: cardR.top,
                    tipTop: tipR ? tipR.top : -1,
                    tipBottom: tipR ? tipR.bottom : -1,
                };
                harmonyCard.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
            }

            searchInput.value = '';
            searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            await new Promise((r) => setTimeout(r, 20));
            libSection.scrollTop = 0;
            await new Promise((r) => setTimeout(r, 15));

            const modalRect = sr.querySelector('#manager-backdrop .bt-modal').getBoundingClientRect().toJSON();
            const packInfoBtn = sr.querySelector('[data-pack-info]');
            packInfoBtn?.click();
            await new Promise((r) => setTimeout(r, 15));
            const packPop = sr.getElementById('pack-info-popover');
            const packPopVisible = Boolean(packPop && !packPop.classList.contains('hidden'));
            const packPopText = packPop ? packPop.textContent : '';
            const packPopRect = packPop ? packPop.getBoundingClientRect().toJSON() : null;

            sr.getElementById('mgr-search-help')?.click();
            await new Promise((r) => setTimeout(r, 15));
            const helpPop = sr.getElementById('mgr-search-help-popover');
            const helpPopVisible = Boolean(helpPop && !helpPop.classList.contains('hidden'));
            const helpPopRect = helpPop ? helpPop.getBoundingClientRect().toJSON() : null;
            sr.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
            await new Promise((r) => setTimeout(r, 15));
            const helpPopClosedByEsc = Boolean(helpPop && helpPop.classList.contains('hidden'));
            const managerStillOpenAfterEsc = !sr.getElementById('manager-backdrop').classList.contains('hidden');

            // Option A read-only pack code viewer + Duplicate as Local
            const approveCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/approve_all_edits"]');
            approveCard?.querySelector('[data-action="script-info"]')?.click();
            await new Promise((r) => setTimeout(r, 15));
            const viewCodeBtn = [...sr.querySelectorAll('[data-library-card="pack:chaban-bookmarklets/approve_all_edits"] .bt-popover button')]
                .find((b) => /View code/i.test(b.textContent));
            viewCodeBtn?.click();
            await new Promise((r) => setTimeout(r, 15));
            const edBackdrop = sr.getElementById('editor-backdrop');
            const edName = sr.getElementById('ed-name');
            const edSave = sr.getElementById('ed-save');
            const edCopy = sr.getElementById('ed-copy-code');
            const edDup = sr.getElementById('ed-duplicate-local');
            const roState = {
                open: !edBackdrop.classList.contains('hidden'),
                readOnly: edName.readOnly,
                saveHidden: edSave.classList.contains('hidden'),
                copyVisible: !edCopy.classList.contains('hidden'),
                dupLabel: edDup.textContent.trim(),
            };
            edDup.click();
            await new Promise((r) => setTimeout(r, 15));
            const dupState = {
                open: !edBackdrop.classList.contains('hidden'),
                readOnly: edName.readOnly,
                nameValue: edName.value,
                saveVisible: !edSave.classList.contains('hidden'),
            };
            sr.getElementById('editor-close').click();
            await new Promise((r) => setTimeout(r, 15));

            // Verify non-additive backdrop dimming when Settings opens over Manager
            const mgrBgBeforeSettings = getComputedStyle(sr.getElementById('manager-backdrop')).backgroundColor;
            sr.getElementById('btn-manager-settings').click();
            await new Promise((r) => setTimeout(r, 15));
            const mgrBgWithSettings = getComputedStyle(sr.getElementById('manager-backdrop')).backgroundColor;
            const settingsBgWithSettings = getComputedStyle(sr.getElementById('settings-backdrop')).backgroundColor;
            sr.getElementById('settings-close').click();
            await new Promise((r) => setTimeout(r, 15));

            return {
                stickyPos,
                libScrollTopAfterScroll,
                libTopAfterScroll,
                hdrTopAfterScroll,
                stickyBottomAfterScroll,
                stuckTooltipCheck,
                tooltipCheck,
                modalRect,
                packPopVisible,
                packPopHasAuthor: /chaban/i.test(packPopText),
                packPopRect,
                helpPopVisible,
                helpPopRect,
                cardDraggableByDefault: approveCard ? approveCard.draggable : null,
                helpPopClosedByEsc,
                managerStillOpenAfterEsc,
                roState,
                dupState,
                mgrBgBeforeSettings,
                mgrBgWithSettings,
                settingsBgWithSettings,
            };
        })()`);
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        assert.equal(managerOverhaulCheck.mgrBgBeforeSettings, 'rgba(0, 0, 0, 0.5)');
        assert.equal(managerOverhaulCheck.mgrBgWithSettings, 'rgba(0, 0, 0, 0)', 'Underlying Manager backdrop must become transparent while Settings sub-modal is open so darkening is not additive');
        assert.equal(managerOverhaulCheck.settingsBgWithSettings, 'rgba(0, 0, 0, 0.5)');
        assert.equal(managerOverhaulCheck.stickyPos, 'sticky', 'Library section headers must use position: sticky');
        assert.ok(
            managerOverhaulCheck.libScrollTopAfterScroll > 0,
            'Expected .bt-library-section to actually scroll on desktop'
        );
        assert.ok(
            managerOverhaulCheck.hdrTopAfterScroll >= managerOverhaulCheck.stickyBottomAfterScroll - 1,
            `Sticky .bt-group-hdr (top=${managerOverhaulCheck.hdrTopAfterScroll}) must never overlap .bt-sticky-section (bottom=${managerOverhaulCheck.stickyBottomAfterScroll}) on desktop scroll`
        );
        assert.ok(
            Math.abs(managerOverhaulCheck.hdrTopAfterScroll - managerOverhaulCheck.libTopAfterScroll) <= 1,
            `Sticky .bt-group-hdr (top=${managerOverhaulCheck.hdrTopAfterScroll}) must stick flush against .bt-library-section top (${managerOverhaulCheck.libTopAfterScroll}) with no gap above`
        );
        assert.ok(managerOverhaulCheck.stuckTooltipCheck, 'Expected truncated card check below stuck .bt-group-hdr');
        assert.equal(managerOverhaulCheck.stuckTooltipCheck.truncated, 'true');
        assert.equal(
            managerOverhaulCheck.stuckTooltipCheck.tooltipPos,
            'bottom',
            'Truncated card directly below stuck .bt-group-hdr must flip tooltip below card'
        );
        assert.ok(
            managerOverhaulCheck.stuckTooltipCheck.tipTop >= managerOverhaulCheck.stuckTooltipCheck.hdrBottom - 1,
            `Stuck-header card tooltip (top=${managerOverhaulCheck.stuckTooltipCheck.tipTop}) must not render underneath .bt-group-hdr (bottom=${managerOverhaulCheck.stuckTooltipCheck.hdrBottom})`
        );
        assert.ok(managerOverhaulCheck.tooltipCheck, 'Expected truncated Harmony card tooltip check');
        assert.equal(managerOverhaulCheck.tooltipCheck.truncated, 'true');
        assert.equal(
            managerOverhaulCheck.tooltipCheck.tooltipPos,
            'bottom',
            'Truncated card directly below unstuck .bt-group-hdr must flip tooltip below card'
        );
        assert.ok(
            managerOverhaulCheck.tooltipCheck.tipTop >= managerOverhaulCheck.tooltipCheck.hdrBottom - 1,
            `Card tooltip (top=${managerOverhaulCheck.tooltipCheck.tipTop}) must not render underneath .bt-group-hdr (bottom=${managerOverhaulCheck.tooltipCheck.hdrBottom})`
        );
        assert.equal(managerOverhaulCheck.packPopVisible, true);
        assert.equal(managerOverhaulCheck.packPopHasAuthor, true);
        assert.ok(
            managerOverhaulCheck.packPopRect.right <= managerOverhaulCheck.modalRect.right &&
                managerOverhaulCheck.packPopRect.left >= managerOverhaulCheck.modalRect.left,
            `Pack ⓘ popover must open inside Manager modal (pop=${JSON.stringify(managerOverhaulCheck.packPopRect)}, modal=${JSON.stringify(managerOverhaulCheck.modalRect)})`
        );
        assert.equal(managerOverhaulCheck.helpPopVisible, true);
        assert.ok(
            managerOverhaulCheck.helpPopRect.right <= managerOverhaulCheck.modalRect.right &&
                managerOverhaulCheck.helpPopRect.left >= managerOverhaulCheck.modalRect.left,
            `Search Syntax ? popover must open inside Manager modal (pop=${JSON.stringify(managerOverhaulCheck.helpPopRect)}, modal=${JSON.stringify(managerOverhaulCheck.modalRect)})`
        );
        assert.equal(managerOverhaulCheck.cardDraggableByDefault, false, 'Library cards must only be draggable via the ⠿ grip handle');
        assert.equal(managerOverhaulCheck.helpPopClosedByEsc, true, 'Escape must close ? search help popover');
        assert.equal(managerOverhaulCheck.managerStillOpenAfterEsc, true, 'Escape closing popover must keep Manager open');
        assert.equal(managerOverhaulCheck.roState.open, true);
        assert.equal(managerOverhaulCheck.roState.readOnly, true);
        assert.equal(managerOverhaulCheck.roState.saveHidden, true);
        assert.equal(managerOverhaulCheck.roState.copyVisible, true);
        assert.equal(managerOverhaulCheck.roState.dupLabel, 'Duplicate as Local');
        assert.equal(managerOverhaulCheck.dupState.open, true);
        assert.equal(managerOverhaulCheck.dupState.readOnly, false);
        assert.match(managerOverhaulCheck.dupState.nameValue, /\(Copy\)$/);
        assert.equal(managerOverhaulCheck.dupState.saveVisible, true);

        // Verify real pointer hover bridge across the 6px gap at bottom-center in 'both' mode
        const hoverBridgeStart = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.querySelector('[data-dock-expand-mode="both"]').click();
            sr.getElementById('settings-close').click();
            sr.getElementById('manager-close').click();
            await new Promise((r) => setTimeout(r, 30));
            const th = document.getElementById('userjs-bt-toolbar-host');
            if (th.shadowRoot.querySelector('.bt-dock-handle')?.getAttribute('aria-expanded') === 'true') {
                th.shadowRoot.querySelector('.bt-dock-handle').click();
                await new Promise((r) => setTimeout(r, 30));
            }
            const handleRect = th.shadowRoot.querySelector('.bt-dock-handle').getBoundingClientRect().toJSON();
            const pillRect = th.shadowRoot.querySelector('.bt-dock-anchor-pill').getBoundingClientRect().toJSON();
            return {
                x: handleRect.left + handleRect.width / 2,
                y: handleRect.top + handleRect.height / 2,
                gapY: pillRect.top - 3,
                barY: pillRect.top - 16,
            };
        })()`);

        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: hoverBridgeStart.x,
            y: hoverBridgeStart.y,
        });
        await new Promise((r) => setTimeout(r, 30));
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: hoverBridgeStart.x,
            y: hoverBridgeStart.gapY,
        });
        await new Promise((r) => setTimeout(r, 30));
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: hoverBridgeStart.x,
            y: hoverBridgeStart.barY,
        });
        await new Promise((r) => setTimeout(r, 30));

        const hoverBridgeResult = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const bar = th.shadowRoot.querySelector('.bt-dock-items-bar');
            const expanded = th.shadowRoot.querySelector('.bt-dock-handle')?.getAttribute('aria-expanded') === 'true';
            const barRect = bar ? bar.getBoundingClientRect().toJSON() : null;
            const pillRect = th.shadowRoot.querySelector('.bt-dock-anchor-pill')?.getBoundingClientRect().toJSON() || null;
            const gapPx = barRect && pillRect ? pillRect.top - barRect.bottom : null;
            // Restore 'both' mode and reopen Manager for Scenario 3 (dock stays pinned expanded from Scenario 2)
            window.__invokeGmMenu('Open Bookmarklet Manager');
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.querySelector('[data-dock-expand-mode="both"]').click();
            sr.getElementById('settings-close').click();
            await new Promise((r) => setTimeout(r, 20));
            return { expanded, hasBar: Boolean(bar), gapPx };
        })()`);
        assert.equal(hoverBridgeResult.expanded, true, 'Hover bridge must keep dock open across 6px gap');
        assert.equal(hoverBridgeResult.hasBar, true);
        assert.ok(hoverBridgeResult.gapPx !== null && hoverBridgeResult.gapPx >= 4 && hoverBridgeResult.gapPx <= 8, `Center items-bar gap must stay ~6px (got ${hoverBridgeResult.gapPx}px)`);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });

        // Verify MusicBrainz header bounding boxes are completely untouched
        assert.equal(afterPinMetrics.searchRect.width, beforePinMetrics.searchRect.width);
        assert.equal(afterPinMetrics.searchRect.height, beforePinMetrics.searchRect.height);
        assert.equal(afterPinMetrics.searchRect.left, beforePinMetrics.searchRect.left);
        assert.equal(afterPinMetrics.searchRect.top, beforePinMetrics.searchRect.top);
        assert.equal(afterPinMetrics.linksRect.width, beforePinMetrics.linksRect.width);
        assert.equal(afterPinMetrics.bottomRect.width, beforePinMetrics.bottomRect.width);
        assert.equal(afterPinMetrics.bottomRect.height, beforePinMetrics.bottomRect.height);
        assert.ok(afterPinMetrics.bottomRect.top >= afterPinMetrics.topRowRect.bottom - 1);

        // =====================================================================
        // Scenario 3: Click + Folder inline pill -> press Escape -> inline pill closes
        // cleanly while Manager modal remains open! Create folder "QC", double-click
        // "QC" title in Folder drawer to rename inline to "Review" -> persists.
        // =====================================================================
        const scenario3 = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            const managerBackdrop = sr.getElementById('manager-backdrop');

            // 1. Click + Folder pill
            const addFolderBtn = sr.querySelector('[data-action="add-folder"]');
            addFolderBtn.click();
            await new Promise((r) => setTimeout(r, 25));

            const inlineInput1 = sr.querySelector('#toolbar-strip .bt-inline-edit-input');
            const hasInlineInputAfterClick = Boolean(inlineInput1);

            // Press Escape inside the inline input
            inlineInput1.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })
            );
            await new Promise((r) => setTimeout(r, 25));

            const hasInlineInputAfterEsc = Boolean(sr.querySelector('#toolbar-strip .bt-inline-edit-input'));
            const managerStillOpenAfterEsc = !managerBackdrop.classList.contains('hidden');

            // 2. Click + Folder again and create "QC"
            sr.querySelector('[data-action="add-folder"]').click();
            await new Promise((r) => setTimeout(r, 25));
            const inlineInput2 = sr.querySelector('#toolbar-strip .bt-inline-edit-input');
            inlineInput2.value = 'QC';
            inlineInput2.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
            );
            await new Promise((r) => setTimeout(r, 25));

            const folderPillAfterCreate = sr.querySelector('#toolbar-strip [data-folder-pill]');
            const folderPillTextAfterCreate = folderPillAfterCreate?.textContent?.trim() || '';
            const drawer = sr.getElementById('folder-drawer');
            const drawerOpenAfterCreate = !drawer.classList.contains('hidden');

            // 3. Click folder rename pencil button in Folder drawer to rename inline to "Review"
            const renameFolderBtn = drawer.querySelector('[data-action="rename-folder"]');
            renameFolderBtn.click();
            await new Promise((r) => setTimeout(r, 25));

            const renameInput = drawer.querySelector('.bt-inline-edit-input');
            const renameInitialValue = renameInput?.value || '';
            renameInput.value = 'Review';
            renameInput.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
            );
            await new Promise((r) => setTimeout(r, 30));

            const folderPillTextAfterRename =
                sr.querySelector('#toolbar-strip [data-folder-pill]')?.textContent?.trim() || '';
            const storedLayout = window.__gmStore['UserJS.BookmarkletToolbar.Layout'] || [];
            const storedFolder = storedLayout.find((n) => n.type === 'folder');

            return {
                hasInlineInputAfterClick,
                hasInlineInputAfterEsc,
                managerStillOpenAfterEsc,
                folderPillTextAfterCreate,
                drawerOpenAfterCreate,
                renameInitialValue,
                folderPillTextAfterRename,
                storedFolderName: storedFolder?.name || null,
            };
        })()`);

        assert.equal(scenario3.hasInlineInputAfterClick, true, 'Clicking + Folder must open inline input pill');
        assert.equal(scenario3.hasInlineInputAfterEsc, false, 'Pressing Escape must close inline input pill');
        assert.equal(scenario3.managerStillOpenAfterEsc, true, 'Manager modal must remain open when Escape closes inline pill');
        assert.equal(scenario3.folderPillTextAfterCreate, 'QC(0)');
        assert.equal(scenario3.drawerOpenAfterCreate, true);
        assert.equal(scenario3.renameInitialValue, 'QC');
        assert.equal(scenario3.folderPillTextAfterRename, 'Review(0)');
        assert.equal(scenario3.storedFolderName, 'Review');

        // =====================================================================
        // Scenario 4: Dispatch HTML5 Drag & Drop inside Shadow DOM:
        // - dragging script card onto folder pill moves it cleanly
        // - dragging a folder onto the open Folder drawer displays
        //   "Folders cannot be nested inside folders" with no highlight
        // - dragging a chip over itself produces NO blocked hint
        // =====================================================================
        const scenario4 = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;

            // Clear search so all library scripts are visible
            const searchInput = sr.getElementById('mgr-search');
            searchInput.value = '';
            searchInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));

            function makeDragEvent(type) {
                const dt = new DataTransfer();
                return new DragEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    dataTransfer: dt,
                });
            }

            // 1. Drag script card (multi_tool) onto folder pill ("Review")
            const multiToolCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/multi_tool"]');
            const folderPill = sr.querySelector('#toolbar-strip [data-folder-pill]');
            const dragHint = sr.getElementById('drag-hint');

            multiToolCard.dispatchEvent(makeDragEvent('dragstart'));
            folderPill.dispatchEvent(makeDragEvent('dragover'));
            const cardOverFolderHint = dragHint.textContent;
            const cardOverFolderHighlight = folderPill.classList.contains('drop-active-folder');
            folderPill.dispatchEvent(makeDragEvent('drop'));
            multiToolCard.dispatchEvent(makeDragEvent('dragend'));

            await new Promise((r) => setTimeout(r, 25));

            const drawer = sr.getElementById('folder-drawer');
            const folderChip = drawer.querySelector('[data-folder-item="pack:chaban-bookmarklets/multi_tool"]');
            const hasChipAfterDrop = Boolean(folderChip);

            // 2. Drag folder pill onto open Folder drawer -> blocked hint, zero highlight
            const folderPillNow = sr.querySelector('#toolbar-strip [data-folder-pill]');
            folderPillNow.dispatchEvent(makeDragEvent('dragstart'));
            drawer.dispatchEvent(makeDragEvent('dragover'));
            const folderOverDrawerHint = dragHint.textContent;
            const folderOverDrawerBlockedClass = dragHint.classList.contains('bt-hint-blocked');
            const drawerHasAnyHighlight =
                drawer.classList.contains('drop-active-folder') ||
                drawer.classList.contains('drop-active-zone') ||
                drawer.classList.contains('drop-active-before') ||
                drawer.classList.contains('drop-active-after');
            folderPillNow.dispatchEvent(makeDragEvent('dragend'));

            // 3. Drag chip over itself -> NO blocked hint, no highlight
            const chipNow = drawer.querySelector('[data-folder-item="pack:chaban-bookmarklets/multi_tool"]');
            chipNow.dispatchEvent(makeDragEvent('dragstart'));
            chipNow.dispatchEvent(makeDragEvent('dragover'));
            const chipOverSelfHint = dragHint.textContent;
            const chipOverSelfBlockedClass = dragHint.classList.contains('bt-hint-blocked');
            const chipHasAnyHighlight =
                chipNow.classList.contains('drop-active-before') ||
                chipNow.classList.contains('drop-active-after') ||
                chipNow.classList.contains('drop-active-folder');
            chipNow.dispatchEvent(makeDragEvent('dragend'));

            return {
                cardOverFolderHint,
                cardOverFolderHighlight,
                hasChipAfterDrop,
                folderOverDrawerHint,
                folderOverDrawerBlockedClass,
                drawerHasAnyHighlight,
                chipOverSelfHint,
                chipOverSelfBlockedClass,
                chipHasAnyHighlight,
            };
        })()`);

        assert.equal(scenario4.cardOverFolderHighlight, true);
        assert.equal(scenario4.cardOverFolderHint, 'Drop script into folder "Review"');
        assert.equal(scenario4.hasChipAfterDrop, true, 'Script card dropped onto folder pill must move into folder');
        assert.equal(scenario4.folderOverDrawerHint, 'Folders cannot be nested inside folders');
        assert.equal(scenario4.folderOverDrawerBlockedClass, true);
        assert.equal(scenario4.drawerHasAnyHighlight, false, 'Blocked folder drop must show zero highlight');
        assert.equal(scenario4.chipOverSelfBlockedClass, false, 'Dragging chip over itself must not show blocked hint');
        assert.notEqual(scenario4.chipOverSelfHint, 'Folders cannot be nested inside folders');
        assert.equal(scenario4.chipHasAnyHighlight, false);

        // Scenario 4b: Folder dropdown 6px hover bridge in 'both' mode stays open across gap
        const folderBridgeCoords = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.querySelector('[data-dock-expand-mode="both"]').click();
            sr.getElementById('settings-close').click();
            sr.getElementById('manager-close').click();
            await new Promise((r) => setTimeout(r, 30));
            const th = document.getElementById('userjs-bt-toolbar-host');
            if (th.shadowRoot.querySelector('.bt-dock-handle')?.getAttribute('aria-expanded') === 'true') {
                th.shadowRoot.querySelector('.bt-dock-handle').click();
                await new Promise((r) => setTimeout(r, 30));
            }
            const handleRect = th.shadowRoot.querySelector('.bt-dock-handle').getBoundingClientRect().toJSON();
            return {
                hx: handleRect.left + handleRect.width / 2,
                hy: handleRect.top + handleRect.height / 2,
            };
        })()`);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: folderBridgeCoords.hx, y: folderBridgeCoords.hy });
        await new Promise((r) => setTimeout(r, 30));
        const folderDropdownCoords = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const folderBtn = th.shadowRoot.querySelector('[data-folder-id]');
            folderBtn.click();
            await new Promise((r) => setTimeout(r, 30));
            const fr = th.shadowRoot.querySelector('[data-folder-id]').getBoundingClientRect().toJSON();
            const dr = th.shadowRoot.querySelector('.bt-dropdown').getBoundingClientRect().toJSON();
            return {
                fx: fr.left + fr.width / 2,
                fy: fr.top + fr.height / 2,
                gapY: fr.top - 3,
                dy: dr.top + dr.height / 2,
            };
        })()`);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: folderDropdownCoords.fx, y: folderDropdownCoords.fy });
        await new Promise((r) => setTimeout(r, 20));
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: folderDropdownCoords.fx, y: folderDropdownCoords.gapY });
        await new Promise((r) => setTimeout(r, 20));
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: folderDropdownCoords.fx, y: folderDropdownCoords.dy });
        await new Promise((r) => setTimeout(r, 20));
        const folderBridgeResult = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const hasDropdown = Boolean(th.shadowRoot.querySelector('.bt-dropdown'));
            const expanded = th.shadowRoot.querySelector('.bt-dock-handle')?.getAttribute('aria-expanded') === 'true';
            window.__invokeGmMenu('Open Bookmarklet Manager');
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.querySelector('[data-dock-expand-mode="both"]').click();
            sr.getElementById('settings-close').click();
            await new Promise((r) => setTimeout(r, 20));
            return { hasDropdown, expanded };
        })()`);
        assert.equal(folderBridgeResult.expanded, true, 'Hover bridge between folder button and .bt-dropdown must keep dock open');
        assert.equal(folderBridgeResult.hasDropdown, true, 'Hover bridge between folder button and .bt-dropdown must keep dropdown open');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });

        // =====================================================================
        // Scenario 5: Export JSON -> Import JSON (Replace semantics) -> verify Local Scripts
        // and Layout replace cleanly and persist across reload.
        // =====================================================================
        const exportedJsonStr = await evaluate(`(() => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.getElementById('btn-export-open').click();
            const val = sr.getElementById('export-preview').value;
            sr.getElementById('export-close').click();
            return val;
        })()`);

        const exportedEnvelope = JSON.parse(exportedJsonStr);
        assert.equal(exportedEnvelope.version, 1);
        assert.equal(exportedEnvelope.layout.length, 2);
        assert.equal(exportedEnvelope.layout[0].scriptId, 'pack:chaban-bookmarklets/approve_all_edits');
        assert.equal(exportedEnvelope.layout[1].type, 'folder');
        assert.equal(exportedEnvelope.layout[1].name, 'Review');
        assert.equal(exportedEnvelope.layout[1].items.length, 1);
        assert.equal(exportedEnvelope.layout[1].items[0].scriptId, 'pack:chaban-bookmarklets/multi_tool');

        const replacementPayload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            scripts: {
                'local:mb_release_editor_probe': {
                    id: 'local:mb_release_editor_probe',
                    source: 'local',
                    name: 'MB Release Editor Probe',
                    label: 'MB Probe',
                    description: 'Reads and advances window.MB._releaseEditor in page context',
                    match: ['*://*.musicbrainz.org/*'],
                    code: 'javascript:(()=>{if(window.MB&&window.MB._releaseEditor){const before=window.MB._releaseEditor.activeTabID();const after=window.MB._releaseEditor.nextTab();window.__mbProbeResult={before,after,calls:[...window.MB._releaseEditor._tabCalls]};}})();',
                },
            },
            layout: [
                {
                    type: 'script',
                    scriptId: 'local:mb_release_editor_probe',
                    label: 'MB Probe',
                },
            ],
        };

        const importCheck = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.getElementById('btn-import-open').click();
            const importText = sr.getElementById('import-text');
            importText.value = ${JSON.stringify(JSON.stringify(replacementPayload))};
            sr.getElementById('import-apply').click();
            await new Promise((r) => setTimeout(r, 40));

            const importClosed = sr.getElementById('import-backdrop').classList.contains('hidden');
            const toastText = sr.getElementById('toast').textContent.trim();
            const stripPills = [...sr.querySelectorAll('#toolbar-strip [data-toolbar-script]')].map(
                (el) => el.dataset.toolbarScript
            );
            const stripFolders = [...sr.querySelectorAll('#toolbar-strip [data-folder-pill]')].map(
                (el) => el.dataset.folderPill
            );
            return {
                importClosed,
                toastText,
                stripPills,
                stripFolders,
            };
        })()`);

        assert.equal(importCheck.importClosed, true);
        assert.equal(importCheck.toastText, 'Imported & replaced Local Scripts and Layout');
        assert.deepEqual(importCheck.stripPills, ['local:mb_release_editor_probe']);
        assert.deepEqual(importCheck.stripFolders, [], 'Replace import must remove previous folders');

        // Reload page and verify LocalScripts and Layout persisted across reload
        await reloadAndInject();

        const afterReloadCheck = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const sr = toolbarHost?.shadowRoot;
            const probeBtn = sr?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            const storedLocal = window.__gmStore['UserJS.BookmarkletToolbar.LocalScripts'] || {};
            const storedLayout = window.__gmStore['UserJS.BookmarkletToolbar.Layout'] || [];
            return {
                hasToolbar: Boolean(toolbarHost),
                probeBtnText: probeBtn?.textContent?.trim() || null,
                localScriptIds: Object.keys(storedLocal),
                layoutScriptIds: storedLayout.map((n) => n.scriptId),
            };
        })()`);

        assert.equal(afterReloadCheck.hasToolbar, true);
        assert.equal(afterReloadCheck.probeBtnText, 'MB Probe');
        assert.deepEqual(afterReloadCheck.localScriptIds, ['local:mb_release_editor_probe']);
        assert.deepEqual(afterReloadCheck.layoutScriptIds, ['local:mb_release_editor_probe']);

        // =====================================================================
        // Scenario 6: Test executing a script accessing window.MB._releaseEditor runs
        // in real page context, and verify CSP violation event toast displays cleanly
        // on a CSP-restricted test frame.
        // =====================================================================
        const pageExecResult = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const probeBtn = toolbarHost.shadowRoot.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn.click();
            return window.__mbProbeResult || null;
        })()`);

        assert.deepEqual(pageExecResult, {
            before: '#information',
            after: '#tracklist',
            calls: ['nextTab'],
        });

        // Navigate to strict CSP page (`Content-Security-Policy: script-src 'none'`)
        await navigateAndInject(`http://musicbrainz.org:${port}/csp-strict`);

        const cspExecResult = await evaluate(`(async () => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const probeBtn = toolbarHost?.shadowRoot?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn.click();
            await new Promise((r) => setTimeout(r, 80));

            const overlayHost = document.getElementById('userjs-bt-overlay-host');
            const toast = overlayHost?.shadowRoot?.getElementById('toast');
            return {
                toastVisible: Boolean(toast && !toast.classList.contains('hidden')),
                toastText: toast?.textContent?.trim() || '',
                probeRanOnCspPage: Boolean(window.__mbProbeResult),
            };
        })()`);

        assert.equal(cspExecResult.probeRanOnCspPage, false, 'Inline script must be blocked by strict CSP');
        assert.equal(cspExecResult.toastVisible, true, 'CSP violation must display error toast inside Shadow DOM');
        assert.match(
            cspExecResult.toastText,
            /Bookmarklet error: Blocked by page Content Security Policy/i
        );

        // =====================================================================
        // Scenario 7: Strict Trusted Types page (`require-trusted-types-for 'script'`)
        // verifies UI rendering (Toolbar, Command Palette, Manager, Library ⓘ popover)
        // and script execution work cleanly without TrustedHTML / TrustedScript TypeErrors.
        // =====================================================================
        await navigateAndInject(`http://musicbrainz.org:${port}/trusted-types`);

        const trustedTypesResult = await evaluate(`(async () => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const paletteBtn = toolbarHost?.shadowRoot?.querySelector('[data-action="open-palette"]');
            paletteBtn?.click();

            const overlayHost = document.getElementById('userjs-bt-overlay-host');
            const sr = overlayHost?.shadowRoot;
            const paletteVisible = Boolean(
                sr?.getElementById('palette-backdrop') &&
                !sr.getElementById('palette-backdrop').classList.contains('hidden')
            );
            const paletteItemsCount = sr?.querySelectorAll('#palette-list .bt-palette-item').length || 0;

            window.__invokeGmMenu('Open Bookmarklet Manager');
            const managerVisible = Boolean(
                sr?.getElementById('manager-backdrop') &&
                !sr.getElementById('manager-backdrop').classList.contains('hidden')
            );
            const firstCard = sr?.querySelector('#library-grid [data-library-card]');
            const infoBtn = firstCard ? firstCard.querySelector('[data-action="script-info"]') : null;
            infoBtn?.click();
            const popoverText = sr?.querySelector('#library-grid [data-library-card] .bt-popover')?.textContent || '';

            // Scroll .bt-manager-body, open ⓘ on a visible lower card, verify viewport bounds + zero overlap with ⓘ, then scroll to close
            const managerBody = sr?.querySelector('.bt-manager-body');
            if (managerBody) {
                managerBody.scrollTop = 0;
            }
            const scrollBefore = managerBody ? managerBody.scrollTop : 0;
            if (managerBody) {
                managerBody.scrollTop = Math.min(220, Math.max(80, managerBody.scrollHeight - managerBody.clientHeight));
            }
            await new Promise((r) => setTimeout(r, 40));

            const stickyBottom = sr?.querySelector('.bt-sticky-section')?.getBoundingClientRect()?.bottom || 180;
            const visibleTargetCard = [...(sr?.querySelectorAll('#library-grid [data-library-card]') || [])]
                .find((card) => {
                    const r = card.getBoundingClientRect();
                    return r.top >= stickyBottom + 8 && r.bottom <= window.innerHeight - 40;
                });
            const targetCardId = visibleTargetCard?.dataset?.libraryCard || null;
            const targetInfoBtn = visibleTargetCard
                ? visibleTargetCard.querySelector('[data-action="script-info"]')
                : null;
            targetInfoBtn?.click();

            const rerenderedCard = targetCardId
                ? sr.querySelector('#library-grid [data-library-card="' + targetCardId + '"]')
                : null;
            const rerenderedInfoBtn = rerenderedCard
                ? rerenderedCard.querySelector('[data-action="script-info"]')
                : null;
            const scrolledPop = rerenderedCard?.querySelector('.bt-popover') || null;
            const scrolledPopRect = scrolledPop ? scrolledPop.getBoundingClientRect().toJSON() : null;
            const scrolledBtnRect = rerenderedInfoBtn ? rerenderedInfoBtn.getBoundingClientRect().toJSON() : null;

            if (managerBody) {
                managerBody.scrollTop += 40;
            }
            await new Promise((r) => setTimeout(r, 50));
            const popoverRemovedAfterScroll = sr?.querySelector('#library-grid .bt-popover') === null;

            sr?.querySelector('#manager-backdrop .bt-close')?.click();
            const probeBtn = toolbarHost?.shadowRoot?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn?.click();
            await new Promise((r) => setTimeout(r, 40));

            return {
                paletteVisible,
                paletteItemsCount,
                managerVisible,
                hasPopoverMatches: popoverText.includes('*://'),
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
                scrollBefore,
                scrolledPopRect,
                scrolledBtnRect,
                popoverRemovedAfterScroll,
                probeResult: window.__mbProbeResult || null,
            };
        })()`);

        assert.equal(trustedTypesResult.paletteVisible, true);
        assert.ok(trustedTypesResult.paletteItemsCount > 0);
        assert.equal(trustedTypesResult.managerVisible, true);
        assert.equal(trustedTypesResult.hasPopoverMatches, true);
        assert.ok(trustedTypesResult.scrolledPopRect && trustedTypesResult.scrolledBtnRect, 'Expected visible scrolled card popover and info button rects');
        assert.ok(
            trustedTypesResult.scrolledPopRect.left >= 8 &&
                trustedTypesResult.scrolledPopRect.right <= trustedTypesResult.viewportWidth - 8,
            `Scrolled popover must clamp horizontally within [8, vw - 8], got left=${trustedTypesResult.scrolledPopRect.left}, right=${trustedTypesResult.scrolledPopRect.right}`
        );
        assert.ok(
            trustedTypesResult.scrolledPopRect.top >= 8 &&
                trustedTypesResult.scrolledPopRect.bottom <= trustedTypesResult.viewportHeight - 8,
            `Scrolled popover must clamp vertically within [8, vh - 8], got top=${trustedTypesResult.scrolledPopRect.top}, bottom=${trustedTypesResult.scrolledPopRect.bottom}`
        );
        assert.equal(
            trustedTypesResult.scrolledPopRect.bottom <= trustedTypesResult.scrolledBtnRect.top ||
                trustedTypesResult.scrolledPopRect.top >= trustedTypesResult.scrolledBtnRect.bottom,
            true,
            `Scrolled popover must not vertically overlap its ⓘ button (pop=[${trustedTypesResult.scrolledPopRect.top}, ${trustedTypesResult.scrolledPopRect.bottom}], btn=[${trustedTypesResult.scrolledBtnRect.top}, ${trustedTypesResult.scrolledBtnRect.bottom}])`
        );
        const popGapPx =
            trustedTypesResult.scrolledPopRect.top >= trustedTypesResult.scrolledBtnRect.bottom
                ? trustedTypesResult.scrolledPopRect.top - trustedTypesResult.scrolledBtnRect.bottom
                : trustedTypesResult.scrolledBtnRect.top - trustedTypesResult.scrolledPopRect.bottom;
        assert.ok(
            popGapPx <= 16,
            `Scrolled popover must anchor adjacent to its ⓘ button (gap=${popGapPx}px, pop=[${trustedTypesResult.scrolledPopRect.top}, ${trustedTypesResult.scrolledPopRect.bottom}], btn=[${trustedTypesResult.scrolledBtnRect.top}, ${trustedTypesResult.scrolledBtnRect.bottom}])`
        );
        assert.equal(
            trustedTypesResult.popoverRemovedAfterScroll,
            true,
            'Scrolling .bt-manager-body must close open script info popover'
        );
        assert.deepEqual(trustedTypesResult.probeResult, {
            before: '#information',
            after: '#tracklist',
            calls: ['nextTab'],
        });

        // =====================================================================
        // Scenario 8: Unmocked Strict Style CSP (`style-src 'self'`), Blob Script
        // CSP (`script-src 'self' 'unsafe-eval' blob:`), Strict Script CSP
        // (`script-src 'self'`, NO GM.addElement mock), and Top-Frame Only
        // (`/iframe-host` same-origin iframe).
        // =====================================================================
        const cspMonitor = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `(() => {
                window.__btCspViolations = [];
                document.addEventListener('securitypolicyviolation', (e) => {
                    window.__btCspViolations.push({
                        effectiveDirective: e.effectiveDirective || '',
                        violatedDirective: e.violatedDirective || '',
                        blockedURI: e.blockedURI || '',
                    });
                });
            })();`,
        });

        try {
            await navigateAndInject(`http://musicbrainz.org:${port}/csp-style-strict`);

            const styleCspCheck = await evaluate(`(async () => {
                window.__invokeGmMenu('Open Settings');
                await new Promise((r) => setTimeout(r, 40));
                const th = document.getElementById('userjs-bt-toolbar-host');
                const oh = document.getElementById('userjs-bt-overlay-host');
                const container = th?.shadowRoot?.getElementById('bt-toolbar-container');
                const settingsModal = oh?.shadowRoot?.querySelector('#settings-backdrop .bt-modal');
                const styleViolations = (window.__btCspViolations || []).filter((v) =>
                    String(v.effectiveDirective || v.violatedDirective).includes('style-src')
                );
                const result = {
                    styleViolationCount: styleViolations.length,
                    toolbarInlineStyleTags: th?.shadowRoot?.querySelectorAll('style').length ?? -1,
                    overlayInlineStyleTags: oh?.shadowRoot?.querySelectorAll('style').length ?? -1,
                    toolbarAdoptedCount: th?.shadowRoot?.adoptedStyleSheets?.length || 0,
                    overlayAdoptedCount: oh?.shadowRoot?.adoptedStyleSheets?.length || 0,
                    containerDisplay: container ? getComputedStyle(container).display : null,
                    modalBg: settingsModal ? getComputedStyle(settingsModal).backgroundColor : null,
                };
                oh?.shadowRoot?.getElementById('settings-close')?.click();
                return result;
            })()`);

            assert.equal(styleCspCheck.styleViolationCount, 0, 'style-src strict page must trigger 0 style-src CSP violations');
            assert.equal(styleCspCheck.toolbarInlineStyleTags, 0);
            assert.equal(styleCspCheck.overlayInlineStyleTags, 0);
            assert.ok(styleCspCheck.toolbarAdoptedCount > 0);
            assert.ok(styleCspCheck.overlayAdoptedCount > 0);
            assert.equal(styleCspCheck.containerDisplay, 'inline-flex');
            assert.notEqual(styleCspCheck.modalBg, 'rgba(0, 0, 0, 0)');
        } finally {
            await cdp.send('Page.removeScriptToEvaluateOnNewDocument', {
                identifier: cspMonitor.identifier,
            });
        }

        // Blob CSP: inline script blocked -> blob: URL fallback executes without GM.addElement
        await navigateAndInject(`http://musicbrainz.org:${port}/csp-script-blob`);
        const blobCspCheck = await evaluate(`(async () => {
            window.MB = {
                _releaseEditor: {
                    _tab: '#information',
                    _tabCalls: [],
                    activeTabID() {
                        return this._tab;
                    },
                    nextTab() {
                        this._tab = '#tracklist';
                        this._tabCalls.push('nextTab');
                        return this._tab;
                    },
                },
            };
            const th = document.getElementById('userjs-bt-toolbar-host');
            const probeBtn = th?.shadowRoot?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn?.click();
            await new Promise((r) => setTimeout(r, 120));
            const toast = document.getElementById('userjs-bt-overlay-host')?.shadowRoot?.getElementById('toast');
            return {
                hasGmAddElement: typeof window.GM?.addElement === 'function',
                probeResult: window.__mbProbeResult || null,
                toastVisible: Boolean(toast && !toast.classList.contains('hidden')),
            };
        })()`);

        assert.equal(blobCspCheck.hasGmAddElement, false, 'E2E harness must not mock GM.addElement');
        assert.deepEqual(blobCspCheck.probeResult, {
            before: '#information',
            after: '#tracklist',
            calls: ['nextTab'],
        });
        assert.equal(blobCspCheck.toastVisible, false);

        // Strict Script CSP (`script-src 'self'`, no blob:, no mocked GM.addElement): surfaces real CSP error toast
        await navigateAndInject(`http://musicbrainz.org:${port}/csp-script-strict`);
        const strictScriptCspCheck = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const probeBtn = th?.shadowRoot?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn?.click();
            await new Promise((r) => setTimeout(r, 140));
            const toast = document.getElementById('userjs-bt-overlay-host')?.shadowRoot?.getElementById('toast');
            return {
                hasGmAddElement: typeof window.GM?.addElement === 'function',
                probeResult: window.__mbProbeResult || null,
                toastVisible: Boolean(toast && !toast.classList.contains('hidden')),
                toastText: toast?.textContent?.trim() || '',
            };
        })()`);

        assert.equal(strictScriptCspCheck.hasGmAddElement, false, 'Strict CSP test must NOT mock GM.addElement');
        assert.equal(strictScriptCspCheck.probeResult, null);
        assert.equal(strictScriptCspCheck.toastVisible, true);
        assert.match(
            strictScriptCspCheck.toastText,
            /Bookmarklet error: Blocked by page Content Security Policy/i
        );

        // GitHub Hash CSP (`/csp-github`):
        //   1. Main world without GM.addElement -> surfaces CSP toast
        //   2. Main world with nonce-only VM GM.addElement simulation -> still detects block & surfaces CSP toast (NOT swallowed)
        //   3. Isolated USER_SCRIPT world (window.Function permitted) -> Tier 4 executes DOM script cleanly
        await navigateAndInject(`http://musicbrainz.org:${port}/csp-github`);
        const ghMainNoGm = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const probeBtn = th?.shadowRoot?.querySelector('[data-script-id="local:mb_release_editor_probe"]');
            probeBtn?.click();
            await new Promise((r) => setTimeout(r, 150));
            const toast = document.getElementById('userjs-bt-overlay-host')?.shadowRoot?.getElementById('toast');
            return {
                probeResult: window.__mbProbeResult || null,
                toastVisible: Boolean(toast && !toast.classList.contains('hidden')),
                toastText: toast?.textContent?.trim() || '',
            };
        })()`);
        assert.equal(ghMainNoGm.probeResult, null);
        assert.equal(ghMainNoGm.toastVisible, true);
        assert.match(ghMainNoGm.toastText, /Bookmarklet error: Blocked by page Content Security Policy/i);

        // Reload cleanly & inject with a nonce-only GM.addElement simulation in MAIN world -> must still report CSP error!
        const coreSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'BookmarkletToolbarCore.js'), 'utf8');
        const adaptersSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'BookmarkletToolbarAdapters.js'), 'utf8');
        const ghMainSimGm = await evaluate(`(async () => {
            ${coreSrc}
            ${adaptersSrc}
            const errors = [];
            let gmCalls = 0;
            BookmarkletToolbarAdapters.executeScriptInPage('window.__ghSimGm = 1;', {
                doc: document,
                win: window,
                gmAddElement: (parent, tag, attrs) => {
                    gmCalls += 1;
                    const el = document.createElement(tag);
                    if (attrs && attrs.textContent) el.textContent = attrs.textContent;
                    (parent || document.head).appendChild(el);
                    return el;
                },
                onError: (e) => errors.push(e),
            });
            await new Promise((r) => setTimeout(r, 160));
            return { gmCalls, errors, ran: window.__ghSimGm || null };
        })()`);
        assert.equal(ghMainSimGm.gmCalls, 1);
        assert.equal(ghMainSimGm.ran, null);
        assert.equal(ghMainSimGm.errors.length, 1, 'Failed Tier 3 GM.addElement under GitHub CSP must surface error instead of failing silently');
        assert.match(ghMainSimGm.errors[0], /Blocked by page Content Security Policy/i);

        // Userscript world with 'unsafe-eval' (mirroring VM 2.50 USER_SCRIPT configureWorld where inline/blob/GM.addElement are blocked)
        await navigateAndInject(`http://musicbrainz.org:${port}/csp-github-eval`);
        const ghEvalTreeRes = await cdp.send('Page.getFrameTree');
        const ghEvalFrameId = ghEvalTreeRes?.frameTree?.frame?.id;
        assert.ok(ghEvalFrameId, 'Expected top frameId on /csp-github-eval');
        const ghUserScriptWorld = await cdp.send('Page.createIsolatedWorld', {
            frameId: ghEvalFrameId,
            worldName: 'bt-userscript-world-csp-test',
        });
        const ghIsoRes = await cdp.send('Runtime.evaluate', {
            executionContextId: ghUserScriptWorld.executionContextId,
            awaitPromise: true,
            returnByValue: true,
            expression: `(async () => {
                ${coreSrc}
                ${adaptersSrc}
                const errors = [];
                let gmCalls = 0;
                BookmarkletToolbarAdapters.executeScriptInPage("document.documentElement.setAttribute('data-gh-tier4-ok', 'yes');", {
                    doc: document,
                    win: window,
                    gmAddElement: (parent, tag, attrs) => {
                        gmCalls += 1;
                        const el = document.createElement(tag);
                        if (attrs && attrs.textContent) el.textContent = attrs.textContent;
                        (parent || document.head).appendChild(el);
                        return el;
                    },
                    onError: (e) => errors.push(e),
                });
                await new Promise((r) => setTimeout(r, 180));
                return {
                    gmCalls,
                    errors,
                    domAttr: document.documentElement.getAttribute('data-gh-tier4-ok'),
                };
            })()`,
        });
        const ghIsoVal = ghIsoRes?.result?.value;
        assert.equal(ghIsoVal.gmCalls, 1);
        assert.deepEqual(ghIsoVal.errors, []);
        assert.equal(ghIsoVal.domAttr, 'yes', 'Tier 4 win.Function fallback must execute DOM bookmarklet cleanly when unsafe-eval is allowed in world');

        // Same-origin iframe guard: top frame mounts 1 dock, iframe mounts 0
        await navigateAndInject(`http://musicbrainz.org:${port}/iframe-host`);
        const iframeResult = await evaluate(`(async () => {
            const iframe = document.getElementById('same-origin-frame');
            if (!iframe || !iframe.contentWindow || !iframe.contentDocument) {
                throw new Error('Missing same-origin iframe or contentWindow');
            }
            const iw = iframe.contentWindow;
            const idoc = iframe.contentDocument;
            iw.__gmMenuCommands = [];
            iw.GM = {
                info: { script: { name: 'Site Bookmarklet Toolbar', version: '1.0.0' } },
                async getValue(k, fallback) {
                    return Object.prototype.hasOwnProperty.call(window.__gmStore, k)
                        ? structuredClone(window.__gmStore[k])
                        : fallback;
                },
                async setValue() {},
                async deleteValue() {},
                registerMenuCommand(caption, onClick) {
                    iw.__gmMenuCommands.push({ caption, onClick });
                },
            };
            iw.eval(${JSON.stringify(inlinedUserscript)});
            await new Promise((r) => setTimeout(r, 60));
            return {
                topDockCount: document.querySelectorAll('#userjs-bt-toolbar-host').length,
                isSubframe: iw.self !== iw.top,
                iframeMenuCount: iw.__gmMenuCommands.length,
                iframeHasToolbarHost: idoc.getElementById('userjs-bt-toolbar-host') !== null,
                iframeHasOverlayHost: idoc.getElementById('userjs-bt-overlay-host') !== null,
            };
        })()`);
        assert.match(inlinedUserscript, /\/\/\s*@noframes\b/);
        assert.equal(iframeResult.topDockCount, 1);
        assert.equal(iframeResult.isSubframe, true);
        assert.equal(iframeResult.iframeMenuCount, 0);
        assert.equal(iframeResult.iframeHasToolbarHost, false);
        assert.equal(iframeResult.iframeHasOverlayHost, false);
    } finally {
        await cdp.close();
        await new Promise((resolve) => server.close(resolve));
    }
});

test('Pixel 10 (412x924, hasTouch: true) Mobile Chrome E2E Verification for Site Bookmarklet Toolbar', async () => {
    const inlinedUserscript = buildInlinedUserscript();
    const { server, port } = await createTestServer();
    const cdp = await launchHeadlessChrome();

    try {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 412,
            height: 924,
            deviceScaleFactor: 2.625,
            mobile: true,
        });
        await cdp.send('Emulation.setTouchEmulationEnabled', {
            enabled: true,
            maxTouchPoints: 5,
        });

        const { evaluate, navigateAndInject, reloadAndInject } = await createSessionHelpers(
            cdp,
            inlinedUserscript
        );

        await navigateAndInject(`http://musicbrainz.org:${port}/mobile`);

        // Pin one script via Manager so the dock mounts collapsed at bottom-center
        const initialDock = await evaluate(`(async () => {
            window.__invokeGmMenu('Open Bookmarklet Manager');
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const approveCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/approve_all_edits"]');
            approveCard.querySelector('.bt-star-btn').click();
            sr.getElementById('manager-close').click();
            await new Promise((r) => setTimeout(r, 30));

            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const handleBtn = toolbarHost?.shadowRoot?.querySelector('.bt-dock-handle');
            const rect = toolbarHost.getBoundingClientRect().toJSON();
            const handleRect = handleBtn.getBoundingClientRect().toJSON();
            return {
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
                ariaExpanded: handleBtn.getAttribute('aria-expanded'),
                rect,
                handleRect,
                handleCenter: {
                    x: handleRect.left + handleRect.width / 2,
                    y: handleRect.top + handleRect.height / 2,
                },
            };
        })()`);

        assert.equal(initialDock.viewportWidth, 412);
        assert.equal(initialDock.viewportHeight, 924);
        assert.equal(initialDock.ariaExpanded, 'false', 'Pixel 10 dock must start collapsed');
        assert.ok(initialDock.rect.left >= 0 && initialDock.rect.right <= 412, 'Collapsed dock must fit within [0, 412]');
        assert.ok(
            Math.abs((initialDock.rect.left + initialDock.rect.right) / 2 - 206) <= 40,
            'Collapsed dock must be centered near bottom-center'
        );
        assert.ok(initialDock.rect.bottom >= 880 && initialDock.rect.bottom <= 924);

        // 1. Tap .bt-dock-handle to expand dock at bottom-center with 0px handle delta
        await touchTap(cdp, initialDock.handleCenter.x, initialDock.handleCenter.y);
        await evaluate('new Promise((r) => setTimeout(r, 240))');

        const expandedDock = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            const handleBtn = toolbarHost?.shadowRoot?.querySelector('.bt-dock-handle');
            const handleRect = handleBtn.getBoundingClientRect().toJSON();
            const barRect = toolbarHost?.shadowRoot?.querySelector('.bt-dock-items-bar')?.getBoundingClientRect().toJSON() || null;
            const btns = [...toolbarHost.shadowRoot.querySelectorAll('button')]
                .filter((b) => !b.classList.contains('bt-dock-handle'))
                .map((b) => b.textContent.trim());
            return {
                ariaExpanded: handleBtn.getAttribute('aria-expanded'),
                rect: toolbarHost.getBoundingClientRect().toJSON(),
                handleRect,
                barRect,
                handleCenter: {
                    x: handleRect.left + handleRect.width / 2,
                    y: handleRect.top + handleRect.height / 2,
                },
                btns,
            };
        })()`);

        assert.equal(expandedDock.ariaExpanded, 'true', 'Tap on .bt-dock-handle must expand dock');
        assert.ok(expandedDock.rect.left >= 0 && expandedDock.rect.right <= 412, 'Expanded dock must fit within [0, 412]');
        assert.ok(expandedDock.barRect && expandedDock.barRect.left >= 0 && expandedDock.barRect.right <= 412, 'Expanded items bar must fit within [0, 412]');
        assert.equal(
            Math.abs(expandedDock.handleRect.left - initialDock.handleRect.left) < 0.01,
            true,
            `Pixel 10 bottom-center handle left must shift 0px (${initialDock.handleRect.left} -> ${expandedDock.handleRect.left})`
        );
        assert.equal(
            Math.abs(expandedDock.handleRect.top - initialDock.handleRect.top) < 0.01,
            true,
            `Pixel 10 bottom-center handle top must shift 0px (${initialDock.handleRect.top} -> ${expandedDock.handleRect.top})`
        );
        assert.ok(expandedDock.btns.includes('Approve All'));

        // 2. Pointer-drag .bt-dock-handle to top-right and verify snap + persistence across reload
        await touchDrag(cdp, expandedDock.handleCenter.x, expandedDock.handleCenter.y, 380, 30, 10);
        await evaluate('new Promise((r) => setTimeout(r, 40))');

        const snappedRect = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            return toolbarHost.getBoundingClientRect().toJSON();
        })()`);

        assert.ok(snappedRect.top < 60, `Expected dock snapped to top-right (top < 60), got top=${snappedRect.top}`);
        assert.ok(snappedRect.right > 300 && snappedRect.right <= 412, `Expected dock snapped to top-right (300 < right <= 412), got right=${snappedRect.right}`);

        await reloadAndInject();

        const persistedRect = await evaluate(`(() => {
            const toolbarHost = document.getElementById('userjs-bt-toolbar-host');
            return toolbarHost.getBoundingClientRect().toJSON();
        })()`);
        assert.ok(persistedRect.top < 60 && persistedRect.right > 300, 'top-right dock snap must persist across reload');

        // 2b. Verify bottom-right 0px handle delta across collapsed/expanded (vertical & horizontal)
        const brDeltaCheck = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const handleBtn = th.shadowRoot.querySelector('.bt-dock-handle');
            const hc = handleBtn.getBoundingClientRect().toJSON();
            // Drag handle to bottom-right (380, 890) via pointer events or test Settings Orientation + collapse/expand
            window.__invokeGmMenu('Open Settings');
            await new Promise((r) => setTimeout(r, 25));
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            sr.querySelector('[data-dock-orientation="horizontal"]').click();
            sr.getElementById('settings-close').click();
            await new Promise((r) => setTimeout(r, 25));

            // Move dock to bottom-right by dragging handle from current position
            const startRect = th.shadowRoot.querySelector('.bt-dock-handle').getBoundingClientRect();
            const sx = startRect.left + startRect.width / 2;
            const sy = startRect.top + startRect.height / 2;
            const hEl = th.shadowRoot.querySelector('.bt-dock-handle');
            hEl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, button: 0, pointerType: 'touch', clientX: sx, clientY: sy, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: 380, clientY: 890, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType: 'touch', clientX: 380, clientY: 890, bubbles: true }));
            await new Promise((r) => setTimeout(r, 420));

            // Now at bottom-right expanded (from earlier tap) -> measure expanded horizontal, collapse, measure collapsed, expand vertical, measure
            const brExpHoriz = th.shadowRoot.querySelector('.bt-dock-handle').getBoundingClientRect().toJSON();
            th.shadowRoot.querySelector('.bt-dock-handle').click();
            await new Promise((r) => setTimeout(r, 25));
            const brCollapsedBtn = th.shadowRoot.querySelector('.bt-dock-handle');
            const brCollapsedExpanded = brCollapsedBtn.getAttribute('aria-expanded');
            const brCollapsed = brCollapsedBtn.getBoundingClientRect().toJSON();

            window.__invokeGmMenu('Open Settings');
            sr.querySelector('[data-dock-orientation="auto"]').click();
            sr.getElementById('settings-close').click();
            await new Promise((r) => setTimeout(r, 25));
            th.shadowRoot.querySelector('.bt-dock-handle').click();
            await new Promise((r) => setTimeout(r, 240));
            const brExpVertBtn = th.shadowRoot.querySelector('.bt-dock-handle');
            const brExpVertExpanded = brExpVertBtn.getAttribute('aria-expanded');
            const brExpVert = brExpVertBtn.getBoundingClientRect().toJSON();
            const isVertical = th.shadowRoot.getElementById('bt-toolbar-container').classList.contains('bt-dock-vertical');
            return { brCollapsed, brCollapsedExpanded, brExpHoriz, brExpVert, brExpVertExpanded, isVertical };
        })()`);
        assert.equal(brDeltaCheck.brCollapsedExpanded, 'false', 'Clicking expanded handle after drag grace must collapse dock');
        assert.equal(brDeltaCheck.brExpVertExpanded, 'true', 'Clicking collapsed handle must expand dock in vertical orientation');
        assert.equal(brDeltaCheck.isVertical, true, '412x924 corner in Auto orientation must resolve to vertical');
        assert.ok(Math.abs(brDeltaCheck.brExpHoriz.left - brDeltaCheck.brCollapsed.left) < 0.01);
        assert.ok(Math.abs(brDeltaCheck.brExpHoriz.top - brDeltaCheck.brCollapsed.top) < 0.01);
        assert.ok(Math.abs(brDeltaCheck.brExpVert.left - brDeltaCheck.brCollapsed.left) < 0.01);
        assert.ok(Math.abs(brDeltaCheck.brExpVert.top - brDeltaCheck.brCollapsed.top) < 0.01);

        // 3. Command Palette & Manager modal fit within 412px with zero horizontal overflow
        const paletteLayout = await evaluate(`(async () => {
            window.__invokeGmMenu('Open Command Palette');
            await new Promise((r) => setTimeout(r, 30));
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const modal = sr.querySelector('#palette-backdrop .bt-modal');
            const rect = modal.getBoundingClientRect().toJSON();
            const scrollW = modal.scrollWidth;
            const clientW = modal.clientWidth;
            const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
            sr.getElementById('palette-backdrop').click();
            await new Promise((r) => setTimeout(r, 20));
            return { rect, scrollW, clientW, docOverflow };
        })()`);

        assert.ok(paletteLayout.rect.left >= 0 && paletteLayout.rect.right <= 412, 'Command Palette modal must fit within 412px');
        assert.ok(paletteLayout.scrollW <= paletteLayout.clientW + 1, 'Command Palette modal must not overflow horizontally');
        assert.equal(paletteLayout.docOverflow, false);

        const managerLayout = await evaluate(`(async () => {
            window.__invokeGmMenu('Open Bookmarklet Manager');
            await new Promise((r) => setTimeout(r, 30));
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const modal = sr.querySelector('#manager-backdrop .bt-modal');
            const rect = modal.getBoundingClientRect().toJSON();
            const scrollW = modal.scrollWidth;
            const clientW = modal.clientWidth;
            const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
            const stickySection = sr.querySelector('.bt-sticky-section');
            const stickyPosition = stickySection ? getComputedStyle(stickySection).position : null;

            // Filter search so both #toolbar-strip and multi_tool card fit together in portrait view (non-sticky)
            const mgrSearch = sr.getElementById('mgr-search');
            mgrSearch.value = 'Multi';
            mgrSearch.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 20));

            const multiCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/multi_tool"]');
            const grip = multiCard.querySelector('.bt-grip');
            const gripRect = grip.getBoundingClientRect().toJSON();
            const stripRect = sr.getElementById('toolbar-strip').getBoundingClientRect().toJSON();

            const gripCenter = {
                x: gripRect.left + gripRect.width / 2,
                y: gripRect.top + gripRect.height / 2,
            };
            const stripTarget = {
                x: Math.min(stripRect.right - 16, stripRect.left + stripRect.width * 0.75),
                y: stripRect.top + stripRect.height / 2,
            };

            return {
                rect,
                scrollW,
                clientW,
                docOverflow,
                stickyPosition,
                gripCenter,
                stripTarget,
            };
        })()`);

        assert.ok(managerLayout.rect.left >= 0 && managerLayout.rect.right <= 412, 'Manager modal must fit within 412px');
        assert.ok(managerLayout.scrollW <= managerLayout.clientW + 1, 'Manager modal must not overflow horizontally');
        assert.equal(managerLayout.docOverflow, false);
        assert.equal(managerLayout.stickyPosition, 'static', 'Portrait Manager must disable sticky section (#14)');

        // 4. Touch pointer-drag on Library card .bt-grip drops onto #toolbar-strip
        await touchDrag(
            cdp,
            managerLayout.gripCenter.x,
            managerLayout.gripCenter.y,
            managerLayout.stripTarget.x,
            managerLayout.stripTarget.y,
            10
        );
        await evaluate('new Promise((r) => setTimeout(r, 40))');

        const afterTouchDrop = await evaluate(`(() => {
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const stripIds = [...sr.querySelectorAll('#toolbar-strip [data-toolbar-script]')].map(
                (el) => el.dataset.toolbarScript
            );
            const storedIds = (window.__gmStore['UserJS.BookmarkletToolbar.Layout'] || []).map(
                (n) => n.scriptId
            );
            const pill = sr.querySelector('#toolbar-strip [data-toolbar-script="pack:chaban-bookmarklets/multi_tool"]');
            const pillRect = pill ? (pill.querySelector('span') || pill).getBoundingClientRect().toJSON() : null;
            const stickyRect = sr.querySelector('.bt-sticky-section').getBoundingClientRect().toJSON();
            const libRect = sr.querySelector('.bt-library-section').getBoundingClientRect().toJSON();
            return {
                stripIds,
                storedIds,
                pillCenter: pillRect ? { x: pillRect.left + pillRect.width / 2, y: pillRect.top + pillRect.height / 2 } : null,
                libTarget: {
                    x: libRect.left + libRect.width / 2,
                    y: Math.min(libRect.bottom - 20, Math.max(stickyRect.bottom + 36, libRect.top + 80)),
                },
            };
        })()`);

        assert.ok(
            afterTouchDrop.stripIds.includes('pack:chaban-bookmarklets/multi_tool'),
            'Touch pointer-drag from .bt-grip onto #toolbar-strip must place multi_tool'
        );
        assert.ok(afterTouchDrop.storedIds.includes('pack:chaban-bookmarklets/multi_tool'));

        // 4b. Touch pointer-drag Toolbar pill back to .bt-library-section unpins it
        await touchDrag(
            cdp,
            afterTouchDrop.pillCenter.x,
            afterTouchDrop.pillCenter.y,
            afterTouchDrop.libTarget.x,
            afterTouchDrop.libTarget.y,
            10
        );
        await evaluate('new Promise((r) => setTimeout(r, 40))');

        const afterDropBackUnpin = await evaluate(`(() => {
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const stripIds = [...sr.querySelectorAll('#toolbar-strip [data-toolbar-script]')].map(
                (el) => el.dataset.toolbarScript
            );
            const storedIds = (window.__gmStore['UserJS.BookmarkletToolbar.Layout'] || []).map(
                (n) => n.scriptId
            );
            return { stripIds, storedIds };
        })()`);
        assert.equal(afterDropBackUnpin.stripIds.includes('pack:chaban-bookmarklets/multi_tool'), false);
        assert.equal(afterDropBackUnpin.storedIds.includes('pack:chaban-bookmarklets/multi_tool'), false);

        // 4c. Pin many scripts + folder on 412px mobile -> More » overflow menu appears & works
        const mobileOverflowCheck = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host').shadowRoot;
            const mgrSearch = sr.getElementById('mgr-search');
            mgrSearch.value = '';
            mgrSearch.dispatchEvent(new Event('input', { bubbles: true }));
            // Verify touch tap on #mgr-chips sets prefix and does not focus #mgr-search (mobile keyboard guard)
            const pinnedChip = sr.querySelector('#mgr-chips [data-mgr-chip="pinned"]');
            if (!pinnedChip) {
                throw new Error('Missing [data-mgr-chip="pinned"] inside #mgr-chips');
            }
            pinnedChip.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
            pinnedChip.click();
            const chipTouchQuery = mgrSearch.value;
            const chipTouchFocusedSearch = sr.activeElement === mgrSearch;
            const allChip = sr.querySelector('#mgr-chips [data-mgr-chip="all"]');
            allChip.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
            allChip.click();
            const onlySiteBtn = sr.getElementById('mgr-only-site');
            if (onlySiteBtn.getAttribute('aria-pressed') !== 'true') {
                onlySiteBtn.click();
            }
            await new Promise((r) => setTimeout(r, 20));

            // Pin 8 matching scripts (leaving add_to_merge_queue for folder inline test)
            const cards = [...sr.querySelectorAll('#library-grid [data-library-card]')];
            let pinnedCount = 0;
            for (const card of cards) {
                const sid = card.dataset.libraryCard;
                if (
                    sid !== 'pack:chaban-bookmarklets/approve_all_edits' &&
                    sid !== 'pack:chaban-bookmarklets/add_to_merge_queue'
                ) {
                    card.querySelector('.bt-star-btn').click();
                    pinnedCount += 1;
                    if (pinnedCount >= 8) {
                        break;
                    }
                }
            }
            // Add a folder and move add_to_merge_queue (safe no-alert script) into it
            sr.querySelector('[data-action="add-folder"]').click();
            await new Promise((r) => setTimeout(r, 15));
            const folderInput = sr.querySelector('#toolbar-strip .bt-inline-edit-input');
            folderInput.value = 'MB Tools';
            folderInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
            await new Promise((r) => setTimeout(r, 20));

            const folderPill = sr.querySelector('#toolbar-strip [data-folder-pill]');
            const safeFolderCard = sr.querySelector('[data-library-card="pack:chaban-bookmarklets/add_to_merge_queue"]');
            const makeDrag = (type) => new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: new DataTransfer() });
            safeFolderCard.dispatchEvent(makeDrag('dragstart'));
            folderPill.dispatchEvent(makeDrag('dragover'));
            folderPill.dispatchEvent(makeDrag('drop'));
            safeFolderCard.dispatchEvent(makeDrag('dragend'));
            await new Promise((r) => setTimeout(r, 20));

            // Snap to bottom-center via Horiz + drag handle so 412px width triggers More » overflow
            sr.getElementById('btn-manager-settings').click();
            sr.querySelector('[data-dock-orientation="horizontal"]').click();
            sr.getElementById('settings-close').click();
            sr.getElementById('manager-close').click();
            await new Promise((r) => setTimeout(r, 25));

            const th = document.getElementById('userjs-bt-toolbar-host');
            const hEl = th.shadowRoot.querySelector('.bt-dock-handle');
            const hRect = hEl.getBoundingClientRect();
            const hx = hRect.left + hRect.width / 2;
            const hy = hRect.top + hRect.height / 2;
            hEl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 15, button: 0, pointerType: 'touch', clientX: hx, clientY: hy, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointermove', { pointerId: 15, pointerType: 'touch', clientX: 206, clientY: 890, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointerup', { pointerId: 15, pointerType: 'touch', clientX: 206, clientY: 890, bubbles: true }));
            await new Promise((r) => setTimeout(r, 40));

            const bar = th.shadowRoot.querySelector('.bt-dock-items-bar');
            const barRect = bar.getBoundingClientRect().toJSON();
            const moreBtn = bar.querySelector('[data-action="open-overflow"]');
            const moreText = moreBtn ? moreBtn.textContent.trim() : null;
            moreBtn?.click();
            await new Promise((r) => setTimeout(r, 20));

            const overflowDropdown = th.shadowRoot.querySelector('.bt-dropdown');
            const dropdownRect = overflowDropdown ? overflowDropdown.getBoundingClientRect().toJSON() : null;
            const folderToggle = overflowDropdown?.querySelector('[data-overflow-folder-id]');
            folderToggle?.click();
            await new Promise((r) => setTimeout(r, 20));
            const inlineSubitems = th.shadowRoot.querySelectorAll('.bt-dropdown .bt-overflow-subitem');
            const inlineSubitemCount = inlineSubitems.length;
            const clickedSubitemId = inlineSubitems[0]?.dataset?.scriptId || null;
            inlineSubitems[0]?.click();
            await new Promise((r) => setTimeout(r, 20));
            const dropdownClosedAfterRun = th.shadowRoot.querySelector('.bt-dropdown') === null;
            const ranRecorded = Boolean(
                clickedSubitemId &&
                    window.__gmStore?.['UserJS.BookmarkletToolbar.Recents']?.[clickedSubitemId]?.count >= 1
            );

            // Reopen Manager for step 5
            window.__invokeGmMenu('Open Bookmarklet Manager');
            await new Promise((r) => setTimeout(r, 20));

            return {
                barRect,
                moreText,
                hasDropdown: Boolean(overflowDropdown),
                dropdownRect,
                hasFolderToggle: Boolean(folderToggle),
                inlineSubitemCount,
                dropdownClosedAfterRun,
                ranRecorded,
                chipTouchQuery,
                chipTouchFocusedSearch,
            };
        })()`);
        assert.equal(mobileOverflowCheck.chipTouchQuery, 'pinned:', 'Touch tap on Pinned chip must set mgr-search to pinned:');
        assert.equal(mobileOverflowCheck.chipTouchFocusedSearch, false, 'Touch tap on #mgr-chips must not focus #mgr-search on mobile');
        assert.equal(mobileOverflowCheck.moreText, 'More »', '412px mobile dock with 8+ items must render More » overflow');
        assert.ok(mobileOverflowCheck.barRect.left >= 0 && mobileOverflowCheck.barRect.right <= 412);
        assert.equal(mobileOverflowCheck.hasDropdown, true);
        assert.ok(mobileOverflowCheck.dropdownRect.left >= 8 && mobileOverflowCheck.dropdownRect.right <= 404, 'More » dropdown must clamp within 8px of 412px viewport');
        assert.equal(mobileOverflowCheck.hasFolderToggle, true);
        assert.ok(mobileOverflowCheck.inlineSubitemCount >= 1, 'Overflowed folder must expand items inline inside More » dropdown');
        assert.equal(mobileOverflowCheck.dropdownClosedAfterRun, true, 'Running an inline item in More » must close the overflow dropdown');
        assert.equal(mobileOverflowCheck.ranRecorded, true, 'Running an inline item in More » must execute and record Recents');

        // 5. Toggle "Hide dock on this site" -> dock unmounts while Command Palette remains openable
        const afterHideDock = await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            sr.getElementById('btn-manager-settings').click();
            sr.getElementById('btn-toggle-dock-site').click();
            await new Promise((r) => setTimeout(r, 30));

            const toolbarHostAfterHide = document.getElementById('userjs-bt-toolbar-host');
            sr.getElementById('settings-close').click();
            sr.getElementById('manager-close').click();
            await new Promise((r) => setTimeout(r, 20));

            window.__invokeGmMenu('Open Command Palette');
            await new Promise((r) => setTimeout(r, 30));
            const paletteOpen = !sr.getElementById('palette-backdrop').classList.contains('hidden');
            const paletteItems = [...sr.querySelectorAll('#palette-list .bt-palette-item')].map((el) =>
                el.textContent.trim()
            );

            return {
                hasToolbarHostAfterHide: toolbarHostAfterHide !== null,
                paletteOpen,
                hasShowDockAction: paletteItems.some((t) => t.includes('Show Dock on Current Site')),
            };
        })()`);

        assert.equal(afterHideDock.hasToolbarHostAfterHide, false, 'Hiding dock on current site must unmount toolbar host');
        assert.equal(afterHideDock.paletteOpen, true, 'Command Palette must remain openable when dock is hidden');
        assert.equal(afterHideDock.hasShowDockAction, true);

        // 6. Non-viewport-meta mobile page (/mobile-no-viewport, 412x924 hasTouch: true):
        // top-center More » fits within 412px, sub-modals top-aligned + scrollable,
        // single taps toggle [⚡] reliably, and portrait Manager scrolls cleanly.
        await evaluate(`(async () => {
            const sr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            sr?.getElementById('palette-backdrop')?.click();
            window.__invokeGmMenu('Toggle Dock on This Site');
            await new Promise((r) => setTimeout(r, 30));
        })()`);

        await navigateAndInject(`http://musicbrainz.org:${port}/mobile-no-viewport`);

        // Single-tap touch toggle (#9): normalize collapsed state, then 1 touch tap expands and 1 touch tap collapses
        const touchToggleCheck = await evaluate(`(async () => {
            const getHandle = () => document.getElementById('userjs-bt-toolbar-host')?.shadowRoot?.querySelector('.bt-dock-handle');
            if (getHandle()?.getAttribute('aria-expanded') === 'true') {
                getHandle().click();
                await new Promise((r) => setTimeout(r, 40));
            }
            const collapsedInitial = getHandle()?.getAttribute('aria-expanded');

            const simulateTouchTap = async () => {
                const h = getHandle();
                const r = h.getBoundingClientRect();
                const x = r.left + r.width / 2;
                const y = r.top + r.height / 2;
                h.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 31, button: 0, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
                h.dispatchEvent(new PointerEvent('pointerup', { pointerId: 31, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
                await new Promise((r) => setTimeout(r, 30));
                h.click();
            };

            await simulateTouchTap();
            await new Promise((r) => setTimeout(r, 240));
            const expandedAfterFirstTap = getHandle()?.getAttribute('aria-expanded');

            await simulateTouchTap();
            await new Promise((r) => setTimeout(r, 80));
            const collapsedAfterSecondTap = getHandle()?.getAttribute('aria-expanded');

            return { collapsedInitial, expandedAfterFirstTap, collapsedAfterSecondTap };
        })()`);

        assert.equal(touchToggleCheck.collapsedInitial, 'false');
        assert.equal(touchToggleCheck.expandedAfterFirstTap, 'true', 'Single touch tap on [⚡] must expand dock');
        assert.equal(touchToggleCheck.collapsedAfterSecondTap, 'false', 'Single touch tap on expanded [⚡] must collapse dock without double-toggle');

        // Re-expand and drag fresh handle to top-center; verify More » bar fits cleanly without horizontal overflow
        const topCenterNoVp = await evaluate(`(async () => {
            const th = document.getElementById('userjs-bt-toolbar-host');
            const sr = th.shadowRoot;
            sr.querySelector('.bt-dock-handle').click();
            await new Promise((r) => setTimeout(r, 240));

            const hEl = sr.querySelector('.bt-dock-handle');
            const r0 = hEl.getBoundingClientRect();
            const sx = r0.left + r0.width / 2;
            const sy = r0.top + r0.height / 2;
            const effVw = Math.min(window.innerWidth || 9999, document.documentElement.clientWidth || 9999, window.visualViewport?.width || 9999);
            const targetX = effVw / 2;
            hEl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 21, button: 0, pointerType: 'touch', clientX: sx, clientY: sy, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointermove', { pointerId: 21, pointerType: 'touch', clientX: targetX, clientY: 20, bubbles: true }));
            hEl.dispatchEvent(new PointerEvent('pointerup', { pointerId: 21, pointerType: 'touch', clientX: targetX, clientY: 20, bubbles: true }));
            await new Promise((r) => setTimeout(r, 40));

            const bar = sr.querySelector('.bt-dock-items-bar');
            const barRect = bar?.getBoundingClientRect().toJSON() || null;
            const barScrollW = bar ? bar.scrollWidth : 0;
            const barClientW = bar ? bar.clientWidth : 0;
            const moreBtn = bar?.querySelector('[data-action="open-overflow"]');

            // Check Manager + sub-modal top-aligned & scrollable
            window.__invokeGmMenu('Open Bookmarklet Manager');
            await new Promise((r) => setTimeout(r, 30));
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const managerBody = osr.querySelector('.bt-manager-body');
            const libraryRect = osr.querySelector('.bt-library-section')?.getBoundingClientRect().toJSON() || null;

            osr.getElementById('btn-new-local').click();
            await new Promise((r) => setTimeout(r, 25));
            const editorBackdrop = osr.getElementById('editor-backdrop');
            const editorModal = editorBackdrop?.querySelector('.bt-modal');
            const formBody = editorBackdrop?.querySelector('.bt-form-body');
            const editorBackdropAlign = editorBackdrop ? getComputedStyle(editorBackdrop).alignItems : null;
            const editorRect = editorModal ? editorModal.getBoundingClientRect().toJSON() : null;
            const formOverflowY = formBody ? getComputedStyle(formBody).overflowY : null;
            osr.getElementById('editor-close').click();
            osr.getElementById('manager-close').click();

            return {
                effVw,
                innerWidth: window.innerWidth,
                clientWidth: document.documentElement.clientWidth,
                vvWidth: window.visualViewport?.width || null,
                barRect,
                barScrollW,
                barClientW,
                hasMore: Boolean(moreBtn),
                managerBodyOverflowY: managerBody ? getComputedStyle(managerBody).overflowY : null,
                libraryHeight: libraryRect ? libraryRect.height : 0,
                editorBackdropAlign,
                editorRect,
                formOverflowY,
            };
        })()`);

        assert.equal(topCenterNoVp.hasMore, true, 'top-center non-viewport-meta dock must show More »');
        assert.ok(topCenterNoVp.barRect && topCenterNoVp.barRect.left >= 0 && topCenterNoVp.barRect.right <= topCenterNoVp.effVw + 1, `top-center bar right (${topCenterNoVp.barRect?.right}) must fit within effVw=${topCenterNoVp.effVw}`);
        assert.ok(topCenterNoVp.barScrollW <= topCenterNoVp.barClientW + 1, 'top-center items bar must not overflow horizontally');
        assert.ok(
            topCenterNoVp.editorBackdropAlign === 'flex-start' ||
                topCenterNoVp.editorBackdropAlign === 'start' ||
                topCenterNoVp.editorBackdropAlign === 'flow-start',
            `Sub-modals must top-align on mobile (got alignItems=${topCenterNoVp.editorBackdropAlign})`
        );
        assert.ok(topCenterNoVp.editorRect && topCenterNoVp.editorRect.top >= 8 && topCenterNoVp.editorRect.top <= 40);
        assert.equal(topCenterNoVp.formOverflowY, 'auto', 'Sub-modal .bt-form-body must be scrollable');
        assert.ok(topCenterNoVp.libraryHeight > 80, 'Portrait Manager Library must not be squished');

        // 7. Mobile Touch Command Palette UX (412x924 hasTouch: true): touch taps on chips,
        // boolean toggles, and ← Back must NOT pop up the virtual keyboard via #palette-search.focus()
        const mobilePaletteTouch = await evaluate(`(async () => {
            window.__invokeGmMenu('Open Command Palette');
            await new Promise((r) => setTimeout(r, 30));
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const searchEl = osr.getElementById('palette-search');
            const chips = osr.getElementById('palette-chips');
            const list = osr.getElementById('palette-list');
            const chipsRect = chips.getBoundingClientRect().toJSON();
            const modalRect = osr.querySelector('#palette-backdrop .bt-modal').getBoundingClientRect().toJSON();
            const chipsOverflow = chips.scrollWidth > chips.clientWidth + 1;
            searchEl.blur();

            const tapEl = async (el, containerForPointerDown = el) => {
                containerForPointerDown.dispatchEvent(
                    new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true, composed: true })
                );
                el.click();
                await new Promise((r) => setTimeout(r, 20));
            };

            await tapEl(chips.querySelector('[data-chip-scope="settings"]'), chips);
            const activeAfterChipTap = osr.activeElement ? osr.activeElement.id : null;
            const chipQueryVal = searchEl.value;

            await tapEl(list.querySelector('[data-command-id="toggle-folder-hover"]'), list);
            const activeAfterToggleTap = osr.activeElement ? osr.activeElement.id : null;
            const paletteStillOpen = !osr.getElementById('palette-backdrop').classList.contains('hidden');
            const hoverBadge = list.querySelector('[data-command-id="toggle-folder-hover"] .bt-badge')?.textContent || null;

            await tapEl(list.querySelector('[data-command-id="sub-dock-orientation"]'), list);
            const subHasChipsHidden = chips.classList.contains('hidden');
            const vertHasOptionBadge = Boolean(list.querySelector('[data-command-id="set-orientation:vertical"] .bt-badge'));

            await tapEl(list.querySelector('[data-command-id="sub-back"]'), list);
            const activeAfterBackTap = osr.activeElement ? osr.activeElement.id : null;
            const returnedActiveCmd = list.querySelector('.bt-palette-item-active')?.dataset?.commandId || null;

            return {
                chipsRight: chipsRect.right,
                modalRight: modalRect.right,
                chipsOverflow,
                activeAfterChipTap,
                chipQueryVal,
                activeAfterToggleTap,
                paletteStillOpen,
                hoverBadge,
                subHasChipsHidden,
                vertHasOptionBadge,
                activeAfterBackTap,
                returnedActiveCmd,
            };
        })()`);

        assert.equal(mobilePaletteTouch.chipsOverflow, false, 'Palette filter chips must wrap cleanly without horizontal overflow');
        assert.ok(mobilePaletteTouch.chipsRight <= mobilePaletteTouch.modalRight + 1, `Palette chips right edge (${mobilePaletteTouch.chipsRight}) must fit within palette modal (${mobilePaletteTouch.modalRight})`);
        assert.notEqual(mobilePaletteTouch.activeAfterChipTap, 'palette-search', 'Mobile chip tap must not focus #palette-search');
        assert.equal(mobilePaletteTouch.chipQueryVal, 'settings:');
        assert.notEqual(mobilePaletteTouch.activeAfterToggleTap, 'palette-search', 'Mobile setting toggle tap must not focus #palette-search');
        assert.equal(mobilePaletteTouch.paletteStillOpen, true);
        assert.equal(mobilePaletteTouch.hoverBadge, 'On');
        assert.equal(mobilePaletteTouch.subHasChipsHidden, true);
        assert.equal(mobilePaletteTouch.vertHasOptionBadge, false, 'Inactive option inside sub-view must not render "Option" badge');
        assert.notEqual(mobilePaletteTouch.activeAfterBackTap, 'palette-search', 'Mobile ← Back tap must not focus #palette-search');
        assert.equal(mobilePaletteTouch.returnedActiveCmd, 'sub-dock-orientation');

        // 8. Desktop Chrome E2E: scrollable host page must NOT scroll on PageDown/PageUp/Home/End,
        // and scroll + sub-menu + live preview + ← Back restores scrollTop and entry point cleanly
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: 1280,
            height: 800,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await navigateAndInject(`http://musicbrainz.org:${port}/mb-release`);

        await evaluate(`(() => {
            const spacer = document.createElement('div');
            spacer.style.height = '3000px';
            document.body.appendChild(spacer);
            window.scrollTo(0, 0);
            window.__invokeGmMenu('Open Command Palette');
        })()`);
        await evaluate('new Promise((r) => setTimeout(r, 40))');

        const sendCdpKey = async (key, windowsVirtualKeyCode) => {
            await cdp.send('Input.dispatchKeyEvent', {
                type: 'rawKeyDown',
                key,
                code: key,
                windowsVirtualKeyCode,
            });
            await cdp.send('Input.dispatchKeyEvent', {
                type: 'keyUp',
                key,
                code: key,
                windowsVirtualKeyCode,
            });
            await evaluate('new Promise((r) => setTimeout(r, 25))');
        };

        const getPaletteNavSnapshot = () =>
            evaluate(`(() => {
                const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
                const items = [...osr.querySelectorAll('#palette-list .bt-palette-item')];
                const activeIdx = items.findIndex((el) => el.classList.contains('bt-palette-item-active'));
                return {
                    scrollY: window.scrollY,
                    count: items.length,
                    activeIdx,
                    activeElId: osr.activeElement ? osr.activeElement.id : null,
                };
            })()`);

        const snapStart = await getPaletteNavSnapshot();
        assert.equal(snapStart.scrollY, 0);
        assert.equal(snapStart.activeIdx, 0);

        await sendCdpKey('PageDown', 34);
        const snapAfterPgDn = await getPaletteNavSnapshot();
        assert.equal(snapAfterPgDn.scrollY, 0, 'PageDown inside Command Palette must NOT scroll the host page');
        assert.ok(snapAfterPgDn.activeIdx > 0, 'PageDown must advance active palette item');

        await sendCdpKey('End', 35);
        const snapAfterEnd = await getPaletteNavSnapshot();
        assert.equal(snapAfterEnd.scrollY, 0, 'End inside empty Command Palette search must NOT scroll the host page');
        assert.equal(snapAfterEnd.activeIdx, snapAfterEnd.count - 1);

        await sendCdpKey('PageUp', 33);
        const snapAfterPgUp = await getPaletteNavSnapshot();
        assert.equal(snapAfterPgUp.scrollY, 0, 'PageUp inside Command Palette must NOT scroll the host page');
        assert.ok(snapAfterPgUp.activeIdx < snapAfterEnd.count - 1);

        await sendCdpKey('Home', 36);
        const snapAfterHome = await getPaletteNavSnapshot();
        assert.equal(snapAfterHome.scrollY, 0, 'Home inside empty Command Palette search must NOT scroll the host page');
        assert.equal(snapAfterHome.activeIdx, 0);

        // Non-empty "settings:" preserves plain Home for text cursor (selectionStart -> 0) without scrolling host page
        await evaluate(`(() => {
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const searchEl = osr.getElementById('palette-search');
            searchEl.focus();
            searchEl.value = 'settings:';
            searchEl.dispatchEvent(new Event('input', { bubbles: true }));
            searchEl.setSelectionRange(searchEl.value.length, searchEl.value.length);
        })()`);
        await evaluate('new Promise((r) => setTimeout(r, 20))');
        await sendCdpKey('ArrowDown', 40);
        await sendCdpKey('Home', 36);
        const caretAfterHome = await evaluate(`(() => {
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const searchEl = osr.getElementById('palette-search');
            const items = [...osr.querySelectorAll('#palette-list .bt-palette-item')];
            const activeIdx = items.findIndex((el) => el.classList.contains('bt-palette-item-active'));
            const settingsChipActive = osr.querySelector('#palette-chips [data-chip-scope="settings"]')?.classList.contains('bt-palette-chip-active');
            return {
                scrollY: window.scrollY,
                selectionStart: searchEl.selectionStart,
                activeIdx,
                settingsChipActive,
            };
        })()`);
        assert.equal(caretAfterHome.scrollY, 0);
        assert.equal(caretAfterHome.settingsChipActive, true);
        assert.equal(caretAfterHome.selectionStart, 0, 'Plain Home with non-empty input must move caret to start');
        assert.equal(caretAfterHome.activeIdx, 1, 'Plain Home with non-empty input must NOT hijack list selection index');

        // Scroll list manually on desktop, open sub-view via mouse, live-preview Vertical, and ← Back
        const desktopSubRestore = await evaluate(`(async () => {
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const list = osr.getElementById('palette-list');
            const chips = osr.getElementById('palette-chips');
            chips.querySelector('[data-chip-scope="settings"]').click();
            await new Promise((r) => setTimeout(r, 20));
            const orientBtn = list.querySelector('[data-command-id="sub-dock-orientation"]');
            orientBtn.scrollIntoView({ block: 'center' });
            const beforeEnterScroll = list.scrollTop;
            list.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true, composed: true }));
            orientBtn.click();
            await new Promise((r) => setTimeout(r, 20));

            const vertBtn = list.querySelector('[data-command-id="set-orientation:vertical"]');
            list.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true, composed: true }));
            vertBtn.click();
            await new Promise((r) => setTimeout(r, 20));

            const activeFocusedInput = osr.activeElement?.id || null;
            const vertBadgeAfterClick = list.querySelector('[data-command-id="set-orientation:vertical"] .bt-badge')?.textContent || null;

            list.querySelector('[data-command-id="sub-back"]').click();
            await new Promise((r) => setTimeout(r, 20));

            return {
                beforeEnterScroll,
                restoredScrollTop: list.scrollTop,
                restoredActiveCmd: list.querySelector('.bt-palette-item-active')?.dataset?.commandId || null,
                restoredChipScope: chips.querySelector('.bt-palette-chip-active')?.dataset?.chipScope || null,
                activeFocusedInput,
                vertBadgeAfterClick,
            };
        })()`);

        assert.equal(desktopSubRestore.vertBadgeAfterClick, 'Active');
        assert.equal(desktopSubRestore.activeFocusedInput, 'palette-search');
        assert.equal(desktopSubRestore.restoredActiveCmd, 'sub-dock-orientation');
        assert.equal(desktopSubRestore.restoredChipScope, 'settings');
        assert.ok(desktopSubRestore.beforeEnterScroll > 0, `Expected non-zero scrollTop before entering sub-menu, got ${desktopSubRestore.beforeEnterScroll}`);
        assert.ok(
            Math.abs(desktopSubRestore.restoredScrollTop - desktopSubRestore.beforeEnterScroll) <= 2,
            `Expected scrollTop ~${desktopSubRestore.beforeEnterScroll}, got ${desktopSubRestore.restoredScrollTop}`
        );
    } finally {
        await cdp.close();
        await new Promise((resolve) => server.close(resolve));
    }
});

test('Chrome E2E: inputs disable autocomplete with proper IDL reflection and do not persist palette search to Chrome Web Data', async (t) => {
    if (!fs.existsSync(CHROME_PATH)) {
        t.skip(`Chrome binary not found at ${CHROME_PATH}`);
        return;
    }

    const inlinedUserscript = buildInlinedUserscript();
    const { server, port } = await createTestServer();
    const cdp = await launchHeadlessChrome();
    let chromeClosed = false;

    try {
        const { evaluate, navigateAndInject } = await createSessionHelpers(cdp, inlinedUserscript);
        await navigateAndInject(`http://musicbrainz.org:${port}/mb-release`);

        // 1. Verify live DOM attributes and IDL reflection across technical, prose, and form controls
        const attrSnapshot = await evaluate(`(() => {
            window.__invokeGmMenu('Open Bookmarklet Manager');
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            if (!osr) return null;
            osr.querySelector('[data-action="add-folder"]')?.click();

            const inspect = (el) => {
                if (!el) return null;
                return {
                    tag: el.tagName,
                    autocompleteAttr: el.getAttribute('autocomplete'),
                    autocompleteIdl: el.autocomplete,
                    autocorrectAttr: el.getAttribute('autocorrect'),
                    autocorrectIdl: el.autocorrect,
                    autocapitalizeAttr: el.getAttribute('autocapitalize'),
                    autocapitalizeIdl: el.autocapitalize,
                    spellcheckAttr: el.getAttribute('spellcheck'),
                    spellcheckIdl: el.spellcheck,
                };
            };

            return {
                paletteSearch: inspect(osr.getElementById('palette-search')),
                mgrSearch: inspect(osr.getElementById('mgr-search')),
                inlineEdit: inspect(osr.querySelector('.bt-inline-edit-input')),
                editorForm: inspect(osr.getElementById('editor-form')),
                edName: inspect(osr.getElementById('ed-name')),
                edLabel: inspect(osr.getElementById('ed-label')),
                edDesc: inspect(osr.getElementById('ed-desc')),
                edMatch: inspect(osr.getElementById('ed-match')),
                edCode: inspect(osr.getElementById('ed-code')),
                exportPreview: inspect(osr.getElementById('export-preview')),
                importText: inspect(osr.getElementById('import-text')),
            };
        })()`);

        assert.ok(attrSnapshot, 'Expected overlay shadow root to mount');
        for (const key of ['paletteSearch', 'mgrSearch', 'edMatch', 'edCode', 'exportPreview', 'importText']) {
            const info = attrSnapshot[key];
            assert.ok(info, `Expected ${key} element`);
            assert.equal(info.autocompleteAttr, 'off', `${key} autocomplete attr`);
            assert.equal(info.autocompleteIdl, 'off', `${key} autocomplete IDL`);
            assert.equal(info.autocorrectAttr, 'off', `${key} autocorrect attr`);
            assert.equal(info.autocorrectIdl, false, `${key} autocorrect IDL`);
            assert.equal(info.autocapitalizeAttr, 'none', `${key} autocapitalize attr`);
            assert.equal(info.autocapitalizeIdl, 'none', `${key} autocapitalize IDL`);
            assert.equal(info.spellcheckAttr, 'false', `${key} spellcheck attr`);
            assert.equal(info.spellcheckIdl, false, `${key} spellcheck IDL`);
        }

        for (const key of ['editorForm', 'edName', 'edLabel', 'edDesc', 'inlineEdit']) {
            const info = attrSnapshot[key];
            assert.ok(info, `Expected ${key} element`);
            assert.equal(info.autocompleteAttr, 'off', `${key} autocomplete attr`);
            assert.equal(info.autocompleteIdl, 'off', `${key} autocomplete IDL`);
            assert.equal(info.autocorrectAttr, null, `${key} must not set autocorrect="off"`);
            assert.equal(info.autocapitalizeAttr, null, `${key} must not set autocapitalize="none"`);
            assert.equal(info.spellcheckAttr, null, `${key} must not set spellcheck="false"`);
            assert.equal(info.spellcheckIdl, true, `${key} must keep spellcheck IDL enabled`);
        }

        // 2. Real user typing in #palette-search + close + SPA pushState must NOT persist to Chrome's Web Data
        await evaluate(`(() => {
            window.__invokeGmMenu('Open Command Palette');
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            osr.getElementById('palette-search').focus();
        })()`);
        await evaluate('new Promise((r) => setTimeout(r, 40))');

        const probeQuery = 'waybackprobe';
        await cdp.send('Input.insertText', { text: probeQuery });
        await evaluate('new Promise((r) => setTimeout(r, 30))');

        const typedValue = await evaluate(`(() => {
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            return osr.getElementById('palette-search').value;
        })()`);
        assert.equal(typedValue, probeQuery, 'Expected CDP Input.insertText to populate #palette-search');

        // Close via Escape and trigger SPA pushState navigation (same trigger that persists unowned inputs without autocomplete="off")
        await cdp.send('Input.dispatchKeyEvent', {
            type: 'rawKeyDown',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
        });
        await cdp.send('Input.dispatchKeyEvent', {
            type: 'keyUp',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
        });
        await evaluate('new Promise((r) => setTimeout(r, 30))');

        const afterClose = await evaluate(`(() => {
            const osr = document.getElementById('userjs-bt-overlay-host')?.shadowRoot;
            const search = osr.getElementById('palette-search');
            const hidden = osr.getElementById('palette-backdrop').classList.contains('hidden');
            history.pushState({}, '', '/mb-release?after-palette=1');
            return { value: search.value, hidden };
        })()`);
        assert.equal(afterClose.hidden, true, 'Escape must close Command Palette');
        assert.equal(afterClose.value, '', 'Closing Command Palette must clear #palette-search');

        await evaluate('new Promise((r) => setTimeout(r, 250))');

        // Gracefully shut down Chrome so SQLite flushes Default/Web Data, then inspect autofill table
        await cdp.close({ removeUserDataDir: false, graceful: true });
        chromeClosed = true;

        const webDataPath = path.join(cdp.userDataDir, 'Default', 'Web Data');
        assert.equal(fs.existsSync(webDataPath), true, 'Expected Chrome Default/Web Data SQLite file to exist');

        const pyInspect = [
            'import json, sqlite3, sys',
            'conn = sqlite3.connect(sys.argv[1])',
            'cur = conn.cursor()',
            'rows = cur.execute("SELECT name, value FROM autofill WHERE name = ? OR value = ?", ("palette-search", sys.argv[2])).fetchall()',
            'conn.close()',
            'print(json.dumps(rows))',
        ].join('; ');
        const rowsJson = execFileSync('python', ['-c', pyInspect, webDataPath, probeQuery], {
            encoding: 'utf8',
        }).trim();
        const persistedRows = JSON.parse(rowsJson);
        assert.deepEqual(
            persistedRows,
            [],
            `Expected 0 autofill rows persisted for #palette-search, got ${rowsJson}`
        );
    } finally {
        if (!chromeClosed) {
            await cdp.close({ removeUserDataDir: true });
        } else {
            try {
                fs.rmSync(cdp.userDataDir, { recursive: true, force: true });
            } catch {}
        }
        await new Promise((resolve) => server.close(resolve));
    }
});
