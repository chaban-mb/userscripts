'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = path.resolve(__dirname, '..');
const MB_API_PATH = path.join(REPO_ROOT, 'lib', 'MusicBrainzAPI.js');
const YT_IMPORTER_PATH = path.join(REPO_ROOT, 'src', 'YouTube MusicBrainz Importer.user.js');

const MB_API_SOURCE = fs.readFileSync(MB_API_PATH, 'utf8');
const YT_IMPORTER_SOURCE = fs.readFileSync(YT_IMPORTER_PATH, 'utf8');

function createMinimalDom() {
    class MockClassList {
        constructor(el) {
            this._el = el;
            this._set = new Set();
        }
        _syncFromString(str) {
            this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
        }
        _syncToEl() {
            this._el._className = [...this._set].join(' ');
        }
        add(...tokens) {
            tokens.forEach(t => { if (t) this._set.add(t); });
            this._syncToEl();
        }
        remove(...tokens) {
            tokens.forEach(t => this._set.delete(t));
            this._syncToEl();
        }
        toggle(token, force) {
            const on = force !== undefined ? Boolean(force) : !this._set.has(token);
            if (on) this._set.add(token); else this._set.delete(token);
            this._syncToEl();
            return on;
        }
        contains(token) {
            return this._set.has(token);
        }
    }

    class MockElement {
        constructor(tagName) {
            this.tagName = String(tagName || 'DIV').toUpperCase();
            this.nodeType = 1;
            this.children = [];
            this.parentNode = null;
            this.style = {};
            this.attributes = new Map();
            this.dataset = {};
            this._listeners = new Map();
            this._className = '';
            this.classList = new MockClassList(this);
            this._textContent = '';
            this.disabled = false;
            this.href = '';
            this.title = '';
            this.type = '';
            this.name = '';
            this.value = '';
        }
        get className() { return this._className; }
        set className(val) {
            this._className = String(val || '');
            this.classList._syncFromString(this._className);
        }
        get firstChild() { return this.children[0] || null; }
        get childElementCount() { return this.children.length; }
        get textContent() {
            if (this.children.length === 0) return this._textContent;
            return this.children.map(c => c.textContent).join('');
        }
        set textContent(val) {
            this.children = [];
            this._textContent = String(val ?? '');
        }
        appendChild(child) {
            if (child.parentNode) child.parentNode.removeChild(child);
            child.parentNode = this;
            this.children.push(child);
            return child;
        }
        insertBefore(child, ref) {
            if (child.parentNode) child.parentNode.removeChild(child);
            child.parentNode = this;
            const idx = this.children.indexOf(ref);
            if (idx === -1) this.children.push(child);
            else this.children.splice(idx, 0, child);
            return child;
        }
        removeChild(child) {
            const idx = this.children.indexOf(child);
            if (idx !== -1) {
                this.children.splice(idx, 1);
                child.parentNode = null;
            }
            return child;
        }
        contains(node) {
            if (node === this) return true;
            return this.children.some(c => c.contains(node));
        }
        setAttribute(k, v) {
            this.attributes.set(k, String(v));
            if (k === 'href') this.href = String(v);
        }
        getAttribute(k) {
            return this.attributes.has(k) ? this.attributes.get(k) : null;
        }
        removeAttribute(k) {
            this.attributes.delete(k);
            if (k === 'href') this.href = '';
        }
        addEventListener(type, fn, opts) {
            if (!this._listeners.has(type)) this._listeners.set(type, []);
            this._listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
        }
        removeEventListener(type, fn) {
            const list = this._listeners.get(type);
            if (!list) return;
            this._listeners.set(type, list.filter(l => l.fn !== fn));
        }
        dispatchEvent(type, event = {}) {
            const list = [...(this._listeners.get(type) || [])];
            for (const entry of list) {
                if (entry.once) this.removeEventListener(type, entry.fn);
                entry.fn(event);
            }
        }
        _walk(fn) {
            for (const c of this.children) {
                fn(c);
                c._walk(fn);
            }
        }
        querySelectorAll(selector) {
            const results = [];
            const parts = selector.split(',').map(s => s.trim());
            const matchesOne = (el, sel) => {
                if (sel === 'input[type="hidden"]') return el.tagName === 'INPUT' && el.type === 'hidden';
                if (sel === 'a[href]') return el.tagName === 'A' && Boolean(el.href);
                if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
                return el.tagName.toLowerCase() === sel.toLowerCase();
            };
            this._walk(el => {
                if (parts.some(sel => matchesOne(el, sel))) {
                    results.push(el);
                }
            });
            return results;
        }
        querySelector(selector) {
            return this.querySelectorAll(selector)[0] || null;
        }
    }

    const head = new MockElement('head');
    const body = new MockElement('body');
    const documentElement = new MockElement('html');
    documentElement.lang = 'en';
    documentElement.appendChild(head);
    documentElement.appendChild(body);

    const document = {
        documentElement,
        head,
        body,
        createElement: (tag) => new MockElement(tag),
        createElementNS: (_ns, tag) => new MockElement(tag),
        querySelector: (sel) => documentElement.querySelector(sel),
        querySelectorAll: (sel) => documentElement.querySelectorAll(sel),
        contains: (node) => documentElement.contains(node),
    };

    return { document, MockElement };
}

function loadYouTubeImporter({ href = 'https://www.youtube.com/watch?v=BqwuVeOW-rc' } = {}) {
    const { document } = createMinimalDom();
    const infoLogs = [];
    const warnLogs = [];
    const errorLogs = [];

    const parsedUrl = new URL(href);
    const locationObj = {
        href: parsedUrl.href,
        hostname: parsedUrl.hostname,
        origin: parsedUrl.origin,
        pathname: parsedUrl.pathname,
        search: parsedUrl.search,
    };

    const windowObj = {
        location: locationObj,
        navigation: { addEventListener: () => {} },
        addEventListener: () => {},
        removeEventListener: () => {},
    };

    const context = {
        URL,
        URLSearchParams,
        Map,
        Set,
        WeakSet,
        Promise,
        Error,
        DOMException,
        AbortController,
        Math,
        Number,
        Object,
        Array,
        JSON,
        Date,
        parseInt,
        isNaN,
        encodeURIComponent,
        decodeURIComponent,
        setTimeout,
        clearTimeout,
        performance: { now: () => Date.now() },
        MutationObserver: class { observe() {} disconnect() {} },
        console: {
            log: () => {},
            info: (...args) => infoLogs.push(args),
            warn: (...args) => warnLogs.push(args),
            error: (...args) => errorLogs.push(args),
        },
        document,
        window: windowObj,
        unsafeWindow: windowObj,
        location: locationObj,
        navigator: { language: 'en-US', onLine: true },
        GM: {
            info: {
                script: {
                    name: 'YouTube: MusicBrainz Importer',
                    version: '2.15.2',
                    namespace: 'https://musicbrainz.org/user/chaban',
                },
            },
            getValue: async (_k, def) => def,
            setValue: async () => {},
            deleteValue: async () => {},
            registerMenuCommand: async () => 'cmd-1',
            unregisterMenuCommand: async () => {},
            xmlHttpRequest: () => { throw new Error('Unexpected GM.xmlHttpRequest in test'); },
        },
    };

    // Inject test-only internal handle capture right before the IIFE closes without modifying production source on disk.
    const instrumentedSource = YT_IMPORTER_SOURCE.replace(
        /if \(window\.location\.href\.includes\('musicbrainz\.org\/recording\/create'\)\)[\s\S]*?\}\)\(\);/,
        `globalThis.__exports = {
            Config,
            L10n,
            DOMScanner,
            InnertubeExtractor,
            RecordingButtonManager,
            PlaylistButtonManager,
            ChannelButtonManager,
            YouTubeMusicBrainzImporter,
        };
    })();`
    );

    vm.createContext(context);
    vm.runInContext(`${MB_API_SOURCE}\nthis.MusicBrainzAPI = MusicBrainzAPI;`, context, { filename: MB_API_PATH });
    vm.runInContext(instrumentedSource, context, { filename: YT_IMPORTER_PATH });

    const exportsObj = context.__exports;
    exportsObj.YouTubeMusicBrainzImporter._mbApi = new context.MusicBrainzAPI({ user_agent: 'TestAgent/1.0' });

    return {
        ...exportsObj,
        MusicBrainzAPI: context.MusicBrainzAPI,
        document,
        infoLogs,
        warnLogs,
        errorLogs,
    };
}

function makeVideoData({
    videoId = 'BqwuVeOW-rc',
    title = 'Astra Blue - FABLE-OUS',
    channelId = 'UCpIFBmAOdvdvDIKjWF_RzQw',
    channelHandle = '@Astrablueai',
    channelTitle = 'Astra Blue',
    durationMs = 239000,
} = {}) {
    return {
        id: videoId,
        snippet: {
            title,
            channelId,
            channelHandle,
            channelTitle,
            handleSource: 'player_microformat',
            description: 'Official video',
            hasDescription: true,
            hasTracklist: false,
            category: 'Music',
        },
        contentDetails: {
            duration: `PT${Math.round(durationMs / 1000)}S`,
            durationMs,
            directMs: durationMs,
        },
    };
}

test('import_recording click invalidates ONLY canonicalYtUrl when channel is already linked (artistMbid present)', () => {
    const { RecordingButtonManager, YouTubeMusicBrainzImporter, infoLogs } = loadYouTubeImporter();
    const api = YouTubeMusicBrainzImporter._mbApi;

    const videoUrl = 'https://www.youtube.com/watch?v=BqwuVeOW-rc';
    const channelUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';
    const handleUrl = 'https://www.youtube.com/@Astrablueai';

    api.cache.set(videoUrl, null);
    api.cache.set(channelUrl, { id: 'url-mbid', relations: [{ 'target-type': 'artist', artist: { id: 'artist-1', name: 'Astra Blue' } }] });
    api.cache.set(handleUrl, null);

    RecordingButtonManager.prepareAddButton(makeVideoData(), videoUrl, 'artist-1', 'BqwuVeOW-rc');
    RecordingButtonManager._submitButton.element.dispatchEvent('pointerdown');

    assert.equal(api.cache.has(videoUrl), false, 'Video URL must be invalidated');
    assert.equal(api.cache.has(channelUrl), true, 'Already-linked channel URL must stay cached');
    assert.equal(api.cache.has(handleUrl), true, 'Handle URL must stay cached when channel is already linked');

    const clickLog = infoLogs.find(args => args[1]?.event === 'action_button_clicked');
    assert.ok(clickLog);
    assert.deepEqual(Array.from(clickLog[1].urlsToInvalidate), [videoUrl]);
});

test('import_recording click invalidates canonicalYtUrl and unlinked channel URLs when artistMbid is null', () => {
    const { RecordingButtonManager, YouTubeMusicBrainzImporter, infoLogs } = loadYouTubeImporter();
    const api = YouTubeMusicBrainzImporter._mbApi;

    const videoUrl = 'https://www.youtube.com/watch?v=BqwuVeOW-rc';
    const channelUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';
    const handleUrl = 'https://www.youtube.com/@Astrablueai';

    api.cache.set(videoUrl, null);
    api.cache.set(channelUrl, null);
    api.cache.set(handleUrl, null);

    RecordingButtonManager.prepareAddButton(makeVideoData(), videoUrl, null, 'BqwuVeOW-rc');
    RecordingButtonManager._submitButton.element.dispatchEvent('pointerdown');

    assert.equal(api.cache.has(videoUrl), false, 'Video URL must be invalidated');
    assert.equal(api.cache.has(channelUrl), false, 'Unlinked channel URL must be invalidated when artistMbid is null');
    assert.equal(api.cache.has(handleUrl), false, 'Unlinked handle URL must be invalidated when artistMbid is null');

    const clickLog = infoLogs.find(args => args[1]?.event === 'action_button_clicked');
    assert.ok(clickLog);
    assert.deepEqual(Array.from(clickLog[1].urlsToInvalidate), [videoUrl, channelUrl, handleUrl]);
});

test('update_length click invalidates canonicalYtUrl while preserving linked channel cache', () => {
    const { RecordingButtonManager, YouTubeMusicBrainzImporter, infoLogs } = loadYouTubeImporter();
    const api = YouTubeMusicBrainzImporter._mbApi;

    const videoUrl = 'https://www.youtube.com/watch?v=BqwuVeOW-rc';
    const channelUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';

    api.cache.set(videoUrl, { id: 'u-vid', relations: [] });
    api.cache.set(channelUrl, { id: 'u-ch', relations: [{ 'target-type': 'artist', artist: { id: 'artist-1', name: 'Astra Blue' } }] });

    const rels = [{
        'type-id': '7e41ef12-a124-4324-afdb-fdbae687a89c',
        'target-type': 'recording',
        recording: { id: 'rec-1', title: 'FABLE-OUS', length: null },
    }];

    const result = RecordingButtonManager.displayExistingButton(rels, 'u-vid', makeVideoData(), videoUrl);
    assert.equal(result.outcome, 'update_length');

    const anchor = RecordingButtonManager.container.querySelector('a');
    assert.ok(anchor, 'Expected Update Length anchor element');
    anchor.dispatchEvent('pointerdown');

    assert.equal(api.cache.has(videoUrl), false, 'Clicking Update Length must invalidate canonicalYtUrl');
    assert.equal(api.cache.has(channelUrl), true, 'Channel cache must remain untouched');

    const clickLog = infoLogs.find(args => args[1]?.event === 'action_button_clicked' && args[1]?.action === 'update_length');
    assert.ok(clickLog, 'Expected action_button_clicked telemetry for update_length');
    assert.deepEqual(Array.from(clickLog[1].urlsToInvalidate), [videoUrl]);
});

test('video page renders error button and logs status "error" when video URL lookup fails transiently (503 / network)', async () => {
    const { YouTubeMusicBrainzImporter, RecordingButtonManager, DOMScanner, infoLogs } = loadYouTubeImporter();
    const videoUrl = 'https://www.youtube.com/watch?v=eTArfoeeUcw';
    const channelUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';

    const err503 = new Error('503 Service Unavailable (rate limit or server overloaded)');
    err503.status = 503;
    err503.apiName = 'MusicBrainz API';

    const mbResults = new Map([
        [videoUrl, null],
        [channelUrl, { id: 'u-ch', relations: [{ 'target-type': 'artist', artist: { id: 'artist-1', name: 'Astra Blue' } }] }],
    ]);
    mbResults.sources = new Map([[videoUrl, 'network'], [channelUrl, 'cache']]);
    mbResults.errors = new Map([[videoUrl, err503]]);
    mbResults.diagnostics = { requests: 1, retries: 4, rateLimitWaitMs: 0, retryBackoffWaitMs: 15000, networkDurationMs: 200, errors: ['Attempt 1/5 failed'] };

    const ytData = makeVideoData({ videoId: 'eTArfoeeUcw' });
    const actionResult = await YouTubeMusicBrainzImporter._handleRecordingImport(
        ytData, videoUrl, channelUrl, mbResults, mbResults.get(videoUrl), 'artist-1', null, null
    );

    assert.equal(actionResult.outcome, 'error');
    assert.equal(actionResult.buttonVariant, 'error');
    const btn = RecordingButtonManager.container.querySelector('button');
    assert.equal(btn.textContent, 'MusicBrainz API Rate Limit / Server Error');

    DOMScanner.logVideoSummary({
        ytData,
        canonicalYtUrl: videoUrl,
        urlsToQuery: [videoUrl, channelUrl],
        mbResults,
        cachedUrlMap: new Map([[videoUrl, false], [channelUrl, true]]),
        outcome: actionResult.outcome,
        actionResult,
        timing: { totalDurationMs: 100 },
    });

    const summary = infoLogs.find(args => args[1]?.event === 'video_processed')[1];
    assert.equal(summary.outcome, 'error');
    assert.equal(summary.musicbrainzLookups[0].status, 'error');
    assert.match(summary.musicbrainzLookups[0].error, /503/);
    assert.equal(summary.musicbrainzLookups[1].status, 'linked');
});

test('video page renders Add Recording when only channel URL failed transiently, and marks only channel URL as status "error"', async () => {
    const { YouTubeMusicBrainzImporter, DOMScanner, infoLogs } = loadYouTubeImporter();
    const videoUrl = 'https://www.youtube.com/watch?v=BqwuVeOW-rc';
    const channelUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';

    const netErr = new Error('Network error');
    netErr.status = 0;
    netErr.apiName = 'MusicBrainz API';

    const mbResults = new Map([
        [videoUrl, null],
        [channelUrl, null],
    ]);
    mbResults.sources = new Map([[videoUrl, 'cache'], [channelUrl, 'network']]);
    mbResults.errors = new Map([[channelUrl, netErr]]);

    const ytData = makeVideoData();
    const actionResult = await YouTubeMusicBrainzImporter._handleRecordingImport(
        ytData, videoUrl, channelUrl, mbResults, null, null, null, null
    );

    assert.equal(actionResult.outcome, 'unlinked_add_recording');

    DOMScanner.logVideoSummary({
        ytData,
        canonicalYtUrl: videoUrl,
        urlsToQuery: [videoUrl, channelUrl],
        mbResults,
        cachedUrlMap: new Map([[videoUrl, true], [channelUrl, false]]),
        outcome: actionResult.outcome,
        actionResult,
        timing: { totalDurationMs: 50 },
    });

    const summary = infoLogs.find(args => args[1]?.event === 'video_processed')[1];
    assert.equal(summary.musicbrainzLookups[0].status, 'unlinked');
    assert.equal(summary.musicbrainzLookups[1].status, 'error');
});

test('channel page renders error button instead of Add to MB when all channel URLs fail transiently', async () => {
    const { YouTubeMusicBrainzImporter, ChannelButtonManager, DOMScanner, InnertubeExtractor, document, infoLogs } = loadYouTubeImporter({
        href: 'https://www.youtube.com/@Astrablueai',
    });

    const dock = document.createElement('div');
    document.body.appendChild(dock);
    DOMScanner.getChannelAnchorElement = async () => dock;

    const canonicalUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';
    const handleUrl = 'https://www.youtube.com/@Astrablueai';

    InnertubeExtractor.extractChannelData = async () => ({
        data: {
            channelId: 'UCpIFBmAOdvdvDIKjWF_RzQw',
            handle: '@Astrablueai',
            channelTitle: 'Astra Blue',
            canonicalUrl,
            handleUrl,
            externalLinks: [],
            resolutionSource: 'innertube_browse',
        },
        durationMs: 10,
        source: 'innertube_browse',
        error: null,
    });

    const err503 = new Error('503 Service Unavailable (rate limit or server overloaded)');
    err503.status = 503;
    err503.apiName = 'MusicBrainz API';

    const mbResults = new Map([[canonicalUrl, null], [handleUrl, null]]);
    mbResults.sources = new Map([[canonicalUrl, 'network'], [handleUrl, 'network']]);
    mbResults.errors = new Map([[canonicalUrl, err503], [handleUrl, err503]]);
    mbResults.diagnostics = { requests: 1, retries: 4, rateLimitWaitMs: 0, retryBackoffWaitMs: 15000, networkDurationMs: 100, errors: ['503'] };

    YouTubeMusicBrainzImporter.lookupMbUrls = async () => mbResults;

    const controller = new AbortController();
    await YouTubeMusicBrainzImporter._performChannelUpdate('/@Astrablueai', controller.signal);

    assert.equal(ChannelButtonManager._mainButton.textSpan.textContent, 'MusicBrainz API Rate Limit / Server Error');

    const summary = infoLogs.find(args => args[1]?.event === 'channel_processed')[1];
    assert.equal(summary.outcome, 'error');
    assert.equal(summary.musicbrainzLookups[0].status, 'error');
    assert.equal(summary.musicbrainzLookups[1].status, 'error');
});

test('_handleRecordingImport unexpected exception fallback reports buttonVariant "error" (not "alert")', async () => {
    const { YouTubeMusicBrainzImporter } = loadYouTubeImporter();
    const badYtData = { id: 'bad', snippet: null }; // triggers TypeError in prepareAddButton
    const mbResults = new Map();
    mbResults.errors = new Map();

    const result = await YouTubeMusicBrainzImporter._handleRecordingImport(
        badYtData, 'https://www.youtube.com/watch?v=bad', null, mbResults, null, null, null, null
    );

    assert.equal(result.outcome, 'error');
    assert.equal(result.buttonVariant, 'error');
});

test('video error button is clickable and retries triggerUpdate(videoId) on click', async () => {
    const { YouTubeMusicBrainzImporter, RecordingButtonManager } = loadYouTubeImporter();
    const videoId = 'uRnDOEGUZ08';
    const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const err503 = new Error('503 Service Unavailable (rate limit or server overloaded)');
    err503.status = 503;
    err503.apiName = 'MusicBrainz API';

    const mbResults = new Map([[videoUrl, null]]);
    mbResults.errors = new Map([[videoUrl, err503]]);

    const retriedVideoIds = [];
    YouTubeMusicBrainzImporter.triggerUpdate = (id) => { retriedVideoIds.push(id); };

    const ytData = makeVideoData({ videoId });
    await YouTubeMusicBrainzImporter._handleRecordingImport(
        ytData, videoUrl, null, mbResults, null, null, null, null
    );

    const btn = RecordingButtonManager.container.querySelector('button');
    assert.ok(btn, 'Expected error button element');
    assert.equal(btn.disabled, false, 'Retryable video error button must be enabled');
    assert.match(btn.title, /Click to retry/i);

    btn.dispatchEvent('click', { preventDefault() {} });
    assert.deepEqual(retriedVideoIds, [videoId], 'Clicking error button must re-trigger update for videoId');
    assert.equal(btn.disabled, true, 'Button should enter pending/disabled state immediately on retry click');
});

test('channel error button is clickable, retries triggerChannelUpdate, and clears retry handler once resolved', async () => {
    const { YouTubeMusicBrainzImporter, ChannelButtonManager, DOMScanner, InnertubeExtractor, document } = loadYouTubeImporter({
        href: 'https://www.youtube.com/@Astrablueai',
    });

    const dock = document.createElement('div');
    document.body.appendChild(dock);
    DOMScanner.getChannelAnchorElement = async () => dock;

    const canonicalUrl = 'https://www.youtube.com/channel/UCpIFBmAOdvdvDIKjWF_RzQw';
    const handleUrl = 'https://www.youtube.com/@Astrablueai';

    InnertubeExtractor.extractChannelData = async () => ({
        data: {
            channelId: 'UCpIFBmAOdvdvDIKjWF_RzQw',
            handle: '@Astrablueai',
            channelTitle: 'Astra Blue',
            canonicalUrl,
            handleUrl,
            externalLinks: [],
            resolutionSource: 'innertube_browse',
        },
        durationMs: 10,
        source: 'innertube_browse',
        error: null,
    });

    const err503 = new Error('503 Service Unavailable (rate limit or server overloaded)');
    err503.status = 503;
    err503.apiName = 'MusicBrainz API';

    const mbResults = new Map([[canonicalUrl, null], [handleUrl, null]]);
    mbResults.errors = new Map([[canonicalUrl, err503], [handleUrl, err503]]);
    YouTubeMusicBrainzImporter.lookupMbUrls = async () => mbResults;

    let retryCount = 0;
    YouTubeMusicBrainzImporter.triggerChannelUpdate = () => { retryCount++; };

    // Simulate a prior href on the reused channel anchor button before error
    ChannelButtonManager._mainButton.update({ href: '//musicbrainz.org/artist/old-id', disabled: false });

    const controller = new AbortController();
    await YouTubeMusicBrainzImporter._performChannelUpdate('/@Astrablueai', controller.signal);

    const anchor = ChannelButtonManager._mainButton.element;
    assert.equal(anchor.classList.contains('disabled'), false, 'Retryable channel error button must not be disabled');
    assert.equal(anchor.href, '', 'Retryable channel error button must clear stale href');
    assert.equal(anchor.getAttribute('role'), 'button');
    assert.match(anchor.title, /Click to retry/i);

    let prevented = false;
    anchor.dispatchEvent('click', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(retryCount, 1, 'Clicking channel error button must trigger channel retry');

    // Once resolved to a linked entity, clicking the link must NOT re-trigger retry
    ChannelButtonManager.displayLinkedEntity('artist', 'artist-1', 'Astra Blue');
    assert.equal(anchor.getAttribute('role'), null, 'Resolved link must not retain role=button');
    anchor.dispatchEvent('click', { preventDefault() {} });
    assert.equal(retryCount, 1, 'Resolved channel button must not retain stale retry click handler');
});

test('non-retryable displayError without callback remains disabled', () => {
    const { PlaylistButtonManager } = loadYouTubeImporter();
    PlaylistButtonManager.displayError('No tracks found');
    const btn = PlaylistButtonManager.container.querySelector('button');
    assert.ok(btn);
    assert.equal(btn.disabled, true);
    assert.equal(btn.title, 'No tracks found');
});
