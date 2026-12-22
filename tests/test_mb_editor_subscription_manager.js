'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'src', 'MusicBrainz Editor Subscription Manager.user.js');
const SCRIPT_SOURCE = fs.readFileSync(SCRIPT_PATH, 'utf8');

// Minimal HTML parser & DOM implementation sufficient for running the real userscript offline.
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function decodeHtml(str) {
    return String(str)
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

function parseAttrs(raw) {
    const attrs = {};
    const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
        const name = m[1].toLowerCase();
        const val = m[2] ?? m[3] ?? m[4] ?? '';
        attrs[name] = decodeHtml(val);
    }
    return attrs;
}

class MockClassList {
    constructor(el) {
        this._el = el;
    }
    _get() {
        return (this._el._attrs.class || '').split(/\s+/).filter(Boolean);
    }
    _set(list) {
        if (list.length) this._el._attrs.class = list.join(' ');
        else delete this._el._attrs.class;
    }
    add(...cls) {
        const set = new Set(this._get());
        cls.forEach(c => { if (c) set.add(c); });
        this._set([...set]);
    }
    remove(...cls) {
        const rm = new Set(cls);
        this._set(this._get().filter(c => !rm.has(c)));
    }
    contains(c) {
        return this._get().includes(c);
    }
}

function matchSimpleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rest = sel.trim();
    if (!rest) return false;

    const negations = [];
    rest = rest.replace(/:not\(([^)]+)\)/g, (_, inner) => {
        negations.push(inner.trim());
        return '';
    });
    for (const neg of negations) {
        if (matchSimpleSelector(el, neg)) return false;
    }

    // Handle attributes
    const attrRe = /\[([^\]=*^$]+)(?:([*^$]?=)(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]/g;
    let m;
    while ((m = attrRe.exec(rest)) !== null) {
        const name = m[1].toLowerCase();
        const op = m[2];
        const expected = m[3] ?? m[4] ?? m[5] ?? '';
        const actual = el.getAttribute(name);
        if (actual === null) return false;
        if (op === '=' && actual !== expected) return false;
        if (op === '*=' && !actual.includes(expected)) return false;
        if (op === '^=' && !actual.startsWith(expected)) return false;
        if (op === '$=' && !actual.endsWith(expected)) return false;
    }
    rest = rest.replace(attrRe, '');

    // Handle IDs
    const idRe = /#([a-zA-Z0-9_-]+)/g;
    while ((m = idRe.exec(rest)) !== null) {
        if (el.getAttribute('id') !== m[1]) return false;
    }
    rest = rest.replace(idRe, '');

    // Handle classes
    const clsRe = /\.([a-zA-Z0-9_-]+)/g;
    while ((m = clsRe.exec(rest)) !== null) {
        if (!el.classList.contains(m[1])) return false;
    }
    rest = rest.replace(clsRe, '');

    // Handle tag
    const tag = rest.trim().toLowerCase();
    if (tag && tag !== '*' && el.tagName.toLowerCase() !== tag) return false;

    return true;
}

function tokenizeSelector(selector) {
    const tokens = [];
    const re = /\s*([>+])\s*|\s+|([^\s>+]+)/g;
    let buf = '';
    let i = 0;
    let inBracket = false;
    let inParen = false;
    let inQuote = null;
    const rawParts = [];

    while (i < selector.length) {
        const ch = selector[i];
        if (inQuote) {
            buf += ch;
            if (ch === inQuote) inQuote = null;
        } else if (ch === '"' || ch === "'") {
            inQuote = ch;
            buf += ch;
        } else if (ch === '[') {
            inBracket = true;
            buf += ch;
        } else if (ch === ']') {
            inBracket = false;
            buf += ch;
        } else if (ch === '(') {
            inParen = true;
            buf += ch;
        } else if (ch === ')') {
            inParen = false;
            buf += ch;
        } else if (!inBracket && !inParen && (ch === '>' || ch === '+')) {
            if (buf.trim()) rawParts.push(buf.trim());
            rawParts.push(ch);
            buf = '';
        } else if (!inBracket && !inParen && /\s/.test(ch)) {
            if (buf.trim()) {
                rawParts.push(buf.trim());
                buf = '';
            }
            if (rawParts.length && rawParts[rawParts.length - 1] !== ' ' && rawParts[rawParts.length - 1] !== '>' && rawParts[rawParts.length - 1] !== '+') {
                rawParts.push(' ');
            }
        } else {
            buf += ch;
        }
        i++;
    }
    if (buf.trim()) rawParts.push(buf.trim());
    while (rawParts.length && rawParts[rawParts.length - 1] === ' ') rawParts.pop();
    while (rawParts.length && rawParts[0] === ' ') rawParts.shift();

    // Remove redundant spaces around '>' and '+'
    for (let j = 0; j < rawParts.length; j++) {
        const p = rawParts[j];
        if (p === ' ' && (rawParts[j - 1] === '>' || rawParts[j - 1] === '+' || rawParts[j + 1] === '>' || rawParts[j + 1] === '+')) {
            continue;
        }
        tokens.push(p);
    }
    void re;
    return tokens;
}

function splitSelectors(selector) {
    const parts = [];
    let buf = '';
    let inBracket = false;
    let inParen = false;
    let inQuote = null;
    for (const ch of selector) {
        if (inQuote) {
            buf += ch;
            if (ch === inQuote) inQuote = null;
        } else if (ch === '"' || ch === "'") {
            inQuote = ch;
            buf += ch;
        } else if (ch === '[') {
            inBracket = true;
            buf += ch;
        } else if (ch === ']') {
            inBracket = false;
            buf += ch;
        } else if (ch === '(') {
            inParen = true;
            buf += ch;
        } else if (ch === ')') {
            inParen = false;
            buf += ch;
        } else if (!inBracket && !inParen && ch === ',') {
            parts.push(buf.trim());
            buf = '';
        } else {
            buf += ch;
        }
    }
    if (buf.trim()) parts.push(buf.trim());
    return parts;
}

function matchesTokens(el, tokens, idx = tokens.length - 1) {
    if (!el || el.nodeType !== 1) return false;
    if (!matchSimpleSelector(el, tokens[idx])) return false;
    if (idx === 0) return true;
    const comb = tokens[idx - 1];
    if (comb === '>') {
        return matchesTokens(el.parentNode, tokens, idx - 2);
    }
    if (comb === '+') {
        const prev = el.previousElementSibling;
        return prev ? matchesTokens(prev, tokens, idx - 2) : false;
    }
    if (comb === ' ') {
        let p = el.parentNode;
        while (p && p.nodeType === 1) {
            if (matchesTokens(p, tokens, idx - 2)) return true;
            p = p.parentNode;
        }
        return false;
    }
    return false;
}

class MockNode {
    constructor(nodeType) {
        this.nodeType = nodeType;
        this.parentNode = null;
        this.childNodes = [];
    }
    appendChild(child) {
        if (child.nodeType === 11) {
            for (const c of [...child.childNodes]) this.appendChild(c);
            return child;
        }
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
    }
    removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) {
            this.childNodes.splice(idx, 1);
            child.parentNode = null;
        }
        return child;
    }
    append(...items) {
        for (const item of items) {
            if (item == null) continue;
            if (typeof item === 'string' || typeof item === 'number') {
                this.appendChild(new MockText(String(item)));
            } else {
                this.appendChild(item);
            }
        }
    }
    replaceChildren(...items) {
        for (const c of [...this.childNodes]) this.removeChild(c);
        this.append(...items);
    }
    remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
    }
    get lastChild() {
        return this.childNodes[this.childNodes.length - 1] || null;
    }
    get previousElementSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        for (let i = siblings.indexOf(this) - 1; i >= 0; i--) {
            if (siblings[i].nodeType === 1) return siblings[i];
        }
        return null;
    }
    get nextElementSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        for (let i = siblings.indexOf(this) + 1; i < siblings.length; i++) {
            if (siblings[i].nodeType === 1) return siblings[i];
        }
        return null;
    }
}

class MockText extends MockNode {
    constructor(data) {
        super(3);
        this.data = data;
    }
    get textContent() {
        return this.data;
    }
    set textContent(v) {
        this.data = String(v);
    }
    cloneNode() {
        return new MockText(this.data);
    }
}

class MockFragment extends MockNode {
    constructor() {
        super(11);
    }
}

class MockElement extends MockNode {
    constructor(tagName) {
        super(1);
        this.tagName = tagName.toUpperCase();
        this._attrs = {};
        this.style = { cssText: '', display: '' };
        this.classList = new MockClassList(this);
        this.listeners = {};
        this.onclick = null;
        this.onchange = null;
        this.oninput = null;
        this.disabled = false;
        this.checked = false;
        this.dataset = new Proxy({}, {
            get: (_, prop) => {
                const attr = 'data-' + String(prop).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
                return this._attrs[attr];
            },
            set: (_, prop, val) => {
                const attr = 'data-' + String(prop).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
                this._attrs[attr] = String(val);
                return true;
            }
        });
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v); }
    get className() { return this._attrs.class || ''; }
    set className(v) { this._attrs.class = String(v); }
    get href() { return this._attrs.href || ''; }
    set href(v) { this._attrs.href = String(v); }
    get value() { return this._attrs.value ?? ''; }
    set value(v) { this._attrs.value = String(v); }
    get colSpan() { return this._attrs.colspan || 1; }
    set colSpan(v) { this._attrs.colspan = String(v); }
    get type() { return this._attrs.type || ''; }
    set type(v) { this._attrs.type = String(v); }
    getAttribute(name) {
        const key = name.toLowerCase();
        return Object.prototype.hasOwnProperty.call(this._attrs, key) ? this._attrs[key] : null;
    }
    setAttribute(name, val) {
        this._attrs[name.toLowerCase()] = String(val);
    }
    get textContent() {
        return this.childNodes.map(c => c.textContent).join('');
    }
    set textContent(v) {
        this.replaceChildren(new MockText(String(v)));
    }
    cloneNode(deep = false) {
        const clone = new MockElement(this.tagName);
        clone._attrs = { ...this._attrs };
        clone.style = { ...this.style };
        if (deep) {
            for (const c of this.childNodes) {
                clone.appendChild(c.cloneNode(true));
            }
        }
        return clone;
    }
    matches(selector) {
        return splitSelectors(selector).some(s => matchesTokens(this, tokenizeSelector(s)));
    }
    closest(selector) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
            if (cur.matches(selector)) return cur;
            cur = cur.parentNode;
        }
        return null;
    }
    querySelectorAll(selector) {
        const groups = splitSelectors(selector).map(tokenizeSelector);
        const results = [];
        const walk = (node) => {
            for (const c of node.childNodes) {
                if (c.nodeType === 1) {
                    if (groups.some(tokens => matchesTokens(c, tokens))) {
                        results.push(c);
                    }
                    walk(c);
                }
            }
        };
        walk(this);
        return results;
    }
    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }
    addEventListener(type, fn) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(fn);
    }
    click() {
        if (typeof this.onclick === 'function') {
            return this.onclick({ target: this });
        }
        return undefined;
    }
}

class MockDocument extends MockNode {
    constructor() {
        super(9);
        this.documentElement = new MockElement('html');
        this.head = new MockElement('head');
        this.body = new MockElement('body');
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
        this.appendChild(this.documentElement);
    }
    createElement(tag) {
        return new MockElement(tag);
    }
    createDocumentFragment() {
        return new MockFragment();
    }
    getElementById(id) {
        const walk = (node) => {
            for (const c of node.childNodes) {
                if (c.nodeType === 1) {
                    if (c.getAttribute('id') === id) return c;
                    const found = walk(c);
                    if (found) return found;
                }
            }
            return null;
        };
        return walk(this);
    }
    querySelectorAll(selector) {
        return this.documentElement.querySelectorAll(selector);
    }
    querySelector(selector) {
        return this.documentElement.querySelector(selector);
    }
}

function parseHtml(html) {
    const doc = new MockDocument();
    const stack = [doc.body];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(html)) !== null) {
        if (m[1]) {
            const closeTag = m[1].toUpperCase();
            if (closeTag === 'HTML' || closeTag === 'BODY' || closeTag === 'HEAD') continue;
            for (let i = stack.length - 1; i > 0; i--) {
                if (stack[i].tagName === closeTag) {
                    stack.length = i;
                    break;
                }
            }
        } else if (m[2]) {
            const tag = m[2].toLowerCase();
            if (tag === 'html' || tag === 'body' || tag === 'head' || tag === '!doctype') continue;
            const attrs = parseAttrs(m[3] || '');
            const el = new MockElement(tag);
            for (const [k, v] of Object.entries(attrs)) {
                el.setAttribute(k, v);
            }
            stack[stack.length - 1].appendChild(el);
            if (!m[4] && !VOID_TAGS.has(tag)) {
                stack.push(el);
            }
        } else if (m[5]) {
            const text = decodeHtml(m[5]);
            if (text) stack[stack.length - 1].appendChild(new MockText(text));
        }
    }
    return doc;
}

class MockDOMParser {
    parseFromString(html) {
        return parseHtml(html);
    }
}

function cloneJson(val) {
    return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function buildSubscriptionPageHtml({ totalEditors = 0, rows = [], includeForm = true, noSubs = false, heading = 'Editor subscriptions', summaryText = null }) {
    let summaryHtml = '';
    if (totalEditors > 0 || summaryText !== null) {
        const text = summaryText !== null ? summaryText : `${totalEditors} ${totalEditors === 1 ? 'editor' : 'editors'}`;
        summaryHtml = `<p>chaban is subscribed to:</p><ul><li>${text}</li></ul>`;
    }
    const trs = rows.map(r => `<tr><td><input type="checkbox" name="id" value="${r.id}"></td><td><a href="/user/${encodeURIComponent(r.name)}"><bdi>${r.name}</bdi></a></td></tr>`).join('');
    const tableHtml = rows.length ? `<table class="tbl"><thead><tr><th></th><th>Name</th></tr></thead><tbody>${trs}</tbody></table>` : '';
    const bodyHtml = noSubs
        ? '<p>No subscriptions.</p>'
        : (includeForm && tableHtml ? `<form action="/account/subscriptions/editor/remove?returnto=%2Fuser%2Fchaban%2Fsubscriptions%2Feditor" method="post">${tableHtml}</form>` : tableHtml);

    return `<div id="page"><h1>chaban</h1><h2>${heading}</h2>${summaryHtml}${bodyHtml}</div>`;
}

function buildProfileHtml({ name, id = 1, subState = 'none', userType = 'Normal user', deleted = false, totalEdits = 0, accepted = 0, rejected = 0 }) {
    const subLink = subState === 'subscribed'
        ? `<a href="/account/subscriptions/editor/remove?id=${id}">unsubscribe</a>`
        : subState === 'unsubscribed'
            ? `<a href="/account/subscriptions/editor/add?id=${id}">subscribe</a>`
            : '';
    const deletedMsg = deleted ? '<p>This user has been deleted.</p>' : '';
    return `
        <div id="page">
            <h1><a href="/user/${encodeURIComponent(name)}"><bdi>${name}</bdi></a></h1>
            ${subLink}
            ${deletedMsg}
            <table class="profileinfo">
                <tr><th>User type:</th><td>${userType}</td></tr>
                <tr><th>Member since:</th><td>2024-01-01 00:00 UTC</td></tr>
            </table>
            <table class="statistics">
                <thead><tr><th>Edits</th></tr></thead>
                <tbody>
                    <tr><th>Total</th><td>${totalEdits}</td></tr>
                    <tr><th>Accepted</th><td>${accepted}</td></tr>
                    <tr><th>Voted down</th><td>${rejected}</td></tr>
                </tbody>
            </table>
        </div>
    `;
}

function buildEditSearchHtml(username) {
    if (!username) {
        return '<div id="page"><h1>Search for edits</h1><p>No edits found.</p></div>';
    }
    return `
        <div id="page">
            <h1>Search for edits</h1>
            <div class="edit-list">
                <div class="edit-header">
                    <p class="subheader">Edit by <a href="/user/${encodeURIComponent(username)}"><bdi>${username}</bdi></a></p>
                </div>
            </div>
        </div>
    `;
}

async function flushAsync(turns = 30) {
    for (let i = 0; i < turns; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
}

async function waitFor(predicate, timeoutMs = 1000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for condition');
}

async function mountScript({
    initialCache = {},
    initialSettings = { showVisited: false },
    handler = () => ({ status: 404 }),
    pageHtml = '<div id="page"><div class="tabs"><a href="/account/edit">Edit profile</a></div><h2>Editor subscriptions</h2></div>',
    pathname = '/user/chaban/subscriptions/editor',
    unsafeWindow = { __MB__: { $c: { user: { id: 561161, name: 'chaban' } } } },
    autoOpen = true,
    initialNow = Date.now()
}) {
    let virtualNow = initialNow;
    const sleepCalls = [];
    const requestLog = [];
    const progressLog = [];

    class FakeDate extends Date {
        constructor(...args) {
            if (args.length === 0) super(virtualNow);
            else super(...args);
        }
        static now() {
            return virtualNow;
        }
    }

    const fakeMath = Object.create(Math);
    fakeMath.random = () => 0;

    const fakeSetTimeout = (fn, ms = 0) => {
        const delay = Number(ms) || 0;
        sleepCalls.push(delay);
        if (delay > 0) virtualNow += delay;
        return setImmediate(fn);
    };
    const fakeClearTimeout = (id) => clearImmediate(id);

    const store = {
        'UserJS.MusicBrainz.EditorSubscriptionManager.Cache': cloneJson(initialCache),
        'UserJS.MusicBrainz.EditorSubscriptionManager.Settings': cloneJson(initialSettings)
    };
    const requests = [];
    const alerts = [];
    const errors = [];
    let reloadCount = 0;
    const setValueCalls = [];

    const doc = parseHtml(pageHtml);
    const location = {
        pathname,
        origin: 'https://musicbrainz.org',
        href: `https://musicbrainz.org${pathname}`,
        reload: () => { reloadCount++; }
    };

    const GM = {
        info: { script: { name: 'MusicBrainz: Editor Subscription Manager' } },
        addStyle: () => {},
        getValue: async (key, fallback) => {
            if (!(key in store)) return fallback;
            return cloneJson(store[key]);
        },
        setValue: async (key, val) => {
            setValueCalls.push({ key, val: cloneJson(val) });
            store[key] = cloneJson(val);
        },
        deleteValue: async (key) => {
            delete store[key];
        },
        xmlHttpRequest: (opts) => {
            const dispatchTime = virtualNow;
            requests.push(opts.url);
            requestLog.push({ url: opts.url, time: dispatchTime });
            const progText = doc.getElementById('esm-progress')?.textContent;
            if (progText) progressLog.push(progText);
            Promise.resolve()
                .then(() => handler(opts, { time: dispatchTime }))
                .then(res => {
                    if (res?.networkError) {
                        if (opts.onerror) opts.onerror(new Error('Network error'));
                        return;
                    }
                    opts.onload({
                        status: res.status ?? 200,
                        finalUrl: res.finalUrl ?? opts.url,
                        responseText: res.responseText ?? '',
                        responseHeaders: res.responseHeaders ?? ''
                    });
                })
                .catch(err => {
                    if (opts.onerror) opts.onerror(err);
                });
        }
    };

    const localStorageMap = new Map();
    const context = {
        document: doc,
        location,
        URL,
        DOMParser: MockDOMParser,
        Date: FakeDate,
        Math: fakeMath,
        GM,
        localStorage: {
            getItem: k => localStorageMap.get(k) ?? null,
            setItem: (k, v) => localStorageMap.set(k, String(v)),
            removeItem: k => localStorageMap.delete(k)
        },
        alert: msg => alerts.push(msg),
        confirm: () => true,
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        console: {
            log: () => {},
            info: () => {},
            warn: () => {},
            error: (...args) => errors.push(args)
        }
    };
    if (unsafeWindow !== null) {
        context.unsafeWindow = unsafeWindow;
    }

    vm.runInNewContext(SCRIPT_SOURCE, context, { filename: SCRIPT_PATH });
    await flushAsync();

    // Open manager UI when requested
    if (autoOpen) {
        const openBtn = doc.getElementById('esm-btn-open');
        assert.ok(openBtn, 'Expected Manage Subscriptions button');
        openBtn.click();
        await flushAsync();
    }

    const getCache = () => cloneJson(store['UserJS.MusicBrainz.EditorSubscriptionManager.Cache'] || {});
    const runAction = async (buttonId) => {
        const btn = doc.getElementById(buttonId);
        assert.ok(btn, `Expected button #${buttonId}`);
        btn.click();
        await waitFor(() => {
            const progress = doc.getElementById('esm-progress');
            return !progress || progress.style.display === 'none';
        });
        await flushAsync();
    };

    return {
        doc,
        requests,
        requestLog,
        sleepCalls,
        progressLog,
        alerts,
        errors,
        setValueCalls,
        getCache,
        getNow: () => virtualNow,
        getReloadCount: () => reloadCount,
        runAction,
        runScan: () => runAction('esm-refresh-new'),
        runRefresh: () => runAction('esm-refresh-all')
    };
}

test('1. invalid subscription responses abort scan without wiping cached subscriptions', async () => {
    const now = Date.now();
    const baseCache = {
        '101': { id: '101', name: 'Alice', isSubscribed: true, isDeleted: false, isSpammer: false, lastUpdated: now }
    };

    const badResponses = [
        {
            name: 'login redirect (200)',
            res: { status: 200, finalUrl: 'https://musicbrainz.org/login?returnto=...', responseText: '<html><title>Sign in</title></html>' }
        },
        {
            name: 'logged-out public page (no form)',
            res: { status: 200, responseText: buildSubscriptionPageHtml({ totalEditors: 1, rows: [{ id: '101', name: 'Alice' }], includeForm: false }) }
        },
        {
            name: 'HTTP 404',
            res: { status: 404, responseText: '' }
        },
        {
            name: 'empty rows when summary says editors exist',
            res: { status: 200, responseText: buildSubscriptionPageHtml({ totalEditors: 5, rows: [], includeForm: true }) }
        }
    ];

    for (const tc of badResponses) {
        const env = await mountScript({
            initialCache: baseCache,
            handler: (opts) => {
                assert.match(opts.url, /^https:\/\/musicbrainz\.org\/user\/chaban\/subscriptions\/editor\?page=1$/);
                return tc.res;
            }
        });

        await env.runScan();
        assert.equal(env.alerts.length, 1, `${tc.name}: should alert`);
        assert.equal(env.getReloadCount(), 0, `${tc.name}: should not force reload`);
        assert.equal(env.getCache()['101'].isSubscribed, true, `${tc.name}: should preserve isSubscribed`);
        assert.equal(env.getCache()['101'].isLost, undefined, `${tc.name}: should not mark lost`);
        assert.equal(env.requests.length, 1, `${tc.name}: should not run lost_check requests`);
        assert.equal(env.doc.getElementById('esm-refresh-new').disabled, false, `${tc.name}: buttons should be re-enabled`);
    }
});

test('2. smart scan restores isSubscribed=true and persists even when queue is empty', async () => {
    const now = Date.now();
    const env = await mountScript({
        initialCache: {
            '101': { id: '101', name: 'Alice', isSubscribed: false, isLost: true, isDeleted: false, isSpammer: false, lastUpdated: now }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ totalEditors: 1, rows: [{ id: '101', name: 'Alice' }] }) };
            }
            throw new Error(`Unexpected request: ${opts.url}`);
        }
    });

    await env.runScan();
    assert.equal(env.alerts.length, 0);
    assert.equal(env.requests.length, 1, 'Queue should be empty for fresh entry');
    assert.equal(env.getCache()['101'].isSubscribed, true);
    assert.equal(env.getCache()['101'].isLost, false);
    assert.ok(env.setValueCalls.some(c => c.key.endsWith('.Cache')), 'Cache must be persisted via GM.setValue');
});

test('3. lost_check respects tri-state subscription links', async () => {
    const now = Date.now();
    const env = await mountScript({
        initialCache: {
            '1': { id: '1', name: 'StillSub', isSubscribed: true, lastUpdated: now },
            '2': { id: '2', name: 'LoggedOut', isSubscribed: true, lastUpdated: now },
            '3': { id: '3', name: 'ActuallyUnsub', isSubscribed: true, lastUpdated: now }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.endsWith('/user/StillSub')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'StillSub', id: '1', subState: 'subscribed' }) };
            }
            if (opts.url.endsWith('/user/LoggedOut')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'LoggedOut', id: '2', subState: 'none' }) };
            }
            if (opts.url.endsWith('/user/ActuallyUnsub')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'ActuallyUnsub', id: '3', subState: 'unsubscribed' }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const cache = env.getCache();
    assert.equal(cache['1'].isSubscribed, true);
    assert.equal(cache['1'].isLost, false);
    assert.equal(cache['2'].isSubscribed, true);
    assert.equal(cache['2'].isLost, true);
    assert.equal(cache['3'].isSubscribed, false);
    assert.equal(cache['3'].isLost, false);
});

test('4. soft-deleted editor with 0 edits resolves Deleted Editor #<id> and stores aka', async () => {
    const env = await mountScript({
        initialSettings: { showVisited: true },
        initialCache: {
            '12345': {
                id: '12345',
                name: 'OldName',
                isSubscribed: false,
                isDeleted: false,
                userType: 'Beginner',
                restrictions: 'Editing disabled',
                error: 'Page 404',
                reason: 'update_visited',
                lastUpdated: 0
            }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.endsWith('/user/OldName')) {
                return { status: 404 };
            }
            if (opts.url.endsWith('/user/Deleted%20Editor%20%2312345')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'Deleted Editor #12345', deleted: true, userType: 'Deleted user' }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const item = env.getCache()['12345'];
    assert.equal(item.name, 'Deleted Editor #12345');
    assert.deepEqual(item.previousNames, ['OldName']);
    assert.equal(item.isDeleted, true);
    assert.equal(item.userType, 'Deleted user');
    assert.equal(item.restrictions, undefined);
    assert.equal(item.error, undefined);
    assert.equal(item.reason, undefined);
});

test('5. hard-deleted editor (Ale_Mendonca 2840549) gets Deleted Editor #<id>, aka, and no duplicate aka or double fetch on refresh', async () => {
    const env = await mountScript({
        initialSettings: { showVisited: true },
        initialCache: {
            '2840549': {
                id: '2840549',
                name: 'Ale_Mendonca',
                isSubscribed: false,
                isDeleted: true,
                error: 'Page 404',
                reason: 'update_visited',
                lastUpdated: Date.now()
            }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.includes('/search/edits')) {
                return { status: 200, responseText: buildEditSearchHtml(null) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    let item = env.getCache()['2840549'];
    assert.equal(item.name, 'Deleted Editor #2840549');
    assert.deepEqual(item.previousNames, ['Ale_Mendonca']);
    assert.equal(item.isDeleted, true);
    assert.equal(item.isSubscribed, false);
    assert.equal(item.userType, 'Deleted user');
    assert.equal(item.error, undefined);
    assert.equal(item.reason, undefined);

    // Refresh again and ensure no duplicate aka and Deleted Editor #2840549 is only fetched once
    env.requests.length = 0;
    await env.runRefresh();
    item = env.getCache()['2840549'];
    assert.equal(item.name, 'Deleted Editor #2840549');
    assert.deepEqual(item.previousNames, ['Ale_Mendonca']);
    const delFetches = env.requests.filter(u => u.endsWith('/user/Deleted%20Editor%20%232840549'));
    assert.equal(delFetches.length, 1, 'Should not fetch Deleted Editor #<id> twice');
});

test('6. renamed active editor resolves via edit search and stores previous name as aka', async () => {
    const env = await mountScript({
        initialSettings: { showVisited: true },
        initialCache: {
            '999': {
                id: '999',
                name: 'OldActive',
                isSubscribed: false,
                lastUpdated: 0
            }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.endsWith('/user/OldActive')) return { status: 404 };
            if (opts.url.endsWith('/user/Deleted%20Editor%20%23999')) return { status: 404 };
            if (opts.url.includes('/search/edits?conditions.0.field=editor')) {
                return { status: 200, responseText: buildEditSearchHtml('NewActive') };
            }
            if (opts.url.endsWith('/user/NewActive')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'NewActive', id: '999', subState: 'unsubscribed', totalEdits: 0 }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const item = env.getCache()['999'];
    assert.equal(item.name, 'NewActive');
    assert.deepEqual(item.previousNames, ['OldActive']);
    assert.equal(item.isDeleted, false);
    assert.equal(item.error, undefined);
});

test('7. genuinely zero subscriptions succeeds cleanly', async () => {
    const env = await mountScript({
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            throw new Error(`Unexpected request: ${opts.url}`);
        }
    });

    await env.runScan();
    assert.equal(env.alerts.length, 0);
    assert.deepEqual(env.getCache(), {});
});

test('8. singular "1 editor" summary text parses properly', async () => {
    const now = Date.now();
    const env = await mountScript({
        initialCache: {
            '42': { id: '42', name: 'SoloEditor', isSubscribed: true, lastUpdated: now }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 1,
                        summaryText: '1 editor',
                        rows: [{ id: '42', name: 'SoloEditor' }]
                    })
                };
            }
            throw new Error(`Unexpected request: ${opts.url}`);
        }
    });

    await env.runScan();
    assert.equal(env.alerts.length, 0);
    assert.equal(env.getCache()['42'].isSubscribed, true);
});

test('9. authoritative __MB__.$c.user.id prunes cached self even under an older name and keeps different ID with same name', async () => {
    const now = Date.now();
    const env = await mountScript({
        initialCache: {
            '561161': { id: '561161', name: 'old_chaban', isSubscribed: false, lastUpdated: now },
            '999999': { id: '999999', name: 'chaban', isSubscribed: true, lastUpdated: now }
        },
        unsafeWindow: { __MB__: { $c: { user: { id: 561161, name: 'chaban' } } } },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 2,
                        rows: [
                            { id: '561161', name: 'chaban' },
                            { id: '999999', name: 'chaban' }
                        ]
                    })
                };
            }
            throw new Error(`Unexpected request: ${opts.url}`);
        }
    });

    // Already pruned on open
    assert.equal(env.getCache()['561161'], undefined, 'Self ID must be pruned on open');
    assert.ok(env.getCache()['999999'], 'Different ID sharing old/current name must be preserved');
    assert.ok(env.setValueCalls.some(c => c.key.endsWith('.Cache')), 'Prune must persist cache');

    // Scan must not re-add self from subscription list stubs
    await env.runScan();
    assert.equal(env.getCache()['561161'], undefined, 'Self ID must not be re-added on scan');
    assert.equal(env.getCache()['999999'].isSubscribed, true);
});

test('10. explicitly logged-out __MB__.$c.user === null does not fall back to spoofed DOM li.account', async () => {
    const spoofedHtml = `
        <div class="header">
            <ul class="menu">
                <li class="account"><ul><li><a href="/user/chaban">Profile</a></li></ul></li>
            </ul>
        </div>
        <div id="page">
            <div class="tabs"><a href="/account/edit">Edit profile</a></div>
            <h2>Editor subscriptions</h2>
        </div>
    `;
    const env = await mountScript({
        pageHtml: spoofedHtml,
        initialCache: {
            '561161': { id: '561161', name: 'chaban', isSubscribed: false, lastUpdated: Date.now() }
        },
        unsafeWindow: { __MB__: { $c: { user: null } } }
    });

    assert.ok(env.getCache()['561161'], 'Explicit null user must not prune via spoofed DOM link');
});

test('11. scoped header fallback works when __MB__ is absent and ignores non-header/sub-path links', async () => {
    // Valid scoped header link prunes by name fallback when __MB__ is absent
    const validHeaderHtml = `
        <div class="header">
            <ul class="menu">
                <li class="account"><ul><li><a href="/user/chaban">Profile</a></li></ul></li>
            </ul>
        </div>
        <div id="page">
            <div class="tabs"><a href="/account/edit">Edit profile</a></div>
            <h2>Editor subscriptions</h2>
        </div>
    `;
    const envValid = await mountScript({
        pageHtml: validHeaderHtml,
        initialCache: {
            '561161': { id: '561161', name: 'chaban', isSubscribed: false, lastUpdated: Date.now() }
        },
        unsafeWindow: null
    });
    assert.equal(envValid.getCache()['561161'], undefined, 'Valid scoped header fallback should prune self');

    // Non-header li.account or sub-path link must be ignored
    const spoofedNonHeaderHtml = `
        <div class="content">
            <ul class="menu">
                <li class="account"><ul><li><a href="/user/chaban">Profile</a></li></ul></li>
            </ul>
        </div>
        <div class="header">
            <ul class="menu">
                <li class="account"><ul><li><a href="/user/chaban/subscriptions/artist">Subscriptions</a></li></ul></li>
            </ul>
        </div>
        <div id="page">
            <div class="tabs"><a href="/account/edit">Edit profile</a></div>
            <h2>Editor subscriptions</h2>
        </div>
    `;
    const envSpoof = await mountScript({
        pageHtml: spoofedNonHeaderHtml,
        initialCache: {
            '561161': { id: '561161', name: 'chaban', isSubscribed: false, lastUpdated: Date.now() }
        },
        unsafeWindow: null
    });
    assert.ok(envSpoof.getCache()['561161'], 'Non-header or sub-path link must not be treated as self');
});

test('12. own profile page skips passive scraping without network calls or cache writes', async () => {
    const profileHtml = `
        <div id="page">
            <div class="tabs"><a href="/account/edit">Edit profile</a></div>
            <h1><a href="/user/chaban"><bdi>chaban</bdi></a></h1>
            <a href="/account/subscriptions/editor/add?id=561161">subscribe</a>
        </div>
    `;
    const env = await mountScript({
        pageHtml: profileHtml,
        pathname: '/user/chaban',
        initialCache: {},
        unsafeWindow: { __MB__: { $c: { user: { id: 561161, name: 'chaban' } } } },
        autoOpen: false
    });

    assert.equal(env.requests.length, 0, 'Own profile must not fetch /edits');
    assert.equal(env.setValueCalls.length, 0, 'Own profile must not write to cache');
    assert.equal(env.doc.getElementById('esm-notification'), null, 'Own profile must not show toast');
    assert.deepEqual(env.getCache(), {});
});

test('13. another editor subscriptions page does not inject Manage Subscriptions button', async () => {
    const otherSubsHtml = `
        <div id="page">
            <div class="tabs"><a href="/user/someoneelse">Profile</a></div>
            <h2>Editor subscriptions</h2>
        </div>
    `;
    const env = await mountScript({
        pageHtml: otherSubsHtml,
        pathname: '/user/someoneelse/subscriptions/editor',
        unsafeWindow: { __MB__: { $c: { user: { id: 561161, name: 'chaban' } } } },
        autoOpen: false
    });

    assert.equal(env.doc.getElementById('esm-btn-open'), null, 'Must not inject manager button on another user subscriptions page');
});

test('14. rate limiter enforces >= 1000 ms spacing across scan, edits, and batch unsubscribe requests', async () => {
    const startMs = Date.parse('2026-12-22T08:00:00Z');
    const env = await mountScript({
        initialNow: startMs,
        initialCache: {
            '1': { id: '1', name: 'SpamA', isSubscribed: true, isSpammer: true, lastUpdated: startMs },
            '2': { id: '2', name: 'SpamB', isSubscribed: true, isSpammer: true, lastUpdated: startMs }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 3,
                        rows: [
                            { id: '1', name: 'SpamA' },
                            { id: '2', name: 'SpamB' },
                            { id: '3', name: 'ActiveC' }
                        ]
                    })
                };
            }
            if (opts.url.endsWith('/user/ActiveC')) {
                return { status: 200, responseText: buildProfileHtml({ name: 'ActiveC', id: '3', subState: 'subscribed', totalEdits: 5, accepted: 5 }) };
            }
            if (opts.url.endsWith('/user/ActiveC/edits')) {
                return { status: 200, responseText: '<div id="page"></div>' };
            }
            if (opts.url.includes('/account/subscriptions/editor/remove')) {
                return { status: 200, responseText: '' };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    await env.runAction('esm-unsub-spammers');

    assert.equal(env.requestLog.length, 5, 'Expected page1, ActiveC profile, ActiveC/edits, and 2 unsub requests');
    for (let i = 1; i < env.requestLog.length; i++) {
        const gap = env.requestLog[i].time - env.requestLog[i - 1].time;
        assert.ok(gap >= 1000, `Request ${i} (${env.requestLog[i].url}) fired only ${gap}ms after previous`);
    }
});

test('15. HTTP 429 and 503 are retried and succeed cleanly without setting error or isDeleted', async () => {
    const startMs = Date.parse('2026-12-22T08:00:00Z');
    let profileAttempts = 0;
    const env = await mountScript({
        initialNow: startMs,
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({ totalEditors: 1, rows: [{ id: '77', name: 'Flaky' }] })
                };
            }
            if (opts.url.endsWith('/user/Flaky')) {
                profileAttempts++;
                if (profileAttempts === 1) return { status: 429, responseHeaders: 'Retry-After: 2' };
                if (profileAttempts === 2) return { status: 503, responseHeaders: 'Retry-After: 1' };
                return { status: 200, responseText: buildProfileHtml({ name: 'Flaky', id: '77', subState: 'subscribed', totalEdits: 0 }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const item = env.getCache()['77'];
    assert.equal(profileAttempts, 3);
    assert.equal(item.isDeleted, false);
    assert.equal(item.isSubscribed, true);
    assert.equal(item.error, undefined);
    assert.ok(env.progressLog.some(t => /Rate limited \(HTTP 429\)/.test(t)), 'Should report 429 retry wait in progress bar');
    assert.ok(env.progressLog.some(t => /Rate limited \(HTTP 503\)/.test(t)), 'Should report 503 retry wait in progress bar');
});

test('16. Retry-After supports delay-seconds, 0 fallback, and HTTP-date with Date clock-skew without double-wait', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    // Server clock is 60s ahead of client clock
    const serverNow = 'Tue, 22 Dec 2026 08:01:00 GMT';
    const retryHttpDate = 'Tue, 22 Dec 2026 08:01:04 GMT'; // 4s after server Date
    let calls = 0;

    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({ totalEditors: 1, rows: [{ id: '88', name: 'RetryUser' }] })
                };
            }
            if (opts.url.endsWith('/user/RetryUser')) {
                calls++;
                if (calls === 1) return { status: 429, responseHeaders: 'Retry-After: 3' };
                if (calls === 2) return { status: 429, responseHeaders: 'Retry-After: 0' };
                if (calls === 3) return { status: 503, responseHeaders: `Date: ${serverNow}\r\nRetry-After: ${retryHttpDate}` };
                return { status: 200, responseText: buildProfileHtml({ name: 'RetryUser', id: '88', subState: 'subscribed', totalEdits: 0 }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const userLogs = env.requestLog.filter(r => r.url.endsWith('/user/RetryUser'));
    assert.equal(userLogs.length, 4);
    assert.equal(userLogs[1].time - userLogs[0].time, 3000, 'Retry-After: 3 must wait exactly 3000ms (no double-wait)');
    assert.equal(userLogs[2].time - userLogs[1].time, 2000, 'Retry-After: 0 on attempt 1 must fall back to 1000*2^1=2000ms');
    assert.equal(userLogs[3].time - userLogs[2].time, 4000, 'HTTP-date Retry-After must compute 4000ms relative to Date header');
});

test('17. X-RateLimit-Remaining: 0 preserves 1000ms floor on past reset and clamps future reset to 60s', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    const serverSec = Math.floor(baseMs / 1000);
    const serverDate = new Date(baseMs).toUTCString();

    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseHeaders: `Date: ${serverDate}\r\nX-RateLimit-Remaining: 0\r\nX-RateLimit-Reset: ${serverSec - 10}`,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 2,
                        rows: [
                            { id: '1', name: 'PastReset' },
                            { id: '2', name: 'AfterClamp' }
                        ]
                    })
                };
            }
            if (opts.url.endsWith('/user/PastReset')) {
                return {
                    status: 200,
                    responseHeaders: `Date: ${serverDate}\nX-RateLimit-Remaining:0\nX-RateLimit-Reset:${serverSec + 180}`,
                    responseText: buildProfileHtml({ name: 'PastReset', id: '1', subState: 'subscribed', totalEdits: 0 })
                };
            }
            if (opts.url.endsWith('/user/AfterClamp')) {
                return {
                    status: 200,
                    responseText: buildProfileHtml({ name: 'AfterClamp', id: '2', subState: 'subscribed', totalEdits: 0 })
                };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    assert.equal(env.requestLog.length, 3);
    assert.equal(env.requestLog[1].time - env.requestLog[0].time, 1000, 'Past reset must still enforce 1000ms floor');
    assert.equal(env.requestLog[2].time - env.requestLog[1].time, 60000, 'Future reset beyond 60s must clamp to 60000ms');
});

test('18. header parsing handles CRLF, LF, and key:value without space after colon', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    let attempts = 0;
    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({ totalEditors: 1, rows: [{ id: '1', name: 'HeaderUser' }] })
                };
            }
            if (opts.url.endsWith('/user/HeaderUser')) {
                attempts++;
                if (attempts === 1) return { status: 429, responseHeaders: 'x-foo:bar\nRETRY-AFTER:5\n' };
                return { status: 200, responseText: buildProfileHtml({ name: 'HeaderUser', subState: 'subscribed', totalEdits: 0 }) };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const userLogs = env.requestLog.filter(r => r.url.endsWith('/user/HeaderUser'));
    assert.equal(userLogs.length, 2);
    assert.equal(userLogs[1].time - userLogs[0].time, 5000);
});

test('19. exhausting MAX_RETRIES on 429 leaves lost_check subscription intact as isSubscribed=true, isLost=true', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    let attempts = 0;
    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {
            '55': { id: '55', name: 'Always429', isSubscribed: true, isDeleted: false, lastUpdated: baseMs }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.endsWith('/user/Always429')) {
                attempts++;
                return { status: 429, responseHeaders: 'Retry-After: 1' };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const item = env.getCache()['55'];
    assert.equal(attempts, 6, '1 initial attempt + 5 retries = 6 total attempts');
    assert.equal(item.isSubscribed, true, 'Must keep isSubscribed=true on retry exhaustion');
    assert.equal(item.isLost, true, 'Must mark isLost=true on retry exhaustion');
    assert.equal(item.isDeleted, false, 'Must never mark deleted on 429 exhaustion');
    assert.equal(item.error, 'HTTP 429');
});

test('20. permanent 403 and 404 responses are not retried by rate-limit loop', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    let count403 = 0;
    let count404 = 0;
    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {},
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 2,
                        rows: [
                            { id: '1', name: 'Forbidden' },
                            { id: '2', name: 'GoneUser' }
                        ]
                    })
                };
            }
            if (opts.url.endsWith('/user/Forbidden')) {
                count403++;
                return { status: 403 };
            }
            if (opts.url.endsWith('/user/GoneUser')) {
                count404++;
                return { status: 404 };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    assert.equal(count403, 1, 'HTTP 403 must not be retried');
    assert.equal(count404, 1, 'HTTP 404 must not be retried by rate-limit loop');
    assert.equal(env.getCache()['1'].error, 'HTTP 403');
    assert.equal(env.getCache()['2'].isDeleted, true);
});

test('21. HTTP 200 anti-bot challenge does not corrupt entry to Unknown and pauses remaining scan queue', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    const fetchedProfiles = [];
    const env = await mountScript({
        initialNow: baseMs,
        initialCache: {
            '10': { id: '10', name: 'CRodrigues', isSubscribed: true, acceptedEdits: 42, stats: { edits: { Accepted: 42, Total: 42 } }, lastUpdated: 0 },
            '20': { id: '20', name: 'SecondEditor', isSubscribed: true, acceptedEdits: 99, stats: { edits: { Accepted: 99, Total: 99 } }, lastUpdated: 0 }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return {
                    status: 200,
                    responseText: buildSubscriptionPageHtml({
                        totalEditors: 2,
                        rows: [
                            { id: '10', name: 'CRodrigues' },
                            { id: '20', name: 'SecondEditor' }
                        ]
                    })
                };
            }
            fetchedProfiles.push(opts.url);
            if (opts.url.endsWith('/user/CRodrigues')) {
                return {
                    status: 200,
                    responseText: '<html><head><title>Making sure you\'re not a bot!</title></head><body><h1>Checking your browser</h1><p>Anubis proof-of-work challenge</p></body></html>'
                };
            }
            throw new Error(`Should have paused before fetching ${opts.url}`);
        }
    });

    await env.runScan();
    const first = env.getCache()['10'];
    const second = env.getCache()['20'];
    assert.equal(first.name, 'CRodrigues', 'Must not overwrite name to Unknown');
    assert.equal(first.previousNames, undefined, 'Must not demote real name to aka');
    assert.equal(first.acceptedEdits, 42, 'Must preserve existing stats');
    assert.equal(second.name, 'SecondEditor', 'Second entry must remain untouched');
    assert.equal(fetchedProfiles.length, 1, 'Queue must stop immediately after challenge response');
    assert.equal(env.alerts.length, 1, 'User should be alerted that scan paused');
    assert.match(env.alerts[0], /Scan paused:/i);
});

test('22. profile ID mismatch (different editor ID returned for cached editor) resolves Deleted Editor #<id> without overwriting stats', async () => {
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    const env = await mountScript({
        initialNow: baseMs,
        initialSettings: { showVisited: true },
        initialCache: {
            '2305790': {
                id: '2305790',
                name: 'StaleName',
                previousNames: ['ant0nwax'],
                isSubscribed: false,
                isDeleted: false,
                lastUpdated: 0
            }
        },
        handler: (opts) => {
            if (opts.url.includes('/subscriptions/editor?page=1')) {
                return { status: 200, responseText: buildSubscriptionPageHtml({ noSubs: true }) };
            }
            if (opts.url.endsWith('/user/StaleName')) {
                return {
                    status: 200,
                    responseText: `
                        <div id="page">
                            <h1><a href="/user/Unknown"><bdi>Unknown</bdi></a></h1>
                            <a href="/account/subscriptions/editor/add?id=51077">subscribe</a>
                            <table class="profileinfo">
                                <tr><th>User type:</th><td>Beginner</td></tr>
                                <tr><th>Member since:</th><td>2004-06-02 19:44 UTC</td></tr>
                            </table>
                        </div>
                    `
                };
            }
            if (opts.url.endsWith('/user/Deleted%20Editor%20%232305790')) {
                return {
                    status: 200,
                    responseText: buildProfileHtml({ name: 'Deleted Editor #2305790', deleted: true, userType: 'Deleted user', totalEdits: 18, accepted: 0, rejected: 2 })
                };
            }
            return { status: 404 };
        }
    });

    await env.runScan();
    const item = env.getCache()['2305790'];
    assert.equal(item.name, 'Deleted Editor #2305790');
    assert.deepEqual(item.previousNames, ['ant0nwax', 'StaleName']);
    assert.equal(item.isDeleted, true);
    assert.equal(item.userType, 'Deleted user');
    assert.equal(item.error, undefined);
});

test('23. repairCorruptedUnknownEntries restores single and deleted multi-aka entries and leaves real #51077 untouched', async () => {
    const now = Date.parse('2026-12-22T08:00:00Z');
    const env = await mountScript({
        initialNow: now,
        initialCache: {
            '100': {
                id: '100',
                name: 'Unknown',
                previousNames: ['CRodrigues'],
                isSubscribed: false,
                memberSince: '2020-12-08T00:00:00.000Z',
                lastUpdated: now
            },
            '2305790': {
                id: '2305790',
                name: 'Unknown',
                previousNames: ['ant0nwax', 'Deleted Editor #2305790'],
                isSubscribed: false,
                isDeleted: false,
                memberSince: '2004-06-02T19:44:00.000Z',
                lastUpdated: now
            },
            '51077': {
                id: '51077',
                name: 'Unknown',
                isSubscribed: false,
                memberSince: '2004-06-02T19:44:00.000Z',
                lastUpdated: now
            }
        }
    });

    const cache = env.getCache();
    assert.equal(cache['100'].name, 'CRodrigues');
    assert.equal(cache['100'].previousNames, undefined);
    assert.equal(cache['100'].memberSince, '2020-12-08T00:00:00.000Z');
    assert.equal(cache['100'].lastUpdated, 0, 'Repaired entry must be marked stale for refresh');

    assert.equal(cache['2305790'].name, 'Deleted Editor #2305790');
    assert.deepEqual(cache['2305790'].previousNames, ['ant0nwax']);
    assert.equal(cache['2305790'].isDeleted, true);
    assert.equal(cache['2305790'].userType, 'Deleted user');
    assert.equal(cache['2305790'].memberSince, undefined, 'Overwritten #51077 memberSince must be cleared');
    assert.equal(cache['2305790'].lastUpdated, 0);

    assert.equal(cache['51077'].name, 'Unknown', 'Genuine editor #51077 must stay Unknown');
    assert.equal(cache['51077'].memberSince, '2004-06-02T19:44:00.000Z');
    assert.equal(cache['51077'].lastUpdated, now);
    assert.ok(env.setValueCalls.some(c => c.key.endsWith('.Cache')), 'Repairs must persist cache');
});
