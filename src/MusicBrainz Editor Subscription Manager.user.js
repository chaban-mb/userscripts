// ==UserScript==
// @name        MusicBrainz: Editor Subscription Manager
// @namespace   https://musicbrainz.org/user/chaban
// @version     0.4.2
// @description Manages subscriptions, tracks name changes and detects deleted users.
// @tag         ai-created
// @author      chaban
// @license     MIT
// @homepageURL https://github.com/chaban-mb/userscripts
// @supportURL  https://github.com/chaban-mb/userscripts/issues
// @match       *://*.musicbrainz.org/user/*
// @match       *://*.musicbrainz.eu/user/*
// @connect     self
// @grant       GM.xmlHttpRequest
// @grant       GM.addStyle
// @grant       GM.getValue
// @grant       GM.setValue
// @grant       GM.deleteValue
// @grant       unsafeWindow
// @updateURL   https://github.com/chaban-mb/userscripts/raw/main/src/MusicBrainz%20Editor%20Subscription%20Manager.user.js
// @downloadURL https://github.com/chaban-mb/userscripts/raw/main/src/MusicBrainz%20Editor%20Subscription%20Manager.user.js
// ==/UserScript==

(function () {
    'use strict';

    // #region Configuration & Constants
    const SCRIPT_NAME = GM.info.script.name;
    const SCRIPT_KEY = 'UserJS.MusicBrainz.EditorSubscriptionManager';
    const CACHE_KEY = `${SCRIPT_KEY}.Cache`;
    const SETTINGS_KEY = `${SCRIPT_KEY}.Settings`;

    const CACHE_TTL_DAYS = 7;
    const CONCURRENCY_LIMIT = 1;
    const RATE_LIMIT_DELAY_MS = 1000;
    const MAX_RETRIES = 5;
    const MAX_RETRY_WAIT_MS = 120000;
    const MAX_RESET_DELTA_MS = 60000;
    const EDITORS_PER_PAGE = 100;
    const SPAMMER_TEXT = 'This user was blocked and their profile is hidden';
    const REAL_UNKNOWN_EDITOR_ID = '51077';

    function createEl(tag, attrs = {}, ...children) {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) {
            if (v == null) continue;
            if (k === 'className') node.className = v;
            else if (k === 'style' && typeof v === 'string') node.style.cssText = v;
            else if (k.startsWith('dataset') && typeof v === 'object') Object.assign(node.dataset, v);
            else if (k in node) node[k] = v;
            else node.setAttribute(k, v);
        }
        for (const child of children) {
            if (child != null) node.append(child);
        }
        return node;
    }

    function createStatusSpan(text, color, bold = false) {
        return createEl(bold ? 'b' : 'span', { style: `color:${color}` }, text);
    }

    const COLUMNS = [
        {
            id: 'select',
            header: () => createEl('input', { type: 'checkbox', id: 'esm-select-all' }),
            className: 'col-cb',
            render: (e) => createEl('input', { type: 'checkbox', className: 'esm-select-row', dataset: { id: e.id } }),
            sortable: false
        },
        {
            id: 'name',
            header: 'Name',
            getValue: (e) => e.name.toLowerCase(),
            render: (e) => {
                const frag = document.createDocumentFragment();
                frag.append(
                    createEl('a', { href: getProfileUrl(e.name), target: '_blank' }, createEl('b', {}, e.name))
                );
                if (e.previousNames?.length) {
                    frag.append(
                        document.createElement('br'),
                        createEl('span', { className: 'esm-aka', title: 'Known aliases' }, `aka: ${e.previousNames.join(', ')}`)
                    );
                }
                return frag;
            }
        },
        {
            id: 'userType',
            header: 'Type',
            getValue: (e) => e.userType || '',
            render: (e) => e.userType || ''
        },
        {
            id: 'accepted',
            header: 'Acc.',
            className: 'esm-num',
            getValue: (e) => e.acceptedEdits || 0,
            render: (e) => (e.acceptedEdits || 0).toLocaleString()
        },
        {
            id: 'rejected',
            header: 'Rej.',
            className: 'esm-num',
            getValue: (e) => e.rejectedEdits || 0,
            render: (e) => {
                const val = e.rejectedEdits || 0;
                return val > 0 ? createEl('span', { className: 'esm-warn' }, val.toLocaleString()) : String(val);
            }
        },
        {
            id: 'rate',
            header: '% Rej.',
            className: 'esm-num',
            getValue: (e) => e.rejectionRate || 0,
            render: (e) => {
                const val = e.rejectionRate || 0;
                const cls = val > 10 ? 'esm-bad-stat' : '';
                return createEl('span', { className: cls }, `${val.toFixed(1)}%`);
            }
        },
        {
            id: 'lastEdit',
            header: 'Last Edit',
            getValue: (e) => e.lastEditDate || '',
            render: (e) => e.lastEditDate ? new Date(e.lastEditDate).toLocaleDateString() : 'N/A'
        },
        {
            id: 'since',
            header: 'Registered',
            getValue: (e) => e.memberSince || '',
            render: (e) => e.memberSince ? new Date(e.memberSince).toLocaleDateString() : 'N/A'
        },
        {
            id: 'cache',
            header: 'Cache',
            getValue: (e) => e.lastUpdated || 0,
            render: (e) => {
                if (!e.lastUpdated) return '';
                const age = (Date.now() - e.lastUpdated) / 86400000;
                return createEl('span', { className: age > CACHE_TTL_DAYS ? 'esm-stale' : 'esm-fresh' }, age < 0.1 ? 'Fresh' : `${age.toFixed(1)}d`);
            }
        },
        {
            id: 'restrictions',
            header: 'Restrictions',
            getValue: (e) => e.restrictions || '',
            render: (e) => e.restrictions ? createStatusSpan(e.restrictions, 'darkorange', true) : ''
        },
        {
            id: 'status',
            header: 'Status',
            getValue: (e) => {
                if (e.isDeleted) return 1;
                if (e.isSpammer) return 2;
                if (e.isLost) return 3;
                if (e.error) return 4;
                if (!e.isSubscribed) return 5;
                return 6;
            },
            render: (e) => {
                if (e.isDeleted) {
                    return e.isSubscribed ? createStatusSpan('DELETED', 'darkred', true) : createStatusSpan('Visited (Deleted)', '#666');
                }
                if (e.isSpammer) return createStatusSpan('SPAMMER', 'red', true);
                if (e.isLost) return createStatusSpan('LOST SUB', 'orange', true);
                if (!e.isSubscribed) return createStatusSpan('Visited Only', '#666');
                if (e.error) return `ERR: ${e.error}`;
                return createStatusSpan('Active', 'green');
            }
        }
    ];

    let allEditorData = [];
    const sortState = { key: 'status', asc: true };
    // #endregion

    // #region Logging
    function log(msg, ...args) {
        console.log(`[${SCRIPT_NAME}] ${msg}`, ...args);
    }
    function error(msg, ...args) {
        console.error(`[${SCRIPT_NAME}] ${msg}`, ...args);
    }
    // #endregion

    // #region Network & Parsing Utilities
    let _requestQueue = Promise.resolve();
    let _nextAvailableRequestTime = 0;

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function parseResponseHeaders(headerStr) {
        const headers = {};
        if (!headerStr) return headers;
        for (const line of String(headerStr).split(/\r?\n/)) {
            const idx = line.indexOf(':');
            if (idx <= 0) continue;
            const key = line.slice(0, idx).trim().toLowerCase();
            const val = line.slice(idx + 1).trim();
            if (key) headers[key] = val;
        }
        return headers;
    }

    function parseServerNowMs(headers, fallbackMs) {
        const serverDateMs = headers.date ? Date.parse(headers.date) : NaN;
        return Number.isNaN(serverDateMs) ? fallbackMs : serverDateMs;
    }

    function parseRetryAfterMs(headers, responseTime) {
        const raw = headers['retry-after'];
        if (raw === undefined) return null;
        const trimmed = raw.trim();
        if (!trimmed) return null;
        if (/^\d+$/.test(trimmed)) {
            const secs = parseInt(trimmed, 10);
            return Math.min(secs * 1000, MAX_RETRY_WAIT_MS);
        }
        const targetMs = Date.parse(trimmed);
        if (Number.isNaN(targetMs)) return null;
        const serverNowMs = parseServerNowMs(headers, responseTime);
        const deltaMs = targetMs - serverNowMs;
        return Math.max(0, Math.min(deltaMs, MAX_RETRY_WAIT_MS));
    }

    function computeNextAvailableTime(headers, responseTime) {
        let nextTime = responseTime + RATE_LIMIT_DELAY_MS;
        const retryAfterMs = parseRetryAfterMs(headers, responseTime);
        if (retryAfterMs !== null && retryAfterMs > 0) {
            nextTime = Math.max(nextTime, responseTime + retryAfterMs);
        }
        const remainingRaw = headers['x-ratelimit-remaining'];
        const resetRaw = headers['x-ratelimit-reset'];
        if (remainingRaw !== undefined && resetRaw !== undefined) {
            const remaining = parseInt(remainingRaw, 10);
            const resetSec = parseInt(resetRaw, 10);
            if (!Number.isNaN(remaining) && remaining <= 0 && !Number.isNaN(resetSec)) {
                const serverNowMs = parseServerNowMs(headers, responseTime);
                const rawDeltaMs = (resetSec * 1000) - serverNowMs;
                const clampedDeltaMs = Math.max(0, Math.min(rawDeltaMs, MAX_RESET_DELTA_MS));
                nextTime = Math.max(nextTime, responseTime + clampedDeltaMs);
            }
        }
        return nextTime;
    }

    function enqueueRateLimited(taskFn) {
        const run = async () => {
            const waitMs = _nextAvailableRequestTime - Date.now();
            if (waitMs > 0) {
                await sleep(waitMs);
            }
            _nextAvailableRequestTime = Math.max(_nextAvailableRequestTime, Date.now() + RATE_LIMIT_DELAY_MS);
            return taskFn();
        };
        const resultPromise = _requestQueue.then(run, run);
        _requestQueue = resultPromise.catch(() => {});
        return resultPromise;
    }

    function sendXhr(method, resolvedUrl) {
        return new Promise((resolve) => {
            GM.xmlHttpRequest({
                method,
                url: resolvedUrl,
                onload: (res) => resolve({ ok: true, res, responseTime: Date.now() }),
                onerror: () => resolve({ ok: false, res: null, responseTime: Date.now() })
            });
        });
    }

    function notifyRetryWait(onRetryWait, attempt, maxRetries, waitMs, status) {
        if (typeof onRetryWait === 'function') {
            onRetryWait(attempt, maxRetries, waitMs, status);
            return;
        }
        const el = document.getElementById('esm-progress');
        if (el && el.style.display !== 'none') {
            const label = status ? `HTTP ${status}` : 'Network error';
            el.textContent = `Rate limited (${label}) — retrying in ${(waitMs / 1000).toFixed(1)}s (attempt ${attempt}/${maxRetries})...`;
        }
    }

    /**
     * @summary Rate-limited, retrying wrapper for GM.xmlHttpRequest.
     * @param {string} method - HTTP method (GET, POST).
     * @param {string} url - Target URL.
     * @param {object} [options] - Optional behavior settings.
     * @param {boolean} [options.parseHtml=true] - Whether to parse GET HTML responses into a Document.
     * @param {Function|null} [options.onRetryWait=null] - Optional callback invoked before a retry wait.
     * @returns {Promise<{status: number, doc: Document|null, finalUrl: string}>} Response details including parsed DOM if applicable.
     */
    async function request(method, url, { parseHtml = true, onRetryWait = null } = {}) {
        const resolvedUrl = new URL(url, location.origin).href;

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            const outcome = await enqueueRateLimited(() => sendXhr(method, resolvedUrl));
            const { responseTime } = outcome;
            let status = null;
            let headers = {};

            if (outcome.ok) {
                const res = outcome.res;
                status = res.status;
                headers = parseResponseHeaders(res.responseHeaders);
                _nextAvailableRequestTime = Math.max(
                    _nextAvailableRequestTime,
                    computeNextAvailableTime(headers, responseTime)
                );

                if (status === 404) {
                    return { status: 404, doc: null, finalUrl: res.finalUrl };
                }
                if (status >= 200 && status < 400) {
                    const doc = method === 'GET' && parseHtml && res.responseText
                        ? new DOMParser().parseFromString(res.responseText, 'text/html')
                        : null;
                    return { status, doc, finalUrl: res.finalUrl };
                }
                if (status !== 429 && status !== 503 && status !== 408) {
                    throw new Error(`HTTP ${status}`);
                }
            }

            if (attempt >= MAX_RETRIES) {
                throw new Error(status ? `HTTP ${status}` : 'Network error');
            }

            const retryAfterMs = parseRetryAfterMs(headers, responseTime);
            const waitMs = (retryAfterMs !== null && retryAfterMs > 0)
                ? Math.max(retryAfterMs, RATE_LIMIT_DELAY_MS) + Math.floor(Math.random() * 250)
                : Math.min(RATE_LIMIT_DELAY_MS * Math.pow(2, attempt), MAX_RETRY_WAIT_MS) + Math.floor(Math.random() * 500);

            _nextAvailableRequestTime = Math.max(_nextAvailableRequestTime, responseTime + waitMs);
            notifyRetryWait(onRetryWait, attempt + 1, MAX_RETRIES, waitMs, status);
        }

        throw new Error('Request failed');
    }

    async function requestGet(url) {
        const res = await request('GET', url, { parseHtml: false });
        if (res.status === 404) {
            throw new Error('HTTP 404');
        }
    }

    function parseStatNumber(text) {
        return text ? parseInt(text.replace(/,/g, '').match(/^(-?\d+)/)?.[1] || 0, 10) : 0;
    }

    function getProfileUrl(name) {
        return `/user/${encodeURIComponent(name)}`;
    }

    function getSelfEditor(doc = document) {
        const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : (typeof window !== 'undefined' ? window : null);
        const ctx = pageWin?.__MB__?.$c;
        if (ctx && typeof ctx === 'object') {
            if (ctx.user && ctx.user.id != null) {
                return { id: String(ctx.user.id), name: String(ctx.user.name || '') };
            }
            return null;
        }
        const link = doc.querySelector('div.header ul.menu li.account > ul > li > a[href^="/user/"]');
        const href = link?.getAttribute('href') || '';
        const match = href.match(/^\/user\/([^/?#]+)$/);
        return match ? { id: null, name: decodeURIComponent(match[1]) } : null;
    }

    function isSelfEditor(editor, self = getSelfEditor()) {
        if (!self || !editor) return false;
        if (self.id != null && editor.id != null) {
            return String(editor.id) === self.id;
        }
        if (self.name && editor.name) {
            return editor.name.toLowerCase() === self.name.toLowerCase();
        }
        return false;
    }

    function isViewingOwnAccountPage(doc = document) {
        if (doc.querySelector('#page .tabs a[href="/account/edit"]')) return true;
        if (doc.querySelector('#page .tabs')) return false;
        const self = getSelfEditor(doc);
        if (!self?.name) return false;
        const match = location.pathname.match(/^\/user\/([^/]+)/);
        return Boolean(match && decodeURIComponent(match[1]).toLowerCase() === self.name.toLowerCase());
    }

    /**
     * @summary Scrapes detailed edit and vote statistics from an editor's profile DOM.
     * @param {Document} doc - The parsed profile page DOM.
     * @returns {object} Scraped statistics object.
     */
    function scrapeStats(doc) {
        const stats = { edits: {}, votes: {}, added: {}, secondary: {} };
        doc.querySelectorAll('table.statistics').forEach(table => {
            const header = table.querySelector('thead th')?.textContent || '';
            const type = header.includes('Edits') ? 'edits' : header.includes('Added') ? 'added' : header.includes('Tags') ? 'secondary' : null;

            if (type) {
                table.querySelectorAll('tbody tr').forEach(row => {
                    const k = row.querySelector('th')?.textContent.trim();
                    const v = row.querySelector('td')?.textContent;
                    if (k && v) stats[type][k] = parseStatNumber(v);
                });
            } else if (header.includes('Votes')) {
                table.querySelectorAll('tbody tr').forEach(row => {
                    const cells = row.querySelectorAll('td, th');
                    if (cells.length >= 3) stats.votes[cells[0].textContent.trim()] = parseStatNumber(cells[2].textContent);
                });
            }
        });
        return stats;
    }

    /**
     * @summary Parses the profile DOM to extract Editor properties and state.
     * @param {Document} doc - The parsed profile page DOM.
     * @param {string} url - The URL the DOM was fetched from.
     * @param {string|null} [forceId=null] - Optional forced ID to use.
     * @returns {object} The Editor object containing parsed data.
     */
    function parseProfile(doc, url, forceId = null) {
        const name = doc.querySelector('h1 a bdi')?.textContent.trim() || '';
        const pageText = doc.getElementById('page')?.textContent || '';
        const isSpammer = pageText.includes(SPAMMER_TEXT);
        const hasProfileInfo = doc.querySelectorAll('.profileinfo th').length > 0;
        const titleText = doc.querySelector('title')?.textContent || '';
        const redirectedOffUser = Boolean(url && /^https?:\/\//i.test(url) && !/\/user\//i.test(url));

        if (redirectedOffUser || !name || (!hasProfileInfo && !isSpammer)) {
            const fullText = `${titleText} ${doc.body?.textContent || pageText}`;
            const isAuthOrChallenge = redirectedOffUser || /sign in|log in|making sure you.?re not a bot|anubis|proof[- ]of[- ]work|just a moment|checking your browser/i.test(fullText);
            return {
                id: forceId || null,
                error: isAuthOrChallenge ? 'Blocked by login or anti-bot challenge' : 'Invalid profile response',
                ...(isAuthOrChallenge ? { isAuthOrChallenge: true } : {})
            };
        }

        const docId = getEditorId(doc);
        if (forceId && docId && String(docId) !== String(forceId)) {
            return {
                id: String(forceId),
                error: 'Profile ID mismatch',
                idMismatch: true,
                fetchedId: String(docId)
            };
        }

        const id = forceId || docId;
        if (!id) return { id: null, error: 'No ID found' };

        const hasUnsubLink = !!doc.querySelector('a[href*="/subscriptions/editor/remove"]');
        const hasSubLink = !!doc.querySelector('a[href*="/subscriptions/editor/add"]');
        const isSubscribed = hasUnsubLink ? true : (hasSubLink ? false : undefined);

        const isDeleted = pageText.includes('user has been deleted') || name.startsWith('Deleted Editor #');

        const editor = {
            id, name,
            isSpammer,
            isDeleted: isDeleted,
            isSubscribed,
            isLost: hasUnsubLink ? false : undefined,
            stats: scrapeStats(doc),
            acceptedEdits: 0, rejectedEdits: 0, rejectionRate: 0,
            lastUpdated: Date.now()
        };

        if (editor.isSpammer || editor.isDeleted) {
            if (editor.isDeleted) {
                editor.userType = 'Deleted user';
                editor.restrictions = undefined;
            }
            // Even if deleted, try to populate stats if available
            if (editor.stats.edits) {
                editor.acceptedEdits = editor.stats.edits['Accepted'] || 0;
                editor.rejectedEdits = editor.stats.edits['Voted down'] || 0;
                const total = editor.acceptedEdits + editor.rejectedEdits;
                if (total > 0) editor.rejectionRate = (editor.rejectedEdits / total) * 100;
            }
            return editor;
        }

        const getMeta = (label) => [...doc.querySelectorAll('.profileinfo th')].find(th => th.textContent.trim() === label)?.nextElementSibling;

        editor.restrictions = getMeta('Restrictions:')?.textContent.replace(/\s+/g, ' ').trim() || undefined;
        const dateStr = getMeta('Member since:')?.textContent.trim();
        if (dateStr) editor.memberSince = new Date(dateStr).toISOString();

        const typeNode = getMeta('User type:');
        if (typeNode) {
            const clone = typeNode.cloneNode(true);
            clone.querySelector('a[href*="nominate"]')?.remove();
            editor.userType = clone.textContent.replace(/\s+/g, ' ').replace(/\(\s*\)/g, '').trim();
            if (editor.userType.includes('Deleted user')) {
                editor.isDeleted = true;
                editor.userType = 'Deleted user';
                editor.restrictions = undefined;
            }
        }

        // Stats Logic
        editor.acceptedEdits = editor.stats.edits?.['Accepted'] || 0;
        editor.rejectedEdits = editor.stats.edits?.['Voted down'] || 0;
        const total = editor.acceptedEdits + editor.rejectedEdits;
        if (total > 0) editor.rejectionRate = (editor.rejectedEdits / total) * 100;

        return editor;
    }

    function getEditorId(doc) {
        const subLinks = [
            doc.querySelector('a[href*="/subscriptions/editor/remove"]')?.href, // Subscribed
            doc.querySelector('a[href*="/subscriptions/editor/add"]')?.href     // Not subscribed
        ];

        for (const h of subLinks) {
            const m = h?.match(/[?&]id=(\d+)/);
            if (m) return m[1];
        }
        return null;
    }

    function stripInternalFields(obj) {
        const { reason, profileUrl, error: _err, isAuthOrChallenge, idMismatch, fetchedId, ...clean } = obj;
        return clean;
    }

    /**
     * @summary Fully fetches and parses an editor's profile and edits page.
     * @param {object} basicInfo - Basic editor info object.
     * @param {boolean} [allowResolve=true] - Whether to attempt ID/deleted-profile resolution on 404 or ID mismatch.
     * @returns {Promise<object>} The fully populated Editor object or error state.
     */
    async function fetchEditorFull(basicInfo, allowResolve = true) {
        const mergedPreviousNames = (currentName) => {
            const names = new Set(basicInfo.previousNames || []);
            if (basicInfo.name && basicInfo.name !== currentName) {
                names.add(basicInfo.name);
            }
            names.delete(currentName);
            return names.size > 0 ? [...names] : undefined;
        };

        const resolveById = async () => {
            const deletedName = basicInfo.id ? `Deleted Editor #${basicInfo.id}` : basicInfo.name;
            if (allowResolve && basicInfo.id) {
                if (basicInfo.name !== deletedName) {
                    const delUrl = getProfileUrl(deletedName);
                    const { status: delStatus, doc: delDoc, finalUrl: delFinalUrl } = await request('GET', delUrl);
                    if (delStatus === 200 && delDoc) {
                        const parsed = parseProfile(delDoc, delFinalUrl || delUrl, basicInfo.id);
                        if (parsed.isAuthOrChallenge) {
                            return { ...stripInternalFields(basicInfo), error: parsed.error, isAuthOrChallenge: true };
                        }
                        if (!parsed.error) {
                            const prevNames = mergedPreviousNames(parsed.name);
                            if (prevNames) parsed.previousNames = prevNames;
                            return parsed;
                        }
                    }
                }

                const recovered = await tryResolveEditorById(basicInfo.id);
                if (recovered && recovered.name && recovered.name !== basicInfo.name) {
                    const prevNames = mergedPreviousNames(recovered.name);
                    return fetchEditorFull({
                        ...stripInternalFields(basicInfo),
                        id: recovered.id,
                        name: recovered.name,
                        ...(prevNames ? { previousNames: prevNames } : {})
                    }, false);
                }
            }
            return null;
        };

        try {
            const profileUrl = getProfileUrl(basicInfo.name);
            const { status, doc, finalUrl } = await request('GET', profileUrl);

            if (status === 404) {
                const resolved = await resolveById();
                if (resolved) return resolved;

                const deletedName = basicInfo.id ? `Deleted Editor #${basicInfo.id}` : basicInfo.name;
                const prevNames = mergedPreviousNames(deletedName);
                return {
                    ...stripInternalFields(basicInfo),
                    name: deletedName,
                    ...(prevNames ? { previousNames: prevNames } : {}),
                    isDeleted: true,
                    isSubscribed: false,
                    isLost: false,
                    userType: 'Deleted user',
                    lastUpdated: Date.now()
                };
            }

            if (!doc) {
                return { ...stripInternalFields(basicInfo), error: 'Invalid profile response' };
            }

            const effectiveUrl = finalUrl || profileUrl;
            const data = parseProfile(doc, effectiveUrl, basicInfo.id);

            if (data.idMismatch) {
                const resolved = await resolveById();
                if (resolved) return resolved;
                return { ...stripInternalFields(basicInfo), error: data.error };
            }

            if (data.error) {
                return {
                    ...stripInternalFields(basicInfo),
                    error: data.error,
                    ...(data.isAuthOrChallenge ? { isAuthOrChallenge: true } : {})
                };
            }

            const prevNames = mergedPreviousNames(data.name);
            if (prevNames) data.previousNames = prevNames;

            if (data.isSpammer || data.isDeleted) return data;

            if ((data.stats.edits?.['Total'] || 0) > 0) {
                const { doc: editsDoc } = await request('GET', `${effectiveUrl}/edits`);
                if (editsDoc) {
                    const dateStr = editsDoc.querySelector('div.edit-header:not(.open) td.edit-expiration')?.lastChild?.textContent.trim();
                    if (dateStr) data.lastEditDate = new Date(dateStr).toISOString();
                    else if (editsDoc.querySelector('div.edit-header.open')) data.lastEditDate = new Date().toISOString();
                }
            }
            return data;
        } catch (e) { return { ...stripInternalFields(basicInfo), error: e.message }; }
    }

    async function tryResolveEditorById(id) {
        try {
            const url = `/search/edits?conditions.0.field=editor&conditions.0.operator=%3D&conditions.0.args.0=${id}`;
            const { doc } = await request('GET', url);
            if (!doc) return null;
            const userLink = doc.querySelector('.edit-list .subheader a[href^="/user/"]');
            if (userLink) {
                return { id, name: userLink.textContent.trim() };
            }
        } catch (e) { error(`Resolve ID failed:`, e); }
        return null;
    }

    /**
     * @summary Validates and parses an editor subscriptions list page response.
     * @param {{status: number, doc: Document|null, finalUrl?: string}} res - Response from request().
     * @returns {{expectedTotal: number, totalPages: number, stubs: Array<{id: string, name: string, isSubscribed: boolean}>}} Parsed page data.
     */
    function parseSubscriptionPage(res) {
        if (!res || res.status !== 200 || !res.doc) {
            throw new Error(`Failed to read subscriptions page (HTTP ${res?.status ?? 'unknown'}).`);
        }
        if (res.finalUrl && !/\/subscriptions\/editor(?:\?|$|#)/.test(res.finalUrl)) {
            throw new Error(`Unexpected redirect while reading subscriptions page (${res.finalUrl}).`);
        }
        const doc = res.doc;
        const h2 = doc.querySelector('#page > h2');
        if (!h2 || !h2.textContent.includes('Editor subscriptions')) {
            throw new Error('Subscriptions page markup was not recognized.');
        }

        const listItems = [...doc.querySelectorAll('#page > p + ul > li')];
        let expectedTotal = null;
        for (const li of listItems) {
            const match = li.textContent.match(/^\s*([\d,]+)\s+editors?\s*$/i);
            if (match) {
                expectedTotal = parseInt(match[1].replace(/,/g, ''), 10);
                break;
            }
        }

        if (expectedTotal === null) {
            const hasNoSubsMsg = [...doc.querySelectorAll('#page p')].some(p => p.textContent.trim() === 'No subscriptions.');
            const hasTableRows = doc.querySelectorAll('table.tbl tbody tr').length > 0;
            if (hasNoSubsMsg && !hasTableRows) {
                expectedTotal = 0;
            } else {
                throw new Error('Could not determine subscribed editor count.');
            }
        }

        let stubs = [];
        if (expectedTotal > 0) {
            const form = doc.querySelector('form[action*="/subscriptions/editor/remove"]') || doc.querySelector('#page form');
            if (!form) {
                throw new Error('Subscription management form not found (session may be logged out).');
            }
            stubs = [...form.querySelectorAll('tbody tr')].map(tr => ({
                id: (tr.querySelector('input[name="id"]') || tr.querySelector('input'))?.value,
                name: (tr.querySelector('a[href^="/user/"]') || tr.querySelector('a'))?.textContent.trim(),
                isSubscribed: true
            })).filter(x => x.id);

            if (stubs.length === 0) {
                throw new Error('Expected subscribed editors, but none were found on the page.');
            }
        }

        return {
            expectedTotal,
            totalPages: expectedTotal > 0 ? Math.ceil(expectedTotal / EDITORS_PER_PAGE) : 1,
            stubs
        };
    }
    // #endregion

    // #region Cache & Storage
    let _settings = null;
    let _cache = null;

    const storage = {
        init: async () => {
            _settings = { showVisited: false, ...(await GM.getValue(SETTINGS_KEY, {})) };
            _cache = (await GM.getValue(CACHE_KEY, {})) || {};
        },
        getSettings: () => _settings || { showVisited: false },
        saveSettings: (s) => {
            _settings = s;
            return GM.setValue(SETTINGS_KEY, s);
        },
        getCache: () => _cache || {},
        persist: () => GM.setValue(CACHE_KEY, _cache || {}),
        saveEditor: (e) => {
            if (isSelfEditor(e)) return Promise.resolve();
            if (!_cache) _cache = {};
            const prev = _cache[e.id];

            // Normalize: don't store profileUrl or internal queue/validation flags
            const { profileUrl, reason, isAuthOrChallenge, idMismatch, fetchedId, ...editorData } = e;

            if (editorData.error && prev) {
                const updated = { ...prev, error: editorData.error, lastUpdated: Date.now() };
                if (editorData.isSubscribed !== undefined) updated.isSubscribed = editorData.isSubscribed;
                if (editorData.isLost !== undefined) updated.isLost = editorData.isLost;
                delete updated.profileUrl;
                delete updated.reason;
                delete updated.isAuthOrChallenge;
                delete updated.idMismatch;
                delete updated.fetchedId;
                _cache[e.id] = updated;
                return GM.setValue(CACHE_KEY, _cache);
            }

            const merged = { ...prev, ...editorData, lastUpdated: Date.now() };
            delete merged.profileUrl;
            delete merged.reason;
            delete merged.isAuthOrChallenge;
            delete merged.idMismatch;
            delete merged.fetchedId;

            const preserveCorruptUnknown = (
                merged.name === 'Unknown' &&
                String(e.id) !== REAL_UNKNOWN_EDITOR_ID &&
                prev?.name &&
                prev.name !== 'Unknown'
            );
            if (preserveCorruptUnknown) {
                merged.name = prev.name;
                if (prev.previousNames?.length) merged.previousNames = [...prev.previousNames];
                else delete merged.previousNames;
            } else {
                const nameHistory = new Set([
                    ...(prev?.previousNames || []),
                    ...(editorData.previousNames || [])
                ]);
                if (prev?.name && prev.name !== editorData.name) {
                    nameHistory.add(prev.name);
                }
                nameHistory.delete(editorData.name);

                if (nameHistory.size > 0) {
                    merged.previousNames = [...nameHistory];
                } else {
                    delete merged.previousNames;
                }
            }

            // Preserve subscribed status if not explicitly set in the new object
            if (editorData.isSubscribed === undefined && prev) {
                merged.isSubscribed = prev.isSubscribed;
            }

            if (!editorData.error) {
                delete merged.error;
            }

            _cache[e.id] = merged;
            return GM.setValue(CACHE_KEY, _cache);
        },
        remove: (ids) => {
            if (!_cache) _cache = {};
            ids.forEach(id => delete _cache[id]);
            return GM.setValue(CACHE_KEY, _cache);
        }
    };

    async function pruneSelfFromCache(self = getSelfEditor()) {
        if (!self) return 0;
        const cache = storage.getCache();
        const idsToRemove = Object.entries(cache)
            .filter(([, entry]) => isSelfEditor(entry, self))
            .map(([id]) => id);
        if (idsToRemove.length > 0) {
            await storage.remove(idsToRemove);
        }
        return idsToRemove.length;
    }

    async function repairCorruptedUnknownEntries() {
        const cache = storage.getCache();
        let repaired = 0;
        for (const [id, entry] of Object.entries(cache)) {
            if (
                entry &&
                entry.name === 'Unknown' &&
                String(id) !== REAL_UNKNOWN_EDITOR_ID &&
                Array.isArray(entry.previousNames) &&
                entry.previousNames.length > 0
            ) {
                const restoredName = entry.previousNames.pop();
                entry.name = restoredName;
                if (entry.previousNames.length === 0) {
                    delete entry.previousNames;
                }
                if (restoredName.startsWith('Deleted Editor #')) {
                    entry.isDeleted = true;
                    entry.userType = 'Deleted user';
                }
                if (typeof entry.memberSince === 'string' && entry.memberSince.startsWith('2004-06-02')) {
                    delete entry.memberSince;
                }
                entry.lastUpdated = 0;
                repaired++;
            }
        }
        if (repaired > 0) {
            await storage.persist();
            log(`Repaired ${repaired} corrupted "Unknown" cache entries.`);
        }
        return repaired;
    }

    /**
     * @typedef {object} Editor
     * @property {string} id - The Editor ID.
     * @property {string} name - The Editor name.
     * @property {boolean} isSpammer - If the editor is marked as a spammer.
     * @property {boolean} isDeleted - If the editor is deleted.
     * @property {boolean} [isSubscribed] - If the user is currently subscribed to this editor.
     * @property {boolean} [isLost] - If the editor subscription was lost (no unsub link).
     * @property {object} stats - Scraped statistics.
     * @property {number} acceptedEdits - Number of accepted edits.
     * @property {number} rejectedEdits - Number of rejected edits.
     * @property {number} rejectionRate - The rejection rate percentage.
     * @property {number} lastUpdated - Timestamp of the last update.
     * @property {string} [restrictions] - Editor restrictions string.
     * @property {string} [memberSince] - ISO date string of when they joined.
     * @property {string} [userType] - Type of user account.
     * @property {string} [lastEditDate] - ISO date string of the last edit.
     * @property {string} [error] - Error message if fetch failed.
     * @property {string[]} [previousNames] - Array of previously known names.
     */

    /**
     * @summary Migrates storage from localStorage to GM storage.
     * Needed for users transitioning from a previous version of the script.
     * @returns {Promise<void>}
     */
    async function migrateStorage() {
        const keys = [CACHE_KEY, SETTINGS_KEY];
        for (const key of keys) {
            const localData = localStorage.getItem(key);
            if (!localData) continue;

            try {
                const localParsed = JSON.parse(localData);
                const gmData = await GM.getValue(key);

                if (key === CACHE_KEY) {
                    // Merge caches: combine objects, keep latest lastUpdated per ID
                    const merged = { ...(gmData || {}) };
                    for (const id in localParsed) {
                        const localItem = localParsed[id];
                        const gmItem = merged[id];
                        delete localItem.profileUrl; // Normalize

                        if (gmItem) {
                            // Merge name history
                            const allNames = new Set([
                                ...(gmItem.previousNames || []),
                                ...(localItem.previousNames || [])
                            ]);

                            // If current names differ, the older one is a previous name
                            if (gmItem.name !== localItem.name) {
                                const olderName = (localItem.lastUpdated || 0) < (gmItem.lastUpdated || 0) ? localItem.name : gmItem.name;
                                allNames.add(olderName);
                            }

                            const history = [...allNames].filter(n => n !== (localItem.lastUpdated > gmItem.lastUpdated ? localItem.name : gmItem.name));

                            if (localItem.lastUpdated > (gmItem.lastUpdated || 0)) {
                                merged[id] = { ...gmItem, ...localItem };
                            }

                            if (history.length > 0) {
                                merged[id].previousNames = history;
                            } else {
                                delete merged[id].previousNames;
                            }
                        } else {
                            merged[id] = localItem;
                            // Ensure we don't store empty arrays from local storage either
                            if (!merged[id].previousNames?.length) delete merged[id].previousNames;
                        }
                    }
                    await GM.setValue(key, merged);
                    _cache = merged;
                } else if (key === SETTINGS_KEY) {
                    // For settings, only migrate if not already set in GM to avoid overwriting newer user preferences
                    if (!gmData) {
                        await GM.setValue(key, localParsed);
                        _settings = { showVisited: false, ...localParsed };
                    }
                }

                localStorage.removeItem(key);
                log(`Migrated and merged ${key} to script storage.`);
            } catch (e) {
                error(`Failed to migrate ${key}:`, e);
            }
        }
    }
    // #endregion

    // #region UI Rendering
    function getInactiveSettings() {
        const input = document.getElementById('esm-inactive-years');
        let years = parseInt(input?.value, 10);
        if (isNaN(years) || years < 1) {
            years = 1;
            if (input) input.value = 1;
        }
        const cutoff = new Date();
        cutoff.setFullYear(cutoff.getFullYear() - years);
        return { cutoff, years };
    }

    function isInactive(e, cutoff) {
        return e.isSubscribed && !e.isLost && !e.isSpammer && !e.isDeleted && !e.error && (!e.lastEditDate || new Date(e.lastEditDate) < cutoff);
    }

    function updateReportStats() {
        const { cutoff, years } = getInactiveSettings();

        const stats = {
            total: allEditorData.length,
            visited: allEditorData.filter(e => !e.isSubscribed).length,
            spammers: allEditorData.filter(e => e.isSpammer).length,
            highRejection: allEditorData.filter(e => (e.rejectionRate || 0) > 10).length,
            inactive: allEditorData.filter(e => isInactive(e, cutoff)).length,
            lost: allEditorData.filter(e => e.isLost).length,
            deleted: allEditorData.filter(e => e.isDeleted).length
        };

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt('esm-stats-total', ` ${stats.total}`);
        setTxt('esm-stats-visited', ` ${stats.visited}`);
        setTxt('esm-stats-spammers', ` ${stats.spammers}`);
        setTxt('esm-inactive-count', ` ${stats.inactive}`);
        setTxt('esm-stats-high-rejection', ` ${stats.highRejection}`);
        setTxt('esm-stats-lost', ` ${stats.lost} (${stats.deleted} deleted)`);
        setTxt('esm-inactive-years-text', years);

        const spamBtn = document.getElementById('esm-unsub-spammers');
        if (spamBtn) {
            spamBtn.textContent = `Unsubscribe Spammers (${stats.spammers})`;
            spamBtn.disabled = stats.spammers === 0;
        }

    }

    function renderReportTable() {
        const tbody = document.querySelector('#esm-report-table tbody');
        if (!tbody) return;

        const settings = storage.getSettings();
        const { cutoff } = getInactiveSettings();
        let displayData = settings.showVisited ? allEditorData : allEditorData.filter(e => e.isSubscribed);

        const { key, asc } = sortState;

        document.querySelectorAll('#esm-report-table th.esm-sortable').forEach(th => {
            th.classList.remove('sorted-asc', 'sorted-desc');
            if (th.dataset.id === key) {
                th.classList.add(asc ? 'sorted-asc' : 'sorted-desc');
            }
        });

        if (displayData.length === 0) {
            const msg = allEditorData.length > 0 ? 'No subscriptions to display (Visited profiles are hidden).' : 'No data found. Try scanning.';
            const emptyCell = createEl('td', { colSpan: COLUMNS.length, style: 'text-align:center; padding:20px;' }, msg);
            tbody.replaceChildren(createEl('tr', {}, emptyCell));
            return;
        }

        const colDef = COLUMNS.find(c => c.id === key) || COLUMNS.find(c => c.id === 'status');

        displayData.sort((a, b) => {
            let valA = colDef.getValue(a);
            let valB = colDef.getValue(b);

            if (valA == null) valA = asc ? Infinity : -Infinity;
            if (valB == null) valB = asc ? Infinity : -Infinity;

            if (typeof valA === 'string') { valA = valA.toLowerCase(); valB = valB.toLowerCase(); }

            if (valA < valB) return asc ? -1 : 1;
            if (valA > valB) return asc ? 1 : -1;
            return 0;
        });

        const fragment = document.createDocumentFragment();
        for (const e of displayData) {
            let rowClass = '';
            if (e.isDeleted) rowClass = 'esm-row-deleted';
            else if (e.isLost) rowClass = 'esm-row-lost';
            else if (e.isSpammer) rowClass = 'esm-row-spam';
            else if (isInactive(e, cutoff)) rowClass = 'esm-row-inactive';
            else if (!e.isSubscribed) rowClass = 'esm-row-visited';

            const tr = createEl('tr', { className: rowClass });
            for (const col of COLUMNS) {
                const td = createEl('td', { className: col.className || '' });
                const rendered = col.render(e);
                if (rendered != null && rendered !== '') {
                    td.append(rendered);
                }
                tr.appendChild(td);
            }
            fragment.appendChild(tr);
        }
        tbody.replaceChildren(fragment);
    }

    function buildReportUI() {
        const existing = document.getElementById('esm-report-ui');
        if (existing) existing.remove();
        const settings = storage.getSettings();
        const years = parseInt(document.getElementById('esm-inactive-years')?.value || '5', 10);

        const div = createEl('div', { id: 'esm-report-ui' },
            createEl('h1', {}, 'Editor Subscription Manager'),
            createEl('div', { className: 'esm-controls' },
                createEl('div', { className: 'esm-stats' },
                    createEl('ul', {},
                        createEl('li', {}, createEl('strong', {}, 'Total Cached:'), ' ', createEl('span', { id: 'esm-stats-total' }, '...')),
                        createEl('li', {}, createEl('strong', {}, 'Visited Only:'), ' ', createEl('span', { id: 'esm-stats-visited' }, '...')),
                        createEl('li', {}, createEl('strong', {}, 'Spammers:'), ' ', createEl('span', { id: 'esm-stats-spammers' }, '...')),
                        createEl('li', {}, createEl('strong', {}, 'Inactive (> ', createEl('span', { id: 'esm-inactive-years-text' }, String(years)), 'y):'), ' ', createEl('span', { id: 'esm-inactive-count' }, '...')),
                        createEl('li', {}, createEl('strong', {}, 'High Rejection (>10%):'), ' ', createEl('span', { id: 'esm-stats-high-rejection' }, '...')),
                        createEl('li', {}, createEl('strong', {}, 'Lost/Deleted Subs:'), ' ', createEl('span', { id: 'esm-stats-lost' }, '...'))
                    )
                ),
                createEl('div', { className: 'esm-actions' },
                    createEl('div', { className: 'esm-action-row' },
                        createEl('button', { id: 'esm-refresh-new', title: 'Updates only new or expired entries' }, '↻ Scan (Smart)'),
                        createEl('button', { id: 'esm-refresh-all', title: 'Force updates all cache entries' }, '↻ Refresh (Full)'),
                        createEl('button', { id: 'esm-close-report' }, 'Close')
                    ),
                    createEl('div', { className: 'esm-action-row' },
                        createEl('label', {}, 'Unsubscribe Inactive > '),
                        createEl('input', { type: 'number', id: 'esm-inactive-years', value: String(years), min: '1', style: 'width:40px' }),
                        ' y ',
                        createEl('button', { id: 'esm-unsub-inactive' }, 'Go')
                    ),
                    createEl('div', { className: 'esm-action-row' },
                        createEl('label', { style: 'cursor:pointer; display:flex; align-items:center;' },
                            createEl('input', { type: 'checkbox', id: 'esm-show-visited', style: 'margin-right:5px;' }),
                            ' Show Visited Profiles'
                        )
                    ),
                    createEl('div', { className: 'esm-action-row' },
                        createEl('button', { id: 'esm-unsub-spammers', disabled: true }, 'Unsubscribe Spammers'),
                        createEl('button', { id: 'esm-unsub-selected', disabled: true }, 'Unsubscribe / Dismiss Selected')
                    )
                )
            ),
            createEl('table', { className: 'tbl', id: 'esm-report-table' },
                createEl('thead', {},
                    createEl('tr', {},
                        ...COLUMNS.map(c => {
                            const cls = [c.className || '', c.sortable !== false ? 'esm-sortable' : ''].filter(Boolean).join(' ');
                            const headerContent = typeof c.header === 'function' ? c.header() : c.header;
                            return createEl('th', { className: cls, dataset: { id: c.id } }, headerContent);
                        })
                    )
                ),
                createEl('tbody')
            )
        );

        document.getElementById('page').childNodes.forEach(c => { if (c.id !== 'esm-report-ui' && c.style) c.style.display = 'none'; });
        document.getElementById('page').appendChild(div);

        const getEl = (id) => document.getElementById(id);

        getEl('esm-show-visited').checked = settings.showVisited;

        getEl('esm-close-report').onclick = () => location.reload();
        getEl('esm-refresh-new').onclick = () => runManager('scan');
        getEl('esm-refresh-all').onclick = () => runManager('refresh');
        getEl('esm-show-visited').onchange = (e) => {
            const currentSettings = storage.getSettings();
            storage.saveSettings({ ...currentSettings, showVisited: e.target.checked });
            renderReportTable();
        };
        getEl('esm-inactive-years').oninput = () => {
            updateReportStats();
            renderReportTable();
        };

        getEl('esm-report-table').querySelector('thead').onclick = (e) => {
            const th = e.target.closest('th.esm-sortable');
            if (th) {
                sortState.asc = sortState.key === th.dataset.id ? !sortState.asc : true;
                sortState.key = th.dataset.id;
                renderReportTable();
            }
        };

        const updateSel = () => {
            const n = document.querySelectorAll('.esm-select-row:checked').length;
            const btn = getEl('esm-unsub-selected');
            btn.textContent = `Unsubscribe / Dismiss Selected (${n})`;
            btn.disabled = n === 0;
        };
        getEl('esm-select-all').onchange = (e) => {
            document.querySelectorAll('.esm-select-row').forEach(c => c.checked = e.target.checked);
            updateSel();
        };
        getEl('esm-report-table').querySelector('tbody').onchange = (e) => { if (e.target.matches('.esm-select-row')) updateSel(); };

        const doUnsub = async (ids) => {
            if (!ids.length) return;
            const toUnsub = ids.filter(id => { const e = allEditorData.find(x => x.id === id); return e && !e.isLost && e.isSubscribed; });

            if (toUnsub.length) {
                updateProgress(`Unsubscribing ${toUnsub.length}...`);
                await Promise.all(Array(CONCURRENCY_LIMIT).fill(0).map(async () => {
                    while (toUnsub.length) {
                        const id = toUnsub.shift();
                        try {
                            await requestGet(`${location.origin}/account/subscriptions/editor/remove?id=${id}`);
                        } catch (e) { error(e); }
                    }
                }));
            }
            await storage.remove(ids);
            allEditorData = allEditorData.filter(e => !ids.includes(e.id));
            buildReportUI();
            showProgress(false);
        };

        getEl('esm-unsub-selected').onclick = () => {
            const ids = [...document.querySelectorAll('.esm-select-row:checked')].map(c => c.dataset.id);
            if (confirm(`Process ${ids.length} selected items?`)) doUnsub(ids);
        };
        const spammers = allEditorData.filter(e => e.isSpammer);
        getEl('esm-unsub-spammers').textContent = `Unsubscribe Spam (${spammers.length})`;
        getEl('esm-unsub-spammers').disabled = !spammers.length;
        getEl('esm-unsub-spammers').onclick = () => { if (confirm('Unsubscribe spammers?')) doUnsub(spammers.map(e => e.id)); };

        getEl('esm-unsub-inactive').onclick = () => {
            const y = parseInt(getEl('esm-inactive-years').value);
            const d = new Date(); d.setFullYear(d.getFullYear() - y);
            const ids = allEditorData.filter(e => e.isSubscribed && !e.isLost && !e.isSpammer && !e.error && (!e.lastEditDate || new Date(e.lastEditDate) < d)).map(e => e.id);
            if (confirm(`Unsubscribe ${ids.length} inactive?`)) doUnsub(ids);
        };

        updateReportStats();
        renderReportTable();
    }
    // #endregion

    // #region Logic Flow
    /**
     * @param {'open'|'scan'|'refresh'} mode
     */
    async function runManager(mode = 'open') {
        const btnFn = (dis) => document.querySelectorAll('#esm-report-ui button').forEach(b => b.disabled = dis);

        await migrateStorage();
        const self = getSelfEditor(document);
        await pruneSelfFromCache(self);
        await repairCorruptedUnknownEntries();

        // MODE: OPEN - Just Render Cache
        if (mode === 'open') {
            allEditorData = Object.values(storage.getCache());
            buildReportUI();
            return;
        }

        // MODE: SCAN/REFRESH - Sync & Fetch
        btnFn(true);
        showProgress(true, 'Reading subscription list...');

        try {
            // 1. Sync Subscription List
            const page1Res = await request('GET', `${location.pathname}?page=1`);
            const page1Data = parseSubscriptionPage(page1Res);
            const editorStubs = [...page1Data.stubs];

            for (let i = 2; i <= page1Data.totalPages; i++) {
                updateProgress(`Reading page ${i}/${page1Data.totalPages}...`);
                const pageRes = await request('GET', `${location.pathname}?page=${i}`);
                const pageData = parseSubscriptionPage(pageRes);
                editorStubs.push(...pageData.stubs);
            }

            const uniqueStubs = editorStubs
                .filter((e, i, a) => a.findIndex(x => x.id === e.id) === i)
                .filter(stub => !isSelfEditor(stub, self));
            const currentSubIds = new Set(uniqueStubs.map(e => e.id));

            // 2. Prepare Cache & Queue
            let cache = storage.getCache();
            let cacheModified = false;
            const queue = [];
            const settings = storage.getSettings();

            // Add subscribed stubs to processing queue or update status
            uniqueStubs.forEach(stub => {
                const cached = cache[stub.id];
                if (!cached) {
                    queue.push({ ...stub, reason: 'new' });
                } else {
                    if (!cached.isSubscribed) {
                        cached.isSubscribed = true;
                        cacheModified = true;
                    }
                    // Reset 'lost' status if it was previously lost
                    if (cached.isLost) {
                        cached.isLost = false;
                        cacheModified = true;
                    }
                    if (cached.reason !== undefined) {
                        delete cached.reason;
                        cacheModified = true;
                    }

                    const age = (Date.now() - (cached.lastUpdated || 0)) / 86400000;
                    const isStale = age > CACHE_TTL_DAYS;
                    const nameChanged = Boolean(stub.name && cached.name && stub.name !== cached.name);

                    if (mode === 'refresh' || isStale || cached.error || nameChanged) {
                        queue.push({ ...cached, name: stub.name || cached.name, reason: 'update' });
                    }
                }
            });

            // Mark missing subscriptions as lost in cache
            Object.values(cache).forEach(e => {
                if (isSelfEditor(e, self)) return;
                const isSubscribedOnPage = currentSubIds.has(e.id);
                // Calculate age for visited profiles
                const age = (Date.now() - (e.lastUpdated || 0)) / 86400000;

                if (e.isSubscribed && !isSubscribedOnPage) {
                    e.isLost = true; // Potentially deleted or unsubscribed elsewhere
                    cacheModified = true;
                    queue.push({ ...e, reason: 'lost_check' });
                }
                else if (!isSubscribedOnPage) { // Visited/Unsubscribed profiles
                    const isStale = age > CACHE_TTL_DAYS;
                    const needsDeletedNameRefresh = Boolean(e.isDeleted && e.id && !e.name?.startsWith('Deleted Editor #'));
                    if (mode === 'refresh' || (mode === 'scan' && settings.showVisited && (isStale || e.error || needsDeletedNameRefresh))) {
                        queue.push({ ...e, reason: 'update_visited' });
                    }
                }
            });

            if (cacheModified) {
                await storage.persist();
            }

            // 3. Process Queue
            if (queue.length > 0) {
                const total = queue.length;
                const counts = queue.reduce((acc, i) => { acc[i.reason] = (acc[i.reason] || 0) + 1; return acc; }, {});
                const details = [];
                if (counts.new) details.push(`${counts.new} New`);
                if (counts.update) details.push(`${counts.update} Subs`);
                if (counts.update_visited) details.push(`${counts.update_visited} Visited`);
                if (counts.lost_check) details.push(`${counts.lost_check} Checks`);
                const detailsStr = details.join(', ');

                updateProgress(`Updating ${total} profiles (${detailsStr})...`);
                let processed = 0;
                let challengeAbortMessage = null;

                const worker = async () => {
                    while (queue.length) {
                        const task = queue.shift();
                        let result;

                        // Just a quick check for lost items first to see if they are deleted or just unsubbed
                        if (task.reason === 'lost_check') {
                            result = await fetchEditorFull(task);
                            if (result.isAuthOrChallenge) {
                                challengeAbortMessage = result.error;
                                queue.length = 0;
                                break;
                            }
                            if (result.isDeleted) {
                                result.isSubscribed = false;
                                result.isLost = false;
                            } else if (!result.error && result.isSubscribed === true) {
                                // Profile still shows unsubscribe link, keep subscribed
                                result.isSubscribed = true;
                                result.isLost = false;
                            } else if (!result.error && (result.isSubscribed === false || result.isSpammer)) {
                                // Profile exists and we are clearly not subscribed anymore (or blocked)
                                result.isSubscribed = false;
                                result.isLost = false;
                            } else {
                                // Error or indeterminate (e.g. logged-out) response: preserve subscription state
                                result.isSubscribed = true;
                                result.isLost = true;
                            }
                        } else {
                            result = await fetchEditorFull(task);
                            if (result.isAuthOrChallenge) {
                                challengeAbortMessage = result.error;
                                queue.length = 0;
                                break;
                            }
                            if (task.isSubscribed && task.reason !== 'update_visited') result.isSubscribed = true;
                        }

                        await storage.saveEditor(result);
                        processed++;
                        updateProgress(`Processed ${processed}/${total} (${detailsStr})... (${result.name})`);
                    }
                };
                await Promise.all(Array(CONCURRENCY_LIMIT).fill(0).map(worker));
                await storage.persist();

                // Reload Cache to get everything
                cache = storage.getCache();
                allEditorData = Object.values(cache);

                showProgress(false);
                buildReportUI();

                if (challengeAbortMessage) {
                    alert(`Scan paused: ${challengeAbortMessage}. Previously updated entries were saved; open any MusicBrainz profile page to refresh your session and retry.`);
                }
                return;
            }

            // Reload Cache to get everything
            cache = storage.getCache();
            allEditorData = Object.values(cache);

            showProgress(false);
            buildReportUI();

        } catch (e) { error(e); alert(e.message); showProgress(false); btnFn(false); }
    }

    async function runPassiveScraper() {
        const id = getEditorId(document);
        const pageName = document.querySelector('h1 a bdi')?.textContent.trim();

        if (isViewingOwnAccountPage(document) || isSelfEditor({ id, name: pageName })) {
            return;
        }

        log(`Passive Scraper: ID=${id}, URL=${location.href}`);
        await migrateStorage();

        if (!id) return;

        const notif = document.createElement('div');
        notif.id = 'esm-notification';
        notif.textContent = `ESM: Updating...`;
        Object.assign(notif.style, { position: 'fixed', top: '10px', right: '10px', background: '#eee', padding: '5px 10px', border: '1px solid #999', zIndex: 9999, fontSize: '12px', opacity: 0.9, transition: 'opacity 0.5s' });
        document.body.appendChild(notif);

        // Attach listeners to subscribe/unsubscribe buttons for immediate feedback
        const attachListeners = () => {
            const subBtn = document.querySelector('a[href*="/subscriptions/editor/add"]');
            const unsubBtn = document.querySelector('a[href*="/subscriptions/editor/remove"]');

            const handleManualChange = (isSub) => {
                const cache = storage.getCache();
                if (cache[id]) {
                    cache[id].isSubscribed = isSub;
                    cache[id].isLost = false;
                    storage.saveEditor(cache[id]);
                    const el = document.getElementById('esm-notification');
                    if (el) {
                        el.textContent = isSub ? 'ESM: Subscribed!' : 'ESM: Unsubscribed!';
                        el.style.background = '#e6f7ff';
                        setTimeout(() => el.style.opacity = '0', 2000);
                    }
                }
            };

            if (subBtn) subBtn.addEventListener('click', () => handleManualChange(true));
            if (unsubBtn) unsubBtn.addEventListener('click', () => handleManualChange(false));
        };
        attachListeners();

        try {
            // Use current page as source
            const data = parseProfile(document, location.href, id);

            // Check cache for previous name
            const cache = storage.getCache();
            const prev = cache[id];
            if (prev) {
                if (prev.name !== data.name) data.previousNames = [...(prev.previousNames || []), prev.name];
                else data.previousNames = prev.previousNames;
                // Preserve existing subscription status if undetermined from UI (though parseProfile tries)
                if (data.isSubscribed === undefined) data.isSubscribed = prev.isSubscribed;
            }

            // Fetch extra edits data for "Last Edit" date
            const { doc } = await request('GET', `${location.origin}/user/${encodeURIComponent(data.name)}/edits`);
            if (doc) {
                const dateStr = doc.querySelector('div.edit-header:not(.open) td.edit-expiration')?.lastChild?.textContent.trim();
                if (dateStr) data.lastEditDate = new Date(dateStr).toISOString();
            }

            storage.saveEditor(data);

            notif.textContent = 'ESM: Profile Cached.';
            notif.style.background = '#ebfccb';
            notif.style.borderColor = 'green';
            setTimeout(() => notif.remove(), 2000);
        } catch (e) {
            error(e);
            notif.style.background = '#fccbcb';
            notif.style.borderColor = 'red';
            notif.textContent = 'ESM: Error';
            setTimeout(() => notif.remove(), 3000);
        }
    }
    // #endregion

    // #region Helpers
    function showProgress(show, txt) {
        let el = document.getElementById('esm-progress');
        if (!el) {
            el = document.createElement('div');
            Object.assign(el.style, { position: 'fixed', top: 0, left: 0, width: '100%', background: '#333', color: '#fff', textAlign: 'center', padding: '10px', zIndex: 10000 });
            el.id = 'esm-progress'; document.body.appendChild(el);
        }
        el.style.display = show ? 'block' : 'none';
        if (txt) el.textContent = txt;
    }
    function updateProgress(txt) { showProgress(true, txt); }

    function addStyles() {
        GM.addStyle(`
            #esm-report-ui { background:#fff; padding:20px; border:1px solid #ccc; margin-top:20px; }
            .esm-controls { display:flex; gap:20px; margin-bottom:20px; flex-wrap:wrap; border-bottom:1px solid #eee; padding-bottom:20px; }
            .esm-stats ul { list-style:none; padding:0; margin:0; }
            .esm-stats li { margin-bottom:5px; }
            .esm-action-row { margin-bottom:10px; display:flex; align-items:center; gap:10px; }
            #esm-report-table { width:100%; border-collapse:collapse; }
            #esm-report-table th, #esm-report-table td { border:1px solid #ddd; padding:6px; text-align:left; font-size:0.9em; }
            #esm-report-table th { background:#f9f9f9; position:relative; padding-right:20px; }
            #esm-report-table th:first-child { padding-right: 6px; }
            #esm-report-table th:first-child, #esm-report-table td:first-child { width: 25px; text-align: center; }
            #esm-report-table th.esm-sortable { cursor:pointer; }
            #esm-report-table th.esm-sortable:not(.sorted-asc):not(.sorted-desc):hover::after { content: '↕'; position: absolute; right: 5px; opacity: 0.6; font-size: 0.8em; }
            #esm-report-table th.esm-sortable.sorted-asc::after { content: '▲'; position: absolute; right: 5px; opacity: 1; font-size: 0.8em; }
            #esm-report-table th.esm-sortable.sorted-desc::after { content: '▼'; position: absolute; right: 5px; opacity: 1; font-size: 0.8em; }
            .esm-num { text-align:right !important; font-family:monospace; }
            .esm-bad-stat { color:red; font-weight:bold; }
            .esm-warn-stat { color:#d35400; }
            .esm-stale { color:#999; font-style:italic; }
            .esm-fresh { color:green; }
            .esm-aka { font-size: 0.85em; color: #666; font-style: italic; display:block; margin-top:2px; }
            .esm-row-deleted { background-color: #ffe6e6; opacity: 0.7; }
            .esm-row-lost { background-color: #fff9e6; }
            .esm-row-inactive { background-color: #f0f4ff; }
            .esm-row-visited { background-color: #f7f7f7; color: #666; }
        `);
    }
    // #endregion

    async function init() {
        await storage.init();
        await migrateStorage();
        const path = location.pathname;

        // 1. Subscription Management Page
        if (path.match(/\/user\/[^/]+\/subscriptions\/editor/)) {
            const h2 = document.querySelector('#page > h2');
            if (h2 && h2.textContent.includes('Editor subscriptions') && isViewingOwnAccountPage(document)) {
                addStyles();
                const container = document.createElement('div');
                container.style.display = 'inline-block';
                container.style.marginLeft = '20px';
                const openBtn = createEl('button', { id: 'esm-btn-open', style: 'font-weight:bold' }, 'Manage Subscriptions');
                container.appendChild(openBtn);
                h2.appendChild(container);
                openBtn.onclick = () => runManager('open');
            }
            return;
        }

        // 2. User Profile Page (Passive Scan)
        // Check if path matches /user/<name> but NOT sub-pages like /edits, /votes etc.
        const userMatch = path.match(/^\/user\/([^/]+)$/);
        if (userMatch) {
            if (isViewingOwnAccountPage(document) || isSelfEditor({ id: null, name: decodeURIComponent(userMatch[1]) })) {
                return;
            }
            runPassiveScraper();
        }
    }

    init().catch(error);
})();