'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Adapters = require('../lib/BookmarkletToolbarAdapters.js');

function createMockElement(tagName, className = '') {
    const el = {
        tagName: String(tagName || 'DIV').toUpperCase(),
        className,
        style: {
            cssText: '',
        },
        textContent: '',
        parentNode: null,
        children: [],
        appendChild(child) {
            if (child.parentNode) {
                child.parentNode.removeChild(child);
            }
            this.children.push(child);
            child.parentNode = this;
            if (typeof this._onAppendChild === 'function') {
                this._onAppendChild(child);
            }
            return child;
        },
        insertBefore(newNode, referenceNode) {
            if (!referenceNode) {
                return this.appendChild(newNode);
            }
            const refIdx = this.children.indexOf(referenceNode);
            if (refIdx === -1) {
                throw new Error('Reference node is not a child of this element');
            }
            if (newNode.parentNode) {
                newNode.parentNode.removeChild(newNode);
            }
            const targetIdx = this.children.indexOf(referenceNode);
            this.children.splice(targetIdx, 0, newNode);
            newNode.parentNode = this;
            return newNode;
        },
        removeChild(child) {
            const idx = this.children.indexOf(child);
            if (idx === -1) {
                throw new Error('Node to remove is not a child of this element');
            }
            this.children.splice(idx, 1);
            child.parentNode = null;
            return child;
        },
        remove() {
            if (this.parentNode) {
                this.parentNode.removeChild(this);
            }
        },
        contains(target) {
            if (target === this) {
                return true;
            }
            return this.children.some((c) => (typeof c.contains === 'function' ? c.contains(target) : c === target));
        },
        querySelector(selector) {
            if (selector === '.search-container') {
                return this.children.find((c) => c.className === 'search-container') || null;
            }
            if (selector === '.links-container') {
                return this.children.find((c) => c.className === 'links-container') || null;
            }
            return null;
        },
    };
    return el;
}

function createMockMBDocument({ includeHeader = true, includeSearch = true } = {}) {
    const head = createMockElement('HEAD');
    const body = createMockElement('BODY');
    const documentElement = createMockElement('HTML');
    documentElement.appendChild(head);
    documentElement.appendChild(body);

    let header = null;
    let right = null;
    let topRow = null;
    let bottomRow = null;
    let linksContainer = null;
    let searchContainer = null;

    if (includeHeader) {
        header = createMockElement('DIV', 'header');
        right = createMockElement('DIV', 'right');
        topRow = createMockElement('DIV', 'top');
        bottomRow = createMockElement('DIV', 'bottom');
        linksContainer = createMockElement('DIV', 'links-container');
        linksContainer.textContent = 'User Links';
        bottomRow.textContent = 'Bottom Nav Links';

        topRow.appendChild(linksContainer);
        if (includeSearch) {
            searchContainer = createMockElement('DIV', 'search-container');
            searchContainer.textContent = 'Search Input';
            topRow.appendChild(searchContainer);
        }

        right.appendChild(topRow);
        right.appendChild(bottomRow);
        header.appendChild(right);
        body.appendChild(header);
    }

    const listeners = new Map();

    const doc = {
        head,
        body,
        documentElement,
        createElement(tag) {
            return createMockElement(tag);
        },
        querySelector(selector) {
            if (!includeHeader) {
                return null;
            }
            if (
                selector === 'div.header .right .top' ||
                selector === '.header .right .top'
            ) {
                return topRow;
            }
            if (
                selector === 'div.header .right .top .search-container' ||
                selector === '.header .right .top .search-container' ||
                selector === '.search-container'
            ) {
                return includeSearch ? searchContainer : null;
            }
            if (selector === '.header .right .top .links-container' || selector === '.links-container') {
                return linksContainer;
            }
            if (selector === '.header .bottom' || selector === 'div.header .bottom') {
                return bottomRow;
            }
            return null;
        },
        addEventListener(type, fn, options) {
            if (!listeners.has(type)) {
                listeners.set(type, new Set());
            }
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn, options) {
            if (listeners.has(type)) {
                listeners.get(type).delete(fn);
            }
        },
        dispatchEvent(event) {
            const set = listeners.get(event.type);
            if (set) {
                for (const fn of [...set]) {
                    fn(event);
                }
            }
        },
        _listeners: listeners,
        _elements: {
            header,
            right,
            topRow,
            bottomRow,
            linksContainer,
            searchContainer,
        },
    };

    return doc;
}

function createMockWindow() {
    const listeners = new Map();
    return {
        addEventListener(type, fn, options) {
            if (!listeners.has(type)) {
                listeners.set(type, new Set());
            }
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn, options) {
            if (listeners.has(type)) {
                listeners.get(type).delete(fn);
            }
        },
        dispatchEvent(event) {
            const set = listeners.get(event.type);
            if (set) {
                for (const fn of [...set]) {
                    fn(event);
                }
            }
        },
        _listeners: listeners,
    };
}

test('resolveMountAdapter always returns the generic fallback dock adapter across MusicBrainz and other sites', () => {
    const mbDoc = createMockMBDocument({ includeHeader: true, includeSearch: true });

    const a1 = Adapters.resolveMountAdapter('https://musicbrainz.org/release/abc', mbDoc);
    assert.equal(a1.id, 'fallback');

    const a2 = Adapters.resolveMountAdapter('https://beta.musicbrainz.org/artist/abc', mbDoc);
    assert.equal(a2.id, 'fallback');

    const a3 = Adapters.resolveMountAdapter('https://musicbrainz.eu/recording/123', mbDoc);
    assert.equal(a3.id, 'fallback');

    const ytAdapter = Adapters.resolveMountAdapter('https://www.youtube.com/watch?v=123', mbDoc);
    assert.equal(ytAdapter.id, 'fallback');

    const errorPageDoc = createMockMBDocument({ includeHeader: false });
    const errAdapter = Adapters.resolveMountAdapter('https://musicbrainz.org/release/abc', errorPageDoc);
    assert.equal(errAdapter.id, 'fallback');

    assert.equal(Adapters.SITE_ADAPTERS.length, 1);
    assert.equal(Adapters.SITE_ADAPTERS.musicbrainz, undefined);
});

test('fallback.mount on MusicBrainz mounts fixed dock on document.body without mutating .header .right .top', () => {
    const doc = createMockMBDocument({ includeHeader: true, includeSearch: true });
    const { topRow, bottomRow, linksContainer, searchContainer } = doc._elements;
    const hostEl = createMockElement('DIV', 'bt-host');

    topRow.style.cssText = 'color: rgb(17, 24, 39);';
    topRow.style.display = 'block';

    const adapter = Adapters.resolveMountAdapter('https://musicbrainz.org/release/abc', doc);
    assert.equal(adapter.id, 'fallback');

    assert.equal(adapter.mount(doc, hostEl), true);
    assert.equal(hostEl.parentNode, doc.body);
    assert.equal(hostEl.style.position, 'fixed');
    assert.equal(hostEl.style.zIndex, '2147483640');

    // .header .right .top children and inline styles remain untouched
    assert.deepEqual(topRow.children, [linksContainer, searchContainer]);
    assert.equal(topRow.style.cssText, 'color: rgb(17, 24, 39);');
    assert.equal(topRow.style.display, 'block');
    assert.equal(bottomRow.textContent, 'Bottom Nav Links');

    adapter.unmount(doc, hostEl);
    assert.equal(hostEl.parentNode, null);
    assert.deepEqual(topRow.children, [linksContainer, searchContainer]);
    assert.equal(topRow.style.cssText, 'color: rgb(17, 24, 39);');
});

test('fallback.mount attaches fixed bottom-right host to document.body or document.documentElement and unmounts cleanly', () => {
    const doc = createMockMBDocument({ includeHeader: false });
    const hostEl = createMockElement('DIV', 'bt-host');

    const fallbackAdapter = Adapters.resolveMountAdapter('https://www.youtube.com/', doc);
    assert.equal(fallbackAdapter.id, 'fallback');

    fallbackAdapter.mount(doc, hostEl);
    assert.equal(hostEl.parentNode, doc.body);
    assert.equal(hostEl.style.position, 'fixed');
    assert.equal(hostEl.style.right, '16px');
    assert.equal(hostEl.style.bottom, '16px');
    assert.equal(hostEl.style.zIndex, '2147483640');

    // Idempotent re-mount
    fallbackAdapter.mount(doc, hostEl);
    assert.equal(doc.body.children.filter((c) => c === hostEl).length, 1);

    // Unmount removes cleanly
    fallbackAdapter.unmount(doc, hostEl);
    assert.equal(hostEl.parentNode, null);
    assert.equal(doc.body.children.includes(hostEl), false);

    // Fallback to document.documentElement when document.body is missing
    const bodylessDoc = {
        head: null,
        body: null,
        documentElement: createMockElement('HTML'),
    };
    fallbackAdapter.mount(bodylessDoc, hostEl);
    assert.equal(hostEl.parentNode, bodylessDoc.documentElement);
    fallbackAdapter.unmount(bodylessDoc, hostEl);
    assert.equal(hostEl.parentNode, null);
});

test('executeScriptInPage injects normalized inline <script>, removes it immediately, and surfaces CSP or runtime errors via onError', () => {
    const doc = createMockMBDocument({ includeHeader: false });
    const win = createMockWindow();

    const appendedScripts = [];
    doc.head._onAppendChild = (scriptEl) => {
        appendedScripts.push({
            tagName: scriptEl.tagName,
            textContent: scriptEl.textContent,
            parentDuringAppend: scriptEl.parentNode,
        });
    };

    const errors = [];
    const res1 = Adapters.executeScriptInPage(
        'javascript:(function()%7Bconst%20x%20%3D%2010%20%25%203%3B%20window.__ran%20%3D%20x%3B%7D)()',
        {
            doc,
            win,
            onError: (msg) => errors.push(msg),
        }
    );

    assert.deepEqual(res1, { ok: true });
    assert.equal(errors.length, 0);
    assert.equal(appendedScripts.length, 1);
    assert.equal(appendedScripts[0].tagName, 'SCRIPT');
    assert.equal(
        appendedScripts[0].textContent,
        '(function(){const x = 10 % 3; window.__ran = x;})()'
    );
    assert.equal(appendedScripts[0].parentDuringAppend, doc.head);
    // Script element is removed immediately after execution
    assert.equal(doc.head.children.length, 0);

    // Simulate CSP securitypolicyviolation during synchronous <script> insertion
    doc.head._onAppendChild = () => {
        doc.dispatchEvent({
            type: 'securitypolicyviolation',
            blockedURI: 'inline',
            violatedDirective: 'script-src-elem',
            effectiveDirective: 'script-src-elem',
        });
    };

    const cspErrors = [];
    const resCsp = Adapters.executeScriptInPage('javascript:alert(1)', {
        doc,
        win,
        onError: (msg) => cspErrors.push(msg),
    });

    assert.equal(resCsp.ok, false);
    assert.match(resCsp.error, /CSP|Content Security Policy|script-src/i);
    assert.equal(cspErrors.length, 1);
    assert.equal(cspErrors[0], resCsp.error);
    assert.equal(doc.head.children.length, 0);
    // Temporary listeners are cleaned up
    assert.equal(doc._listeners.get('securitypolicyviolation')?.size || 0, 0);
    assert.equal(win._listeners.get('error')?.size || 0, 0);

    // Simulate synchronous window error event during <script> execution
    doc.head._onAppendChild = () => {
        win.dispatchEvent({
            type: 'error',
            message: 'Uncaught ReferenceError: foo is not defined',
        });
    };

    const runtimeErrors = [];
    const resErr = Adapters.executeScriptInPage('javascript:foo()', {
        doc,
        win,
        onError: (msg) => runtimeErrors.push(msg),
    });

    assert.equal(resErr.ok, false);
    assert.match(resErr.error, /ReferenceError: foo is not defined/);
    assert.equal(runtimeErrors.length, 1);
    assert.equal(runtimeErrors[0], resErr.error);
    assert.equal(doc.head.children.length, 0);
});

test('executeScriptInPage captures asynchronous securitypolicyviolation queued by Blink after appendChild returns', async () => {
    const doc = createMockMBDocument({ includeHeader: false });
    const win = createMockWindow();

    doc.head._onAppendChild = () => {
        setTimeout(() => {
            doc.dispatchEvent({
                type: 'securitypolicyviolation',
                blockedURI: 'inline',
                violatedDirective: 'script-src-elem',
                effectiveDirective: 'script-src-elem',
            });
        }, 5);
    };

    const asyncCspErrors = [];
    Adapters.executeScriptInPage('javascript:window.__blocked=1', {
        doc,
        win,
        onError: (msg) => asyncCspErrors.push(msg),
    });

    await new Promise((r) => setTimeout(r, 60));

    assert.equal(asyncCspErrors.length, 1);
    assert.match(asyncCspErrors[0], /Blocked by page Content Security Policy \(script-src-elem\)/);
    assert.equal(doc._listeners.get('securitypolicyviolation')?.size || 0, 0);
});

test('executeScriptInPage catches Trusted Types TypeError on scriptEl.textContent assignment, cleans up listeners, and ignores non-script CSP violations', () => {
    const doc = createMockMBDocument({ includeHeader: false });
    const win = createMockWindow();

    // Unrelated img-src CSP violation with empty blockedURI is ignored
    doc.head._onAppendChild = () => {
        doc.dispatchEvent({
            type: 'securitypolicyviolation',
            blockedURI: '',
            violatedDirective: 'img-src',
            effectiveDirective: 'img-src',
        });
    };
    const imgErrors = [];
    const resImg = Adapters.executeScriptInPage('javascript:void 0', {
        doc,
        win,
        onError: (msg) => imgErrors.push(msg),
    });
    assert.deepEqual(resImg, { ok: true });
    assert.equal(imgErrors.length, 0);

    // Simulate Trusted Types TypeError thrown when assigning string to scriptEl.textContent
    const origCreateElement = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
        const el = origCreateElement(tag);
        if (String(tag).toUpperCase() === 'SCRIPT') {
            Object.defineProperty(el, 'textContent', {
                get() {
                    return '';
                },
                set() {
                    throw new TypeError("Failed to set the 'textContent' property on 'Node': This document requires 'TrustedScript' assignment.");
                },
            });
        }
        return el;
    };

    const ttErrors = [];
    const resTt = Adapters.executeScriptInPage('javascript:alert(1)', {
        doc,
        win,
        onError: (msg) => ttErrors.push(msg),
    });

    assert.equal(resTt.ok, false);
    assert.match(resTt.error, /TrustedScript/);
    assert.equal(ttErrors.length, 1);
    assert.equal(ttErrors[0], resTt.error);
    assert.equal(doc.head.children.length, 0);
    assert.equal(doc._listeners.get('securitypolicyviolation')?.size || 0, 0);
    assert.equal(win._listeners.get('error')?.size || 0, 0);
});

function createScriptCapableDoc(origDoc) {
    return {
        ...origDoc,
        createElement(tag) {
            const el = origDoc.createElement(tag);
            const elListeners = new Map();
            el.attributes = {};
            el.setAttribute = (k, v) => {
                el.attributes[k] = v;
            };
            el.addEventListener = (type, fn) => {
                if (!elListeners.has(type)) elListeners.set(type, new Set());
                elListeners.get(type).add(fn);
            };
            el.removeEventListener = (type, fn) => {
                if (elListeners.has(type)) elListeners.get(type).delete(fn);
            };
            el.dispatchEvent = (ev) => {
                const set = elListeners.get(ev.type);
                if (set) {
                    for (const fn of [...set]) fn(ev);
                }
            };
            return el;
        },
    };
}

test('executeScriptInPage 3-tier fallback: inline -> blob URL -> GM.addElement last resort', async () => {
    // 1. Tier 1 inline succeeds -> does NOT call URL.createObjectURL or gmAddElement
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        let blobCalled = false;
        let gmCalled = false;
        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { blobCalled = true; return 'blob:https://example.com/1'; },
            revokeObjectURL() {},
        };
        const res = Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            gmAddElement: () => { gmCalled = true; },
        });
        assert.deepEqual(res, { ok: true });
        assert.equal(blobCalled, false);
        assert.equal(gmCalled, false);
    }

    // 2. Tier 1 blocked by inline CSP -> falls back to Tier 2 blob URL (with Trusted Types createScriptURL), revokes on load, does NOT call gmAddElement
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const revoked = [];
        let createdBlobText = '';
        let createdPolicy = null;
        let gmCalled = false;
        const errors = [];

        win.trustedTypes = {
            createPolicy(name, rules) {
                createdPolicy = { name, rules };
                return {
                    createScript: (s) => `tt-script:${s}`,
                    createScriptURL: (u) => `tt-url:${u}`,
                };
            },
        };
        win.Blob = class MockBlob {
            constructor(parts) { createdBlobText = parts.join(''); }
        };
        win.URL = {
            createObjectURL() { return 'blob:https://open.spotify.com/abc'; },
            revokeObjectURL(u) { revoked.push(u); },
        };

        const appended = [];
        doc.head._onAppendChild = (el) => {
            appended.push(el);
            if (!el.src) {
                doc.dispatchEvent({
                    type: 'securitypolicyviolation',
                    blockedURI: 'inline',
                    violatedDirective: 'script-src-elem',
                    effectiveDirective: 'script-src-elem',
                });
            } else {
                setTimeout(() => el.dispatchEvent({ type: 'load' }), 5);
            }
        };

        Adapters.executeScriptInPage('javascript:window.__ok=1', {
            doc,
            win,
            gmAddElement: () => { gmCalled = true; },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 25));
        assert.equal(appended.length, 2);
        assert.equal(createdBlobText, 'window.__ok=1');
        assert.equal(typeof createdPolicy?.rules?.createScriptURL, 'function');
        assert.equal(appended[1].src, 'tt-url:blob:https://open.spotify.com/abc');
        assert.deepEqual(revoked, ['blob:https://open.spotify.com/abc']);
        assert.equal(gmCalled, false);
        assert.equal(errors.length, 0);
        assert.equal(doc._listeners.get('securitypolicyviolation')?.size || 0, 0);
    }

    // 3. Tier 1 AND Tier 2 blob blocked -> falls back to Tier 3 gmAddElement last resort
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const revoked = [];
        const gmCalls = [];
        const errors = [];

        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { return 'blob:https://github.com/blocked'; },
            revokeObjectURL(u) { revoked.push(u); },
        };

        doc.head._onAppendChild = (el) => {
            if (!el.src) {
                setTimeout(() => {
                    doc.dispatchEvent({
                        type: 'securitypolicyviolation',
                        blockedURI: 'inline',
                        violatedDirective: 'script-src',
                        effectiveDirective: 'script-src',
                    });
                }, 5);
            } else {
                setTimeout(() => {
                    doc.dispatchEvent({
                        type: 'securitypolicyviolation',
                        blockedURI: 'blob',
                        violatedDirective: 'script-src',
                        effectiveDirective: 'script-src',
                    });
                    el.dispatchEvent({ type: 'error' });
                }, 5);
            }
        };

        Adapters.executeScriptInPage('javascript:window.__gm=1', {
            doc,
            win,
            gmAddElement: (parent, tag, attrs) => {
                gmCalls.push({ parent, tag, attrs });
            },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 35));
        assert.deepEqual(revoked, ['blob:https://github.com/blocked']);
        assert.equal(gmCalls.length, 1);
        assert.equal(gmCalls[0].tag, 'script');
        assert.equal(gmCalls[0].attrs.textContent, 'window.__gm=1');
        assert.equal(errors.length, 0);
    }

    // 4. Tier 1 AND Tier 2 blocked WITHOUT gmAddElement -> surfaces CSP error via onError once
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const errors = [];
        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { return 'blob:https://strict.test/1'; },
            revokeObjectURL() {},
        };
        doc.head._onAppendChild = (el) => {
            if (!el.src) {
                doc.dispatchEvent({
                    type: 'securitypolicyviolation',
                    blockedURI: 'inline',
                    violatedDirective: 'script-src',
                    effectiveDirective: 'script-src',
                });
            } else {
                setTimeout(() => el.dispatchEvent({ type: 'error' }), 5);
            }
        };

        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 25));
        assert.equal(errors.length, 1);
        assert.match(errors[0], /Content Security Policy|script-src|CSP/i);
    }

    // 5. Runtime JS error during Tier 1 must NOT retry Tier 2 blob or Tier 3 gmAddElement (Review Focus #1)
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        let blobCalled = false;
        let gmCalled = false;
        const errors = [];
        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { blobCalled = true; return 'blob:https://example.com/no'; },
            revokeObjectURL() {},
        };
        doc.head._onAppendChild = () => {
            win.dispatchEvent({
                type: 'error',
                message: 'Uncaught Error: runtime boom',
            });
        };

        const res = Adapters.executeScriptInPage('javascript:throw new Error("runtime boom")', {
            doc,
            win,
            gmAddElement: () => { gmCalled = true; },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 20));
        assert.equal(res.ok, false);
        assert.equal(errors.length, 1);
        assert.match(errors[0], /runtime boom/);
        assert.equal(blobCalled, false);
        assert.equal(gmCalled, false);
    }
});

test('executeScriptInPage detects Tier 3 GM.addElement CSP block, cascades to Tier 4 win.Function, and avoids silent failures', async () => {
    // 1. Tier 3 gmAddElement triggers async securitypolicyviolation without win.Function -> surfaces CSP error via onError (no silent failure)
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const errors = [];
        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { return 'blob:https://github.com/blocked'; },
            revokeObjectURL() {},
        };

        doc.head._onAppendChild = (el) => {
            if (!el.src) {
                doc.dispatchEvent({
                    type: 'securitypolicyviolation',
                    blockedURI: 'inline',
                    violatedDirective: 'script-src',
                    effectiveDirective: 'script-src',
                });
            } else {
                setTimeout(() => el.dispatchEvent({ type: 'error' }), 5);
            }
        };

        Adapters.executeScriptInPage('javascript:window.__gh=1', {
            doc,
            win,
            gmAddElement: () => {
                setTimeout(() => {
                    doc.dispatchEvent({
                        type: 'securitypolicyviolation',
                        blockedURI: 'inline',
                        violatedDirective: 'script-src-elem',
                        effectiveDirective: 'script-src-elem',
                    });
                }, 5);
            },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 60));
        assert.equal(errors.length, 1);
        assert.match(errors[0], /Blocked by page Content Security Policy/i);
        assert.equal(doc._listeners.get('securitypolicyviolation')?.size || 0, 0);
    }

    // 2. Tiers 1-3 all blocked by CSP -> Tier 4 win.Function succeeds in userscript world (0 errors)
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const errors = [];
        let executedWithThis = null;
        win.Blob = class MockBlob { constructor(parts) { this.parts = parts; } };
        win.URL = {
            createObjectURL() { return 'blob:https://github.com/blocked'; },
            revokeObjectURL() {},
        };
        win.Function = function MockFunction(body) {
            return function compiled() {
                executedWithThis = { thisVal: this, body };
            };
        };

        doc.head._onAppendChild = (el) => {
            if (!el.src) {
                doc.dispatchEvent({
                    type: 'securitypolicyviolation',
                    blockedURI: 'inline',
                    violatedDirective: 'script-src',
                    effectiveDirective: 'script-src',
                });
            } else {
                setTimeout(() => el.dispatchEvent({ type: 'error' }), 5);
            }
        };

        Adapters.executeScriptInPage('javascript:window.__ok=99', {
            doc,
            win,
            gmAddElement: () => {
                setTimeout(() => {
                    doc.dispatchEvent({
                        type: 'securitypolicyviolation',
                        blockedURI: 'inline',
                        violatedDirective: 'script-src-elem',
                        effectiveDirective: 'script-src-elem',
                    });
                }, 5);
            },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 60));
        assert.equal(errors.length, 0);
        assert.equal(executedWithThis?.thisVal, win);
        assert.equal(executedWithThis?.body, 'window.__ok=99');
    }

    // 3. Tier 4 win.Function throws EvalError (main-world unsafe-eval blocked) -> reports original CSP reason;
    //    if body throws runtime Error -> reports runtime Error message
    for (const caseSpec of [
        {
            name: 'EvalError',
            throwErr: () => new EvalError("Refused to evaluate a string as JavaScript because 'unsafe-eval' is not allowed."),
            expectMatch: /Blocked by page Content Security Policy/i,
        },
        {
            name: 'RuntimeError',
            throwErr: () => new TypeError('Cannot read x'),
            expectMatch: /Cannot read x/,
        },
    ]) {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const errors = [];
        win.Function = function MockFunction() {
            throw caseSpec.throwErr();
        };
        doc.head._onAppendChild = () => {
            doc.dispatchEvent({
                type: 'securitypolicyviolation',
                blockedURI: 'inline',
                violatedDirective: 'script-src',
                effectiveDirective: 'script-src',
            });
        };
        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            onError: (msg) => errors.push(msg),
        });
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(errors.length, 1, `Expected 1 error for ${caseSpec.name}`);
        assert.match(errors[0], caseSpec.expectMatch);
    }

    // 4. Tier 3 async Promise rejection cascades to Tier 4; Tier 3 sync runtime error does NOT cascade
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        const errors = [];
        let fnCalled = false;
        win.Function = function MockFunction() {
            return () => {
                fnCalled = true;
            };
        };
        doc.head._onAppendChild = () => {
            doc.dispatchEvent({
                type: 'securitypolicyviolation',
                blockedURI: 'inline',
                violatedDirective: 'script-src',
                effectiveDirective: 'script-src',
            });
        };

        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            gmAddElement: () => Promise.reject(new Error('GM addElement async fail')),
            onError: (msg) => errors.push(msg),
        });
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(fnCalled, true);
        assert.equal(errors.length, 0);

        // Tier 3 runtime JS error must NOT cascade to Tier 4
        let fnCalledOnRuntimeErr = false;
        const errors2 = [];
        win.Function = function MockFunction() {
            return () => {
                fnCalledOnRuntimeErr = true;
            };
        };
        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            gmAddElement: () => {
                win.dispatchEvent({ type: 'error', message: 'Uncaught ReferenceError: tier3boom' });
            },
            onError: (msg) => errors2.push(msg),
        });
        await new Promise((r) => setTimeout(r, 40));
        assert.equal(fnCalledOnRuntimeErr, false);
        assert.equal(errors2.length, 1);
        assert.match(errors2[0], /tier3boom/);
    }

    // 5. Real-browser sentinel fallback: when HTMLScriptElement & currentScript exist and
    //    script never sets data-bt-exec="1" AND no securitypolicyviolation arrives, cascades cleanly after ~40ms
    {
        const origDoc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        origDoc.head._onAppendChild = (el) => {
            if (el.src) {
                setTimeout(() => el.dispatchEvent({ type: 'error' }), 5);
            }
        };
        const doc = {
            ...origDoc,
            currentScript: null,
            createElement(tag) {
                const el = origDoc.createElement(tag);
                el.getAttribute = (k) => el.attributes[k] || null;
                return el;
            },
        };
        const win = createMockWindow();
        win.HTMLScriptElement = function HTMLScriptElement() {};
        let fnExecuted = false;
        const errors = [];
        win.Function = function MockFunction() {
            return () => {
                fnExecuted = true;
            };
        };

        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            onError: (msg) => errors.push(msg),
        });
        await new Promise((r) => setTimeout(r, 120));
        assert.equal(fnExecuted, true);
        assert.equal(errors.length, 0);
    }

    // 6. Tier 3 GM.addElement receives plain string even with Trusted Types createScript wrapper,
    //    cascades Violentmonkey bridge errors to Tier 4, and Tier 4 runtime errors note isolated content context
    {
        const doc = createScriptCapableDoc(createMockMBDocument({ includeHeader: false }));
        const win = createMockWindow();
        win.trustedTypes = {
            createPolicy() {
                return {
                    createScript: (s) => ({ __trustedScriptWrapper: s }),
                    createScriptURL: (u) => u,
                };
            },
        };
        const gmPayloads = [];
        let tier4Executed = false;
        const errors = [];
        win.Function = function MockFunction() {
            return () => {
                tier4Executed = true;
            };
        };

        doc.head._onAppendChild = () => {
            doc.dispatchEvent({
                type: 'securitypolicyviolation',
                blockedURI: 'inline',
                violatedDirective: 'script-src',
                effectiveDirective: 'script-src',
            });
        };

        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            gmAddElement: (_parent, _tag, attrs) => {
                gmPayloads.push(attrs.textContent);
                win.dispatchEvent({
                    type: 'error',
                    message: 'Uncaught Error: [Violentmonkey] Non-cloneable property e.g. a DOM node or function.',
                });
            },
            onError: (msg) => errors.push(msg),
        });

        await new Promise((r) => setTimeout(r, 60));
        assert.equal(gmPayloads.length, 1);
        assert.equal(typeof gmPayloads[0], 'string', 'GM.addElement must receive a plain structured-cloneable string');
        assert.equal(tier4Executed, true, 'Manager bridge error during Tier 3 must cascade to Tier 4');
        assert.equal(errors.length, 0);

        // Tier 4 non-CSP runtime error with injectInto: 'content' appends isolated content context note
        const errors3 = [];
        win.Function = function MockFunction() {
            throw new ReferenceError('MB is not defined');
        };
        Adapters.executeScriptInPage('javascript:void 0', {
            doc,
            win,
            injectInto: 'content',
            onError: (msg) => errors3.push(msg),
        });
        await new Promise((r) => setTimeout(r, 30));
        assert.equal(errors3.length, 1);
        assert.match(errors3[0], /MB is not defined \(ran in isolated content context due to strict CSP\)/);
    }
});
