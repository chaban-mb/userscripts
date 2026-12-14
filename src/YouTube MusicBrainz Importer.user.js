// ==UserScript==
// @name        YouTube: MusicBrainz Importer
// @namespace   https://musicbrainz.org/user/chaban
// @version     2.16.0
// @description Imports YouTube videos to MusicBrainz as a new standalone recording
// @tag         ai-created
// @author      nikki, RustyNova, chaban
// @license     MIT
// @homepageURL https://github.com/chaban-mb/userscripts
// @supportURL  https://github.com/chaban-mb/userscripts/issues
// @match       *://www.youtube.com/*
// @match       *://m.youtube.com/*
// @match       *://*.musicbrainz.org/recording/create*
// @connect     musicbrainz.org
// @connect     listenbrainz.org

// @icon        https://www.google.com/s2/favicons?sz=256&domain=youtube.com
// @grant       unsafeWindow
// @grant       GM.xmlHttpRequest
// @grant       GM.getValue
// @grant       GM.setValue
// @grant       GM.deleteValue
// @grant       GM.registerMenuCommand
// @grant       GM.unregisterMenuCommand
// @run-at      document-end
// @noframes
// @updateURL   https://github.com/chaban-mb/userscripts/raw/dist/src/YouTube%20MusicBrainz%20Importer.user.js
// @downloadURL https://github.com/chaban-mb/userscripts/raw/dist/src/YouTube%20MusicBrainz%20Importer.user.js
// ==/UserScript==

//**************************************************************************//
// Based on the "Import videos from YouTube as release" script by RustyNova
// and the original "Import videos from YouTube as recording" script by nikki et al.
//**************************************************************************//

(function () {
    'use strict';

    // --- Inlined Library: lib/MusicBrainzAPI.js ---
/**
 * @typedef {Object} MbEntity
 * @property {string} id - The MusicBrainz ID (UUID) of the entity.
 * @property {string} [name] - The name of the entity (e.g. for artists or labels).
 * @property {string} [title] - The title of the entity (e.g. for releases or works).
 */

/**
 * @typedef {Object} MbRelation
 * @property {string} type - The relationship type name (e.g., 'purchase for download').
 * @property {string} type-id - The relationship type UUID.
 * @property {string} direction - The orientation of the relationship ('forward' or 'backward').
 * @property {string} target-type - Target entity type name ('artist', 'label', 'release', etc).
 * @property {MbEntity} [artist] - Artist details if target-type is 'artist'.
 * @property {MbEntity} [label] - Label details if target-type is 'label'.
 * @property {MbEntity} [release] - Release details if target-type is 'release'.
 * @property {MbEntity} [recording] - Recording details if target-type is 'recording'.
 * @property {MbEntity} [url] - URL details if target-type is 'url'.
 */

/**
 * @typedef {Object} MbUrlLookupResponse
 * @property {string} id - The entity MBID.
 * @property {string} resource - The lookup URL resource string.
 * @property {MbRelation[]} relations - Array of relationships resolved for the URL.
 */

class MusicBrainzAPI {
    /**
     * @summary Creates an instance of the MusicBrainz API client.
     * @param {Object} [options={}] - Custom options for configuration.
     * @param {string} [options.base_url] - Alternate base endpoint for the Web Service.
     * @param {string} [options.user_agent] - User Agent header identification string.
     * @param {number} [options.max_retries=5] - Maximum retry attempts for failed requests.
     * @param {number} [options.batch_size=100] - URL batch chunk size.
     * @param {number} [options.timeout=15000] - Timeout per network request in milliseconds.
     */
    constructor(options = {}) {
        let defaultOrigin = 'https://musicbrainz.org';

        if (/(musicbrainz\.(org|eu))$/i.test(window.location.hostname)) {
            defaultOrigin = window.location.origin;
        }

        this.base_url = options.base_url || `${defaultOrigin}/ws/2`;
        this.user_agent = options.user_agent || `UserJS.MusicBrainzAPI/0.2.2 ( https://musicbrainz.org/user/chaban )`;
        this.rate_limit_delay = 1000;
        this.max_retries = options.max_retries || 5;
        this.batch_size = options.batch_size || 100;
        this.timeout = options.timeout || 15000;
        this.cache = new Map();
        this.next_available_request_time = 0;
    }

    _sleep(ms, signal = null) {
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                return reject(new DOMException('The operation was aborted', 'AbortError'));
            }
            const timer = setTimeout(() => {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            const onAbort = () => {
                clearTimeout(timer);
                if (signal) signal.removeEventListener('abort', onAbort);
                reject(new DOMException('The operation was aborted', 'AbortError'));
            };
            if (signal) {
                signal.addEventListener('abort', onAbort, { once: true });
            }
        });
    }

    _parseHeaders(headerStr) {
        const headers = {};
        if (!headerStr) {
            return headers;
        }
        const headerPairs = headerStr.split(/\r?\n/);
        for (const headerPair of headerPairs) {
            const index = headerPair.indexOf(':');
            if (index > 0) {
                const key = headerPair.substring(0, index).trim().toLowerCase();
                const value = headerPair.substring(index + 1).trim();
                if (key) {
                    headers[key] = value;
                }
            }
        }
        return headers;
    }

    _computeNextAvailableTime(headers, responseTime) {
        const minNextTime = responseTime + this.rate_limit_delay;
        const serverDateMs = headers['date'] ? Date.parse(headers['date']) : NaN;
        const serverNowMs = !isNaN(serverDateMs) ? serverDateMs : responseTime;

        let headerNextTime = 0;

        if (headers['retry-after'] !== undefined) {
            const rawRetryAfter = headers['retry-after'].trim();
            if (/^\d+$/.test(rawRetryAfter)) {
                const retryAfterSeconds = parseInt(rawRetryAfter, 10);
                if (retryAfterSeconds > 0) {
                    headerNextTime = responseTime + (retryAfterSeconds * 1000);
                }
            } else {
                const retryDateMs = Date.parse(rawRetryAfter);
                if (!isNaN(retryDateMs)) {
                    const deltaMs = retryDateMs - serverNowMs;
                    if (deltaMs > 0) {
                        headerNextTime = responseTime + deltaMs;
                    }
                }
            }
        } else {
            const rateLimitRemaining = parseInt(headers['x-ratelimit-remaining'], 10);
            const rateLimitResetSec = parseInt(headers['x-ratelimit-reset'], 10);
            if (!isNaN(rateLimitRemaining) && rateLimitRemaining <= 0 && !isNaN(rateLimitResetSec)) {
                const deltaMs = (rateLimitResetSec * 1000) - serverNowMs;
                if (deltaMs > 0) {
                    headerNextTime = responseTime + deltaMs;
                }
            }
        }

        return Math.max(minNextTime, headerNextTime);
    }

    /**
     * @summary Internal low-level fetch request runner with retry handling.
     * @param {string} endpoint - API resource endpoint.
     * @param {Object} [params={}] - Search parameters.
     * @param {Object|null} [tracker=null] - Optional diagnostic statistics tracker.
     * @returns {Promise<Object>} The JSON parsed response body.
     * @private
     */
    async _request(endpoint, params = {}, tracker = null, signal = null) {
        if (signal?.aborted) {
            throw new DOMException('The operation was aborted', 'AbortError');
        }
        if (tracker) {
            tracker.requests++;
        }
        const url = new URL(`${this.base_url}/${endpoint}`);
        params.fmt = 'json';
        for (const [key, value] of Object.entries(params)) {
            if (Array.isArray(value)) {
                for (const v of value) {
                    if (v !== undefined && v !== '') {
                        url.searchParams.append(key, v);
                    }
                }
            } else if (value !== undefined && value !== '') {
                url.searchParams.append(key, value);
            }
        }

        for (let i = 0; i < this.max_retries; i++) {
            if (signal?.aborted) {
                throw new DOMException('The operation was aborted', 'AbortError');
            }
            const now = Date.now();
            const waitTime = this.next_available_request_time - now;
            if (waitTime > 0) {
                if (tracker) tracker.rateLimitWaitMs += waitTime;
                await this._sleep(waitTime, signal);
            }

            const reqStartTime = Date.now();
            try {
                let reqHandle = null;
                const response = await new Promise((resolve, reject) => {
                    const onAbort = () => {
                        if (reqHandle && typeof reqHandle.abort === 'function') {
                            try { reqHandle.abort(); } catch {}
                        }
                        reject(new DOMException('The operation was aborted', 'AbortError'));
                    };

                    if (signal?.aborted) {
                        return reject(new DOMException('The operation was aborted', 'AbortError'));
                    }
                    if (signal) {
                        signal.addEventListener('abort', onAbort, { once: true });
                    }

                    const cleanup = () => {
                        if (signal) signal.removeEventListener('abort', onAbort);
                    };

                    reqHandle = GM.xmlHttpRequest({
                        method: 'GET',
                        url: url.toString(),
                        timeout: this.timeout,
                        headers: {
                            'User-Agent': this.user_agent,
                            'Accept': 'application/json',
                            'Origin': location.origin,
                        },
                        anonymous: true,
                        onabort: () => {
                            cleanup();
                            reject(new DOMException('The operation was aborted', 'AbortError'));
                        },
                        onload: (res) => {
                            cleanup();
                            if (tracker) {
                                tracker.networkDurationMs += (Date.now() - reqStartTime);
                            }
                            const responseTime = Date.now();
                            const headers = this._parseHeaders(res.responseHeaders);
                            this.next_available_request_time = this._computeNextAvailableTime(headers, responseTime);

                            if (res.status >= 200 && res.status < 300) {
                                try {
                                    resolve(JSON.parse(res.responseText));
                                } catch (parseErr) {
                                    const error = new Error(`Invalid JSON response from MusicBrainz API: ${parseErr.message}`);
                                    error.status = res.status;
                                    error.apiName = 'MusicBrainz API';
                                    reject(error);
                                }
                            } else if (res.status === 503) {
                                const error = new Error('503 Service Unavailable (rate limit or server overloaded)');
                                error.status = 503;
                                error.apiName = 'MusicBrainz API';
                                reject(error);
                            } else {
                                const isPermanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
                                const error = isPermanent
                                    ? new PermanentError(`HTTP Error ${res.status}: ${res.statusText}`, res.status)
                                    : new Error(`HTTP Error ${res.status}: ${res.statusText}`);
                                error.status = res.status;
                                error.apiName = 'MusicBrainz API';
                                reject(error);
                            }
                        },
                        onerror: (err) => {
                            cleanup();
                            if (tracker) {
                                tracker.networkDurationMs += (Date.now() - reqStartTime);
                            }
                            const error = new Error('Network error');
                            error.status = 0;
                            error.apiName = 'MusicBrainz API';
                            reject(error);
                        },
                        ontimeout: () => {
                            cleanup();
                            if (tracker) {
                                tracker.networkDurationMs += (Date.now() - reqStartTime);
                            }
                            const error = new Error('Request timed out');
                            error.status = 408;
                            error.apiName = 'MusicBrainz API';
                            reject(error);
                        },
                    });
                });

                return response;
            } catch (error) {
                if (error?.name === 'AbortError' || signal?.aborted) {
                    throw error;
                }

                if (error instanceof PermanentError) {
                    throw error; // Stop retrying and propagate the error.
                }

                if (tracker) {
                    tracker.errors.push(`Attempt ${i + 1}/${this.max_retries} failed: ${error.message}`);
                }

                if (!navigator.onLine) {
                    console.log(`[MusicBrainzAPI] Offline detected. Waiting for network...`);
                    await new Promise(resolve => {
                        const handler = () => {
                            window.removeEventListener('online', handler);
                            resolve();
                        };
                        window.addEventListener('online', handler);
                    });
                    i--; // Don't count this attempt
                    continue;
                }

                if (i === this.max_retries - 1) throw error;
                const delay = this.rate_limit_delay * Math.pow(2, i);
                if (tracker) {
                    tracker.retries++;
                    tracker.retryBackoffWaitMs += delay;
                }
                await this._sleep(delay, signal);
            }
        }
    }

    /**
     * @summary Normalizes a URL string to its canonical WHATWG/RFC 3986 format.
     * @param {string} url - The URL string to normalize.
     * @returns {string} The normalized URL string.
     */
    static normalizeUrl(url) {
        if (!url) return url;
        try {
            return new URL(url).href;
        } catch {
            return url;
        }
    }

    /**
     * @summary Looks up MBIDs for MusicBrainz resource URLs. Supports batching.
     * @param {string|string[]} urls - A single URL or an array of URLs to resolve.
     * @param {string[]} [inc=[]] - Relationships to include in the lookup query.
     * @returns {Promise<Map<string, MbUrlLookupResponse|null>|MbUrlLookupResponse|null>} A Map mapping URLs to relationship response objects if urls was an array, or the relationship response object if urls was a string.
     */
    async lookupUrl(urls, inc = [], signal = null) {
        const isInputArray = Array.isArray(urls);
        const rawUrls = isInputArray ? urls : [urls];
        const normalizedUrls = rawUrls.map(u => MusicBrainzAPI.normalizeUrl(u));
        const urlArray = isInputArray ? [...new Set(normalizedUrls)] : normalizedUrls;

        const diagnostics = {
            requests: 0,
            retries: 0,
            rateLimitWaitMs: 0,
            retryBackoffWaitMs: 0,
            networkDurationMs: 0,
            errors: []
        };
        const errors = new Map();

        if (urlArray.length === 0) {
            if (!isInputArray) return null;
            const emptyResults = new Map();
            emptyResults.diagnostics = diagnostics;
            emptyResults.sources = new Map();
            emptyResults.errors = errors;
            return emptyResults;
        }

        const results = new Map();
        const uncachedUrls = [];

        for (const url of urlArray) {
            if (this.cache.has(url)) {
                results.set(url, this.cache.get(url));
            } else {
                uncachedUrls.push(url);
            }
        }

        if (uncachedUrls.length > 0) {
            const urlChunks = [];
            for (let i = 0; i < uncachedUrls.length; i += this.batch_size) {
                urlChunks.push(uncachedUrls.slice(i, i + this.batch_size));
            }

            // Process chunks sequentially to respect MusicBrainz rate limits and avoid concurrent bursts.
            for (const chunk of urlChunks) {
                if (signal?.aborted) {
                    throw new DOMException('The operation was aborted', 'AbortError');
                }

                try {
                    const response = await this._request('url', {
                        resource: chunk,
                        inc: inc.join('+')
                    }, diagnostics, signal);

                    if (signal?.aborted) {
                        throw new DOMException('The operation was aborted', 'AbortError');
                    }

                    // The API returns a single object for a 1-item request, and an object with a `urls` array for multi-item requests.
                    if (chunk.length === 1) {
                        const url = chunk[0];
                        const mbData = response && MusicBrainzAPI.normalizeUrl(response.resource) === url ? response : null;
                        this.cache.set(url, mbData);
                        results.set(url, mbData);
                    } else {
                        const responseMap = new Map(response.urls?.map(u => [MusicBrainzAPI.normalizeUrl(u.resource), u]) || []);
                        for (const url of chunk) {
                            const mbData = responseMap.get(url) || null;
                            this.cache.set(url, mbData);
                            results.set(url, mbData);
                        }
                    }
                } catch (reason) {
                    if (reason?.name === 'AbortError' || signal?.aborted) {
                        throw reason;
                    }

                    const is404 = reason && reason.status === 404;
                    if (!is404) {
                        console.error(`MusicBrainz API batch lookup failed for chunk starting with ${chunk[0]}`, reason);
                    }

                    // Only cache as null if it's a permanent error (like 404), not for transient/network errors
                    const isPermanent = reason && reason.name === 'PermanentError';

                    for (const url of chunk) {
                        if (isPermanent) {
                            this.cache.set(url, null);
                        } else {
                            errors.set(url, reason);
                        }
                        results.set(url, null);
                    }
                }
            }
        }

        results.diagnostics = diagnostics;
        results.sources = new Map(
            urlArray.map(url => [url, uncachedUrls.includes(url) ? 'network' : 'cache'])
        );
        results.errors = errors;

        return isInputArray ? results : results.get(urlArray[0]);
    }

    /**
     * @summary Searches the MusicBrainz database for matching entities.
     * @param {string} entity - Entity type (artist, release, recording, etc).
     * @param {string} query - The search query parameter.
     * @param {number} [limit=100] - Result page chunk limit.
     * @param {string[]} [inc=[]] - Relationships to include in each search.
     * @param {boolean} [fetch_all=false] - Whether to fetch all pages sequentially.
     * @param {AbortSignal|null} [signal=null] - Optional AbortSignal to cancel the request.
     * @returns {Promise<Object|MbEntity[]>} Parsed query result object (or list of entities if fetch_all is true).
     */
    async search(entity, query, limit = 100, inc = [], fetch_all = false, signal = null) {
        if (!fetch_all) {
            return this._request(entity, { query, limit, inc: inc.join('+') }, null, signal);
        }

        let results = [];
        let offset = 0;
        let total;

        do {
            const data = await this._request(entity, { query, limit, offset, inc: inc.join('+') }, null, signal);
            const entities = data[entity + 's'] || [];
            results.push(...entities);
            total = data.count;
            offset += entities.length;
            if (entities.length === 0) break;
        } while (offset < total);

        return results;
    }

    /**
     * Fetches details for a specific MusicBrainz entity by its MBID.
     * @param {string} entity - The entity type (e.g., 'release', 'artist', 'recording').
     * @param {string} mbid - The MusicBrainz Identifier (MBID) of the entity.
     * @param {string[]} [inc=[]] - Array of sub-queries/relationships to include (e.g., ['recordings', 'artists', 'url-rels']).
     * @returns {Promise<object>} A promise that resolves to the entity details object.
     */
    get(entity, mbid, inc = [], signal = null) {
        return this._request(`${entity}/${mbid}`, { inc: inc.join('+') }, null, signal);
    }

    clearCache() {
        this.cache.clear();
    }

    invalidateCacheForUrl(url) {
        const urls = Array.isArray(url) ? url : [url];
        urls.forEach(u => this.cache.delete(MusicBrainzAPI.normalizeUrl(u)));
    }

    /**
     * Synchronously retrieves a value from the cache if available.
     * @param {string} url - The URL to check.
     * @returns {object|undefined} The cached response or undefined if not cached.
     */
    getFromCache(url) {
        return this.cache.get(MusicBrainzAPI.normalizeUrl(url));
    }
}

class PermanentError extends Error {
    constructor(message, status) {
        super(message);
        this.name = 'PermanentError';
        this.status = status;
    }
}
    // --- End Inlined Library ---


    const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    /**
     * Localization module to handle translations.
     */
    const L10n = {
        _language: (document.documentElement.lang || navigator.language || navigator.userLanguage).split('-')[0],
        _strings: {
            en: {
                loading: 'Loading...',
                addRecording: 'Add Recording',
                updateLength: 'Update Length',
                onMB: 'On MB ✓',
                onMBArtist: 'Artist on MB ✓',
                onMBLabel: 'Label on MB ✓',
                onMBMulti: 'On MB (Multi) ✓',
                addRecordingTitle: 'Add to MusicBrainz as recording',
                updateLengthTitle: 'The linked MusicBrainz recording is missing its length. Click to update it to {length}s.',
                linkedToRecordingTitle: 'This YouTube video is linked to MusicBrainz recording: {title}',
                linkedToMultiTitle: 'This YouTube video/channel is linked to multiple entities on MusicBrainz.\nClick to view URL entity page.',
                errorVideoNotFound: 'Video Not Found / YT API Error',
                errorApiRateLimit: '{apiName} Rate Limit / Server Error',
                errorApiNetwork: '{apiName} Network Error',
                errorProcessing: 'Processing Error',
                clickToRetry: 'Click to retry',
                // Channel specific strings
                searchAddMB: 'Add to MB',
                searchAddMBTitle: 'Search or add {name} on MusicBrainz',
                addLinksToMB: '+ Add Links ({count})',
                addLinksToMBTitle: 'Seed {count} external link(s) to {name} on MusicBrainz',
                // Playlist specific strings
                createPlaylist: 'Create LB Playlist',
                syncPlaylist: 'Sync LB Playlist',
                onLB: 'On LB (Playlist) ✓',
                createPlaylistTitle: 'Create a new ListenBrainz playlist from this video\'s tracklist.',
                syncPlaylistTitle: 'This playlist is marked as [INCOMPLETE] on ListenBrainz. Click to sync with the current tracklist.',
                linkedToPlaylistTitle: 'This video is linked to a ListenBrainz playlist: {title}',
                playlistInProgress: 'Processing...',
                tokenMissing: 'Set LB Token!',
                tokenMissingTitle: 'Click to set your ListenBrainz token',
                viewReport: 'View Report',
                viewReportTitle: 'View list of unmatched/unparsed tracks from the video description.',
            },
            de: {
                loading: 'Wird geladen...',
                addRecording: 'Aufnahme hinzufügen',
                updateLength: 'Länge aktualisieren',
                onMB: 'Auf MB ✓',
                onMBArtist: 'Künstler auf MB ✓',
                onMBLabel: 'Label auf MB ✓',
                onMBMulti: 'Auf MB (Multi) ✓',
                addRecordingTitle: 'Als Aufnahme zu MusicBrainz hinzufügen',
                updateLengthTitle: 'Bei der verknüpften MusicBrainz-Aufnahme fehlt die Länge. Klicken, um sie auf {length}s zu aktualisieren.',
                linkedToRecordingTitle: 'Dieses YouTube-Video ist mit der MusicBrainz-Aufnahme verknüpft: {title}',
                linkedToMultiTitle: 'Dieses YouTube-Video bzw. dieser Kanal ist mit mehreren Entitäten auf MusicBrainz verknüpft.\nKlicken, um die URL-Entitätsseite anzuzeigen.',
                errorVideoNotFound: 'Video nicht gefunden / YT API-Fehler',
                errorApiRateLimit: '{apiName} Ratenlimit / Serverfehler',
                errorApiNetwork: '{apiName} Netzwerkfehler',
                errorProcessing: 'Verarbeitungsfehler',
                clickToRetry: 'Klicken zum Wiederholen',
                // Channel specific strings
                searchAddMB: 'Zu MB hinzufügen',
                searchAddMBTitle: '{name} auf MusicBrainz suchen oder hinzufügen',
                addLinksToMB: '+ Links hinzufügen ({count})',
                addLinksToMBTitle: '{count} externe(n) Link(s) zu {name} auf MusicBrainz hinzufügen',
                // Playlist specific strings
                createPlaylist: 'LB-Playlist erstellen',
                syncPlaylist: 'LB-Playlist synchronisieren',
                onLB: 'Auf LB (Playlist) ✓',
                createPlaylistTitle: 'Eine neue ListenBrainz-Playlist aus der Trackliste dieses Videos erstellen.',
                syncPlaylistTitle: 'Diese Playlist ist auf ListenBrainz als [INCOMPLETE] markiert. Klicken, um mit der aktuellen Trackliste zu synchronisieren.',
                linkedToPlaylistTitle: 'Dieses Video ist mit einer ListenBrainz-Playlist verknüpft: {title}',
                playlistInProgress: 'Verarbeite...',
                tokenMissing: 'LB-Token setzen!',
                tokenMissingTitle: 'Klicken, um Ihr ListenBrainz-Token festzulegen',
                viewReport: 'Bericht anzeigen',
                viewReportTitle: 'Liste der nicht zugeordneten und nicht verarbeiteten Titel aus der Videobeschreibung anzeigen.',
            }
        },
        getString: function (key, substitutions) {
            const langStrings = this._strings[this._language] || this._strings.en;
            let str = langStrings[key] || this._strings.en[key] || `L10N_ERROR: ${key}`;
            if (substitutions) {
                for (const subKey in substitutions) {
                    str = str.replace(`{${subKey}}`, substitutions[subKey]);
                }
            }
            return str;
        }
    };

    /**
     * Configuration object to centralize all constants and selectors.
     */
    const Config = {
        SHORT_APP_NAME: 'UserJS.YoutubeImport',
        MUSICBRAINZ_API_ROOT: 'https://musicbrainz.org/ws/2/',
        LISTENBRAINZ_API_ROOT: 'https://api.listenbrainz.org/1/',
        TOKEN_STORAGE_KEY: 'listenbrainz_user_token',
        SEED_CHANNEL_LINKS_STORAGE_KEY: 'seed_channel_links_enabled',

        MAX_RETRIES: 5,
        INITIAL_RETRY_DELAY_MS: 1000,
        RETRY_BACKOFF_FACTOR: 2,

        SELECTORS: {
            BUTTON_DOCK: '#top-row.ytd-watch-metadata #owner.ytd-watch-metadata, ytm-slim-video-action-bar-renderer .slim-video-action-bar-actions',
            BUTTON_DOCK_FALLBACK: '#top-row.ytd-watch-metadata #actions.ytd-watch-metadata, ytm-slim-video-action-bar-renderer',
            CHANNEL_DOCK: 'yt-page-header-view-model yt-flexible-actions-view-model, yt-page-header-view-model subscribe-button-view-model, ytd-page-header-renderer #page-header-actions, ytd-page-header-renderer ytd-subscribe-button-renderer, ytd-c4-tabbed-header-renderer #buttons, #inner-header-container #buttons',
            MUSICBRAINZ_MAIN_VIDEO_CHECKBOX: '[name="edit-recording.video"]',
            MUSICBRAINZ_EXTERNAL_LINKS_EDITOR: '#external-links-editor',
            MUSICBRAINZ_INDIVIDUAL_VIDEO_CHECKBOX: '.relationship-item input[type="checkbox"]',
        },

        CLASS_NAMES: {
            CONTAINER: 'musicbrainz-userscript-container',
            BUTTON_RENDERER: 'musicbrainz-button-renderer',
        },

        MUSICBRAINZ_FREE_STREAMING_LINK_TYPE_ID: '268',
        MUSICBRAINZ_FREE_STREAMING_RELATION_TYPE_ID: '7e41ef12-a124-4324-afdb-fdbae687a89c',
    };

    const USER_AGENT = `${Config.SHORT_APP_NAME}/${GM.info.script.version} ( ${GM.info.script.namespace} )`;

    /**
     * Manages the ListenBrainz user token.
     */
    const TokenManager = {
        _token: null,
        async init() {
            this._token = await GM.getValue(Config.TOKEN_STORAGE_KEY, null);
        },
        getTokenValue() {
            return this._token;
        },
        async getToken(forcePrompt = false) {
            if (!this._token || forcePrompt) {
                const success = await this.setToken();
                if (!success) {
                    return null;
                }
            }
            return this._token;
        },
        async setToken() {
            const token = prompt('Please enter your ListenBrainz User Token:', this._token || '');
            if (token === null) {
                return false;
            }
            const trimmedToken = token.trim();
            if (trimmedToken === '') {
                this._token = null;
                await GM.deleteValue(Config.TOKEN_STORAGE_KEY);
                alert('ListenBrainz token cleared!');
                return true;
            } else {
                this._token = trimmedToken;
                await GM.setValue(Config.TOKEN_STORAGE_KEY, this._token);
                alert('ListenBrainz token saved!');
                return true;
            }
        }
    };

    /**
     * Manages GM menu commands and configurable user preferences.
     */
    const MenuManager = {
        _commandIds: [],
        _seedLinksEnabled: false,

        async init() {
            this._seedLinksEnabled = await GM.getValue(Config.SEED_CHANNEL_LINKS_STORAGE_KEY, false);
            await this.registerAllCommands();
        },

        isSeedLinksEnabled() {
            return this._seedLinksEnabled;
        },

        async setSeedLinksEnabled(enabled) {
            this._seedLinksEnabled = Boolean(enabled);
            await GM.setValue(Config.SEED_CHANNEL_LINKS_STORAGE_KEY, this._seedLinksEnabled);
            await this.registerAllCommands();
            if (DOMScanner.isChannelPage()) {
                YouTubeMusicBrainzImporter.triggerChannelUpdate();
            }
        },

        async registerAllCommands() {
            for (const id of this._commandIds) {
                try {
                    await GM.unregisterMenuCommand(id);
                } catch {
                    // Ignore unregister errors across manager implementations
                }
            }
            this._commandIds = [];

            // 1. ListenBrainz token configuration
            try {
                const lbId = await GM.registerMenuCommand('Set ListenBrainz Token', async () => {
                    const success = await TokenManager.setToken();
                    if (success) {
                        const currentVideoId = DOMScanner.getVideoId();
                        if (currentVideoId) {
                            YouTubeMusicBrainzImporter.triggerUpdate(currentVideoId);
                        }
                    }
                });
                if (lbId) this._commandIds.push(lbId);
            } catch (err) {
                console.warn(`[${GM.info.script.name}] Failed to register LB token menu command:`, err);
            }

            // 2. Seed missing channel links toggle (off by default)
            try {
                const prefix = this._seedLinksEnabled ? '☑' : '☐';
                const label = `${prefix} Seed Missing Channel Links`;
                const seedId = await GM.registerMenuCommand(label, async () => {
                    await this.setSeedLinksEnabled(!this._seedLinksEnabled);
                });
                if (seedId) this._commandIds.push(seedId);
            } catch (err) {
                console.warn(`[${GM.info.script.name}] Failed to register seed links menu command:`, err);
            }
        }
    };

    const SVG_NS = 'http://www.w3.org/2000/svg';

    /**
     * Crisp, optimized inline SVG definitions for YouTube button iconography.
     */
    const SVGIcons = {
        musicbrainz: {
            viewBox: '0 0 27 30',
            paths: ['M13 1 1 8v14l12 7V1zm1 0 12 7v14l-12 7V1z']
        },
        listenbrainz: {
            viewBox: '0 0 24 24',
            paths: ['M12 4.5a9 9 0 0 0-9 9v3a3 3 0 0 0 3 3h1v-6H5a7 7 0 1 1 14 0h-2v6h1a3 3 0 0 0 3-3v-3a9 9 0 0 0-9-9zm-4 9h2v4H8zm6 0h2v4h-2z']
        },
        sync: {
            viewBox: '0 0 24 24',
            paths: ['M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z']
        },
        clock: {
            viewBox: '0 0 24 24',
            paths: ['M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z']
        },
        report: {
            viewBox: '0 0 24 24',
            paths: ['M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z']
        },
        alert: {
            viewBox: '0 0 24 24',
            paths: ['M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z']
        },
        spinner: {
            viewBox: '0 0 24 24',
            isSpinner: true,
            circle: { cx: '12', cy: '12', r: '9', strokeOpacity: '0.25' },
            path: { d: 'M12 3a9 9 0 0 1 9 9', strokeLinecap: 'round' }
        },
        // --- Reference SVG Definitions ---
        checkmark: {
            viewBox: '0 0 24 24',
            paths: ['M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z']
        },
        plus: {
            viewBox: '0 0 24 24',
            paths: ['M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z']
        },
        externalLink: {
            viewBox: '0 0 24 24',
            paths: ['M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z']
        }
    };

    /**
     * Builds a native SVGSVGElement without triggering TrustedHTML / DOMParser restrictions.
     * @param {Object|null} iconDef
     * @returns {SVGSVGElement|null}
     */
    function createSvgElement(iconDef) {
        if (!iconDef) return null;
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', iconDef.viewBox || '0 0 24 24');
        svg.setAttribute('width', '20');
        svg.setAttribute('height', '20');

        if (iconDef.isSpinner) {
            svg.setAttribute('fill', 'none');
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '2.5');
            svg.setAttribute('class', 'yt-spec-button-shape-next__spinner');

            const circle = document.createElementNS(SVG_NS, 'circle');
            circle.setAttribute('cx', iconDef.circle.cx);
            circle.setAttribute('cy', iconDef.circle.cy);
            circle.setAttribute('r', iconDef.circle.r);
            circle.setAttribute('fill', 'none');
            circle.setAttribute('stroke', 'currentColor');
            circle.setAttribute('stroke-width', '2.5');
            circle.setAttribute('stroke-opacity', iconDef.circle.strokeOpacity);
            svg.appendChild(circle);

            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('d', iconDef.path.d);
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', 'currentColor');
            path.setAttribute('stroke-width', '2.5');
            path.setAttribute('stroke-linecap', iconDef.path.strokeLinecap);
            svg.appendChild(path);
        } else {
            svg.setAttribute('fill', 'currentColor');
            (iconDef.paths || []).forEach(d => {
                const path = document.createElementNS(SVG_NS, 'path');
                path.setAttribute('d', d);
                svg.appendChild(path);
            });
        }
        return svg;
    }

    /**
     * Modular factory and state manager for native-styled YouTube buttons.
     */
    class YTButton {
        /**
         * @param {Object} options
         * @param {string} [options.id]
         * @param {'button'|'a'} [options.tag='button']
         * @param {'button'|'submit'} [options.type='button']
         * @param {string} [options.label='']
         * @param {string} [options.title='']
         * @param {Object|null} [options.icon=null] - SVG icon definition
         * @param {string} [options.variant='tonal'] - 'tonal' | 'brand-mb' | 'brand-lb' | 'update' | 'sync' | 'report' | 'error' | 'info'
         * @param {string} [options.href='']
         * @param {string} [options.target='_blank']
         * @param {boolean} [options.disabled=false]
         * @param {Function} [options.onClick]
         */
        constructor(options = {}) {
            this.container = document.createElement('div');
            this.container.className = `musicbrainz-button-renderer ${Config.CLASS_NAMES.BUTTON_RENDERER}`;

            this.tag = options.tag || (options.href ? 'a' : 'button');
            this.element = document.createElement(this.tag);
            this.element.className = 'ytSpecButtonShapeNextHost ytSpecButtonShapeNextSizeM ytSpecButtonShapeNextMono yt-spec-button-shape-next ytSpecButtonShapeNextEnableBackdropFilterExperiment ytSpecButtonShapeNextMainstageIconSize ytSpecButtonShapeNextMainstagePadding';

            if (this.tag === 'button') {
                this.element.type = options.type || 'button';
            }

            this._currentIcon = null;
            this._originalIcon = null;

            this.iconContainer = document.createElement('div');
            this.iconContainer.className = 'ytSpecButtonShapeNextIcon ytSpecButtonShapeNextElevatedContent yt-spec-button-shape-next__icon';
            this.iconContainer.setAttribute('aria-hidden', 'true');
            this.iconContainer.style.display = 'none';

            this.textContainer = document.createElement('div');
            this.textContainer.className = 'ytSpecButtonShapeNextButtonTextContent ytSpecButtonShapeNextElevatedContent yt-spec-button-shape-next__button-text-content';

            this.textSpan = document.createElement('span');
            this.textSpan.className = 'ytAttributedStringHost ytAttributedStringWhiteSpaceNoWrap';
            this.textSpan.setAttribute('role', 'text');
            this.textContainer.appendChild(this.textSpan);

            this.element.appendChild(this.iconContainer);
            this.element.appendChild(this.textContainer);
            this.container.appendChild(this.element);

            this.update(options);
        }

        _renderIcon(icon) {
            while (this.iconContainer.firstChild) {
                this.iconContainer.removeChild(this.iconContainer.firstChild);
            }
            const svgNode = createSvgElement(icon);
            if (svgNode) {
                this.iconContainer.appendChild(svgNode);
                this.iconContainer.style.display = 'inline-flex';
                this.element.classList.add('ytSpecButtonShapeNextIconLeading', 'yt-spec-button-shape-next--icon-leading');
            } else {
                this.iconContainer.style.display = 'none';
                this.element.classList.remove('ytSpecButtonShapeNextIconLeading', 'yt-spec-button-shape-next--icon-leading');
            }
        }

        update({ label, title, icon, variant, href, target, disabled, onClick }) {
            if (label !== undefined) {
                this.textSpan.textContent = label;
                this.element.setAttribute('aria-label', label);
            }
            if (title !== undefined) {
                this.element.title = title;
            }
            if (icon !== undefined) {
                this._currentIcon = icon;
                this._originalIcon = null;
                this._renderIcon(icon);
            }
            if (variant !== undefined) {
                this.element.className = this.element.className.replace(/yt-spec-button-shape-next--(brand-mb|brand-lb|update|sync|report|error|info|tonal|mono)|ytSpecButtonShapeNext(Tonal|Filled)/g, '').trim();
                const variantClass = variant === 'tonal'
                    ? 'ytSpecButtonShapeNextTonal yt-spec-button-shape-next--tonal'
                    : `ytSpecButtonShapeNextFilled yt-spec-button-shape-next--${variant}`;
                this.element.className = `${this.element.className} ${variantClass}`.replace(/\s+/g, ' ').trim();
            }
            if (href !== undefined && this.tag === 'a') {
                if (href === null) {
                    this.element.removeAttribute('href');
                } else {
                    this.element.href = href;
                    if (target !== undefined) this.element.target = target;
                }
            }
            if (disabled !== undefined) {
                if (this.tag === 'button') {
                    this.element.disabled = disabled;
                } else {
                    this.element.classList.toggle('disabled', disabled);
                    if (disabled) {
                        this.element.removeAttribute('href');
                    }
                }
                if (!disabled) {
                    this.setPending(false);
                }
            }
            if (onClick !== undefined) {
                if (this._clickHandler) {
                    this.element.removeEventListener('click', this._clickHandler);
                    this._clickHandler = null;
                }
                if (onClick) {
                    this._clickHandler = onClick;
                    this.element.addEventListener('click', this._clickHandler);
                }
            }
        }

        setPending(isPending) {
            this.container.style.opacity = isPending ? '0.7' : '';
            this.container.style.pointerEvents = isPending ? 'none' : '';
            if (this.tag === 'button') {
                this.element.disabled = isPending;
            }
            if (isPending) {
                if (!this._originalIcon && this._currentIcon) {
                    this._originalIcon = this._currentIcon;
                }
                this._renderIcon(SVGIcons.spinner);
            } else if (this._originalIcon) {
                this._renderIcon(this._originalIcon);
                this._originalIcon = null;
            }
        }

        show() {
            this.container.style.display = 'inline-flex';
        }

        hide() {
            this.container.style.display = 'none';
        }
    }

    /**
     * General utility functions.
     */
    const Utils = {
        /**
         * Asynchronously sleeps for the given duration in milliseconds.
         * @param {number} ms
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<void>}
         */
        sleep: function (ms, signal = null) {
            if (signal?.aborted) return Promise.resolve();
            return new Promise(resolve => {
                const onAbort = () => {
                    clearTimeout(timer);
                    resolve();
                };
                const timer = setTimeout(() => {
                    signal?.removeEventListener('abort', onAbort);
                    resolve();
                }, ms);
                signal?.addEventListener('abort', onAbort, { once: true });
            });
        },

        /**
         * Waits for an element matching the given CSS selector to appear in the DOM.
         * @param {string} selector - The CSS selector of the element to wait for.
         * @param {number} [timeout=15000] - The maximum time (in milliseconds) to wait for the element.
         * @param {AbortSignal|null} [signal=null] - Optional AbortSignal to cancel waiting.
         * @returns {Promise<Element>} A promise that resolves with the element once found, or rejects on timeout/abort.
         */
        waitForElement: function (selector, timeout = 15000, signal = null) {
            return new Promise((resolve, reject) => {
                if (signal?.aborted) {
                    reject(new DOMException('The operation was aborted', 'AbortError'));
                    return;
                }
                const element = document.querySelector(selector);
                if (element) {
                    resolve(element);
                    return;
                }

                let observer;
                const cleanup = () => {
                    clearTimeout(timer);
                    if (observer) observer.disconnect();
                    signal?.removeEventListener('abort', onAbort);
                };
                const onAbort = () => {
                    cleanup();
                    reject(new DOMException('The operation was aborted', 'AbortError'));
                };
                const timer = setTimeout(() => {
                    cleanup();
                    reject(new Error(`Timeout waiting for element with selector: ${selector}`));
                }, timeout);

                signal?.addEventListener('abort', onAbort, { once: true });

                observer = new MutationObserver(() => {
                    const targetElement = document.querySelector(selector);
                    if (targetElement) {
                        cleanup();
                        resolve(targetElement);
                    }
                });
                observer.observe(document.documentElement, {
                    childList: true,
                    subtree: true
                });
            });
        },

        /**
         * Safely extracts plain text from various YouTube internal title/text renderer object shapes.
         * @param {*} obj - The text object, runs array, or string from YouTube renderer payloads.
         * @returns {string}
         */
        extractTextFromYtObject: function (obj) {
            if (!obj) return '';
            if (typeof obj === 'string') return obj.trim();
            if (typeof obj.content === 'string') return obj.content.trim();
            if (typeof obj.text === 'string') return obj.text.trim();
            if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
            if (Array.isArray(obj.runs)) {
                return obj.runs.map(r => r?.text || '').join('').trim();
            }
            if (obj.dynamicTextViewModel) {
                return this.extractTextFromYtObject(obj.dynamicTextViewModel.text || obj.dynamicTextViewModel);
            }
            if (obj.title) {
                return this.extractTextFromYtObject(obj.title);
            }
            return '';
        },

        /**
         * Resolves and unwraps YouTube redirect URLs (e.g., https://www.youtube.com/redirect?q=...).
         * @param {string} rawUrl
         * @returns {string|null}
         */
        unwrapRedirectUrl: function (rawUrl) {
            if (!rawUrl || typeof rawUrl !== 'string') return null;
            let urlStr = rawUrl.trim();
            if (!urlStr) return null;

            try {
                if (urlStr.includes('/redirect?') || urlStr.includes('youtube.com/redirect?')) {
                    const parsed = new URL(urlStr, location.origin);
                    const target = parsed.searchParams.get('q');
                    if (target) {
                        urlStr = target;
                    }
                }
            } catch {
                // Ignore parse errors, proceed with current string
            }

            // Ensure protocol is attached if string looks like a domain/path without leading slash
            if (!/^https?:\/\//i.test(urlStr) && !urlStr.startsWith('/') && !urlStr.startsWith('#')) {
                urlStr = `https://${urlStr}`;
            }

            return urlStr;
        },

        /**
         * Sanitizes external candidate URLs by unwrapping redirects and enforcing https.
         * (MBS's built-in URLCleanup.js handles full canonical normalization upon form load).
         * @param {string} url
         * @returns {string}
         */
        cleanExternalUrl: function (url) {
            if (!url || typeof url !== 'string') return '';
            try {
                let u = this.unwrapRedirectUrl(url) || url.trim();
                u = u.replace(/(%e2%80%8e|\u200e)$/i, '');
                if (!/^https?:\/\//i.test(u)) {
                    u = 'https://' + u;
                }
                return u.trim();
            } catch {
                return url.trim();
            }
        },

        /**
         * Normalizes an external URL for case-insensitive equivalence comparisons
         * (unifying web/mobile subdomains, aliases, stripping locale routes and ID slugs).
         * @param {string} url
         * @returns {string}
         */
        normalizeComparableUrl: function (url) {
            if (!url || typeof url !== 'string') return '';
            try {
                let u = (this.unwrapRedirectUrl(url) || url).trim().toLowerCase();
                u = u.replace(/(%e2%80%8e|\u200e)$/i, '');
                // Standardize protocol & common web/mobile subdomains
                u = u.replace(/^https?:\/\//i, '');
                u = u.replace(/^(?:www\.|m\.|mobile\.|open\.|play\.|beta\.)+/i, '');
                // Domain rebrands / aliases
                u = u.replace(/^x\.com\//i, 'twitter.com/');
                u = u.replace(/^threads\.net\//i, 'threads.com/');
                u = u.replace(/^itunes\.apple\.com\//i, 'music.apple.com/');
                u = u.replace(/^(?:fb\.com|facebook\.com)\//i, 'facebook.com/');
                // Strip query string and fragment
                u = u.split(/[?#]/)[0].replace(/\/+$/, '');
                // Strip 2-letter country/language routes (e.g., /us/, /ca/, /intl-de/)
                u = u.replace(/\/(?:intl-[a-z]{2}|[a-z]{2}(?:-[a-z]{2,4})?)(?=\/|$)/gi, '');
                // Strip slugs attached to numeric IDs: /12345-slug -> /12345, /id12345 -> /12345
                u = u.replace(/\/(\d{4,})-[^/]+/g, '/$1');
                u = u.replace(/\/id(\d{4,})/g, '/$1');
                // Strip intermediate text slugs before numeric IDs: /artist/slug/12345 -> /artist/12345
                u = u.replace(/\/([a-z]+)\/[^/]+\/(\d{4,})$/i, '/$1/$2');
                return u;
            } catch {
                return url.toLowerCase().trim();
            }
        },

        /**
         * Checks if two external URLs refer to the same resource.
         * @param {string} urlA
         * @param {string} urlB
         * @returns {boolean}
         */
        isSameExternalUrl: function (urlA, urlB) {
            const a = this.normalizeComparableUrl(urlA);
            const b = this.normalizeComparableUrl(urlB);
            if (!a || !b) return false;
            if (a === b) return true;

            const [hostA, ...pathA] = a.split('/');
            const [hostB, ...pathB] = b.split('/');
            if (hostA !== hostB) return false;

            // Only allow prefix matching on custom subdomains when one path is empty (e.g. artist.bandcamp.com matching /music)
            const isCustomSubdomain = hostA.includes('.') && hostA.split('.').length > 2;
            if (isCustomSubdomain && (pathA.length === 0 || pathB.length === 0)) {
                return true;
            }

            return false;
        },

        isInternalYouTubeUrl: function (url) {
            if (!url || typeof url !== 'string') return true;
            if (url.startsWith('/') || url.startsWith('#') || url.startsWith('javascript:')) return true;
            try {
                const parsed = new URL(url, location.origin);
                const host = parsed.hostname.toLowerCase();
                if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
                    if (parsed.pathname === '/redirect' && parsed.searchParams.has('q')) {
                        return false;
                    }
                    return true;
                }
                return host.endsWith('.googlevideo.com')
                    || host.endsWith('.gstatic.com')
                    || host === 'google.com'
                    || host.endsWith('.google.com');
            } catch {
                return false;
            }
        },

        /**
         * Safely retrieves a configuration key from YouTube's ytcfg object.
         * @param {string} key
         * @param {*} [defaultValue=null]
         * @returns {*}
         */
        getYtcfgValue: function (key, defaultValue = null) {
            const ytcfg = pageWin.ytcfg;
            if (!ytcfg) return defaultValue;
            if (typeof ytcfg.get === 'function') {
                const val = ytcfg.get(key);
                if (val !== undefined && val !== null) return val;
            }
            if (ytcfg.data_ && ytcfg.data_[key] !== undefined && ytcfg.data_[key] !== null) {
                return ytcfg.data_[key];
            }
            return defaultValue;
        },

        /**
         * Performs an asynchronous HTTP request using GM.xmlHttpRequest with retry logic and exponential backoff.
         * @param {Object} details - The GM.xmlHttpRequest details object (method, url, headers, data).
         * @param {string} apiName - Name of the API for logging (e.g., "YouTube API", "MusicBrainz API").
         * @param {number} [currentRetry=0] - The current retry attempt.
         * @returns {Promise<Object>} A promise that resolves with the response object or rejects on error/exhausted retries.
         */
        gmXmlHttpRequest: function (details, apiName, currentRetry = 0) {
            const headers = {
                "User-Agent": USER_AGENT,
                "Referer": location.origin,
                "Origin": location.origin,
                ...details.headers
            };

            return new Promise((resolve, reject) => {
                try {
                    GM.xmlHttpRequest({
                        method: details.method || 'GET',
                        url: details.url,
                        headers: headers,
                        data: details.data || null,
                        anonymous: details.anonymous || false,
                        timeout: details.timeout || 10000,
                        onload: (response) => {
                            if (response.status >= 200 && response.status < 300) {
                                resolve(response);
                            } else if (response.status === 503 && currentRetry < Config.MAX_RETRIES) {
                                const delay = Config.INITIAL_RETRY_DELAY_MS * Math.pow(Config.RETRY_BACKOFF_FACTOR, currentRetry);
                                console.warn(`[${GM.info.script.name}] ${apiName} returned 503. Retrying in ${delay}ms (attempt ${currentRetry + 1}/${Config.MAX_RETRIES}).`);
                                setTimeout(() => {
                                    Utils.gmXmlHttpRequest(details, apiName, currentRetry + 1)
                                        .then(resolve)
                                        .catch(reject);
                                }, delay);
                            } else {
                                console.error(`[${GM.info.script.name}] ${apiName} request failed with status ${response.status}.`);
                                const error = new Error(`Request to ${apiName} failed with status ${response.status}: ${response.responseText}`);
                                error.status = response.status;
                                error.apiName = apiName;
                                reject(error);
                            }
                        },
                        onerror: (response) => {
                            console.error(`[${GM.info.script.name}] [XHR Callback] onerror received for ${apiName}. Response details:`, response);
                            if (!navigator.onLine) {
                                const waitForOnline = () => new Promise(resolve => {
                                    const handler = () => {
                                        window.removeEventListener('online', handler);
                                        resolve();
                                    };
                                    window.addEventListener('online', handler);
                                });

                                waitForOnline().then(() => {
                                    Utils.gmXmlHttpRequest(details, apiName, currentRetry)
                                        .then(resolve)
                                        .catch(reject);
                                });
                                return;
                            }

                            const error = new Error(`Network error for ${apiName}: ${response.statusText}`);
                            error.status = response.status;
                            error.apiName = apiName;
                            reject(error);
                        },
                        ontimeout: () => {
                            console.error(`[${GM.info.script.name}] [XHR Callback] ontimeout received for ${apiName}.`);
                            const error = new Error(`Request to ${apiName} timed out`);
                            error.status = 408;
                            error.apiName = apiName;
                            reject(error);
                        },
                        onabort: () => {
                            console.error(`[${GM.info.script.name}] [XHR Callback] onabort received for ${apiName}.`);
                            const error = new Error(`Request to ${apiName} aborted`);
                            error.status = 0;
                            error.apiName = apiName;
                            reject(error);
                        }
                    });
                } catch (err) {
                    console.error(`[${GM.info.script.name}] Direct crash scheduling GM.xmlHttpRequest for ${apiName}:`, err);
                    reject(err);
                }
            });
        },

        /**
         * Parses a block of text for track information using multiple regex patterns.
         * @param {string} text The raw text (e.g., YouTube description).
         * @returns {{parsedTracks: Array<Object>, unparsedLines: Array<string>}}
         */
        parseTracklist: function (text, fallbackArtist = '') {
            if (!text) {
                return { parsedTracks: [], unparsedLines: [] };
            }
            const safeFallbackArtist = typeof fallbackArtist === 'string' ? fallbackArtist.trim() : '';
            const tracklistPatterns = [
                { // Format: StartTime - EndTime Artist - Title
                    regex: /^((?:\d+:)?\d+:\d+)\s*[-–—]\s*(?:\d+:)?\d+\s+(.+?)\s*[-–—]\s*(.+)$/,
                    map: (match) => ({ timestampStr: match[1], artist: match[2], title: match[3] })
                },
                { // Format: Timestamp - Artist - Title
                    regex: /^((?:\d+:)?\d+:\d+)\s*[-–—]\s*(.+?)\s*[-–—]\s*(.+)$/,
                    map: (match) => ({ timestampStr: match[1], artist: match[2], title: match[3] })
                },
                { // Format: Timestamp [Artist] - Title or Timestamp Artist - Title
                    regex: /^((?:\d+:)?\d+:\d+)\s+(?:\[(.+?)\]|(.+?))\s*[-–—]\s*(.+)$/,
                    map: (match) => ({ timestampStr: match[1], artist: match[2] || match[3], title: match[4] })
                },
                { // Format: Artist - Title (Timestamp)
                    regex: /^(.+?)\s*[-–—]\s*(.+?)\s+\(?((\d+:)?\d+:\d+)\)?$/,
                    map: (match) => ({ artist: match[1], title: match[2], timestampStr: match[3] })
                },
                { // Format: (Timestamp): Artist - Title
                    regex: /^\(((?:\d+:)?\d+:\d+)\):?\s+(.+?)\s*[-–—]\s*(.+)$/,
                    map: (match) => ({ timestampStr: match[1], artist: match[2], title: match[3] })
                },
                { // Format: Title StartTime - EndTime OR Artist - Title StartTime - EndTime
                    regex: /^(.+?)(?:\s*[-–—]\s*(.+?))?\s+((?:\d+:)?\d+:\d+)\s*[-–—]\s*(?:\d+:)?\d+:\d+$/,
                    map: (match) => ({
                        timestampStr: match[3],
                        artist: match[2] ? match[1] : '',
                        title: match[2] || match[1]
                    })
                }
            ];

            const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
            const parsedTracks = [];
            const unparsedLines = [];

            for (const line of lines) {
                let matched = false;
                for (const pattern of tracklistPatterns) {
                    const match = line.match(pattern.regex);
                    if (match) {
                        const { timestampStr, artist, title } = pattern.map(match);
                        const timeParts = timestampStr.split(':').map(Number);
                        let timestampSeconds = 0;
                        if (timeParts.length === 2) { // MM:SS
                            timestampSeconds = timeParts[0] * 60 + timeParts[1];
                        } else if (timeParts.length === 3) { // HH:MM:SS
                            timestampSeconds = timeParts[0] * 3600 + timeParts[1] * 60 + timeParts[2];
                        }

                        // Use the matched artist, or the fallback channel name if missing
                        const finalArtist = artist ? artist.trim() : safeFallbackArtist;

                        parsedTracks.push({
                            artist: finalArtist,
                            title: title.trim(),
                            timestamp: timestampStr.trim(),
                            timestampSeconds,
                            originalLine: line
                        });

                        matched = true;
                        break;
                    }
                }
                if (!matched) {
                    unparsedLines.push(line);
                }
            }
            return { parsedTracks, unparsedLines };
        },

        /**
         * Finds the Longest Common Subsequence (LCS) of two arrays.
         * @param {Array<any>} arr1
         * @param {Array<any>} arr2
         * @returns {Array<any>}
         */
        findLCS: function (arr1, arr2) {
            const m = arr1.length;
            const n = arr2.length;
            const dp = Array(m + 1).fill(0).map(() => Array(n + 1).fill(0));

            for (let i = 1; i <= m; i++) {
                for (let j = 1; j <= n; j++) {
                    if (arr1[i - 1] === arr2[j - 1]) {
                        dp[i][j] = 1 + dp[i - 1][j - 1];
                    } else {
                        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
                    }
                }
            }

            // Backtrack from dp[m][n] to reconstruct the LCS
            const lcs = [];
            let i = m, j = n;
            while (i > 0 && j > 0) {
                if (arr1[i - 1] === arr2[j - 1]) {
                    lcs.unshift(arr1[i - 1]);
                    i--; j--;
                } else if (dp[i - 1][j] > dp[i][j - 1]) {
                    i--;
                } else {
                    j--;
                }
            }
            return lcs;
        },

        /**
         * Groups a sorted list of deletion indices into consecutive chunks for batching.
         * @param {number[]} indices - A list of indices to delete, sorted in descending order.
         * @returns {Array<{index: number, count: number}>} An array of chunks to delete.
         */
        groupDeletions: function (indices) {
            if (indices.length === 0) {
                return [];
            }

            const groups = [];
            let currentGroup = { index: indices[0], count: 1 };

            for (let i = 1; i < indices.length; i++) {
                if (indices[i] === currentGroup.index - 1) {
                    currentGroup.index = indices[i];
                    currentGroup.count++;
                } else {
                    groups.push(currentGroup);
                    currentGroup = { index: indices[i], count: 1 };
                }
            }
            groups.push(currentGroup);
            return groups;
        }
    };

    /**
     * Shared Schema Parser for YouTube Innertube API JSON payloads.
     */
    const YouTubeSchemaParser = {
        /**
         * Extracts external profile links from schema.org / microformat sameAs arrays and strings,
         * as well as YouTube redirect URLs (youtube.com/redirect?q=...).
         * @param {Object} obj
         * @param {Set<string>} [discoveredUrls=new Set()]
         * @param {WeakSet<Object>} [seenObjects=new WeakSet()]
         * @returns {Set<string>}
         */
        findExternalLinksInPayload: function (obj, discoveredUrls = new Set(), seenObjects = new WeakSet()) {
            if (!obj || typeof obj !== 'object') return discoveredUrls;
            if (seenObjects.has(obj)) return discoveredUrls;
            seenObjects.add(obj);

            if (Array.isArray(obj)) {
                for (const item of obj) {
                    if (item && typeof item === 'object') {
                        this.findExternalLinksInPayload(item, discoveredUrls, seenObjects);
                    }
                }
                return discoveredUrls;
            }

            // Extract sameAs (array or string: schema.org, JSON-LD, microformat)
            if (Array.isArray(obj.sameAs)) {
                for (const rawUrl of obj.sameAs) {
                    const clean = Utils.unwrapRedirectUrl(rawUrl);
                    if (clean && !Utils.isInternalYouTubeUrl(clean)) {
                        discoveredUrls.add(clean);
                    }
                }
            } else if (typeof obj.sameAs === 'string') {
                const clean = Utils.unwrapRedirectUrl(obj.sameAs);
                if (clean && !Utils.isInternalYouTubeUrl(clean)) {
                    discoveredUrls.add(clean);
                }
            }

            // Also check redirect URLs in obj.url, obj.q, commandMetadata.webCommandMetadata.url, urlEndpoint.url
            const candidateUrls = [
                obj.url,
                obj.q,
                obj.commandMetadata?.webCommandMetadata?.url,
                obj.urlEndpoint?.url
            ];
            for (const candidate of candidateUrls) {
                if (candidate && typeof candidate === 'string' && (candidate.includes('/redirect?') || candidate.includes('youtube.com/redirect?'))) {
                    const clean = Utils.unwrapRedirectUrl(candidate);
                    if (clean && !Utils.isInternalYouTubeUrl(clean)) {
                        discoveredUrls.add(clean);
                    }
                }
            }

            // Skip heavy subtrees that never contain channel metadata / sameAs
            const skipKeys = new Set([
                'videoRenderer',
                'reelItemRenderer',
                'commentRenderer',
                'postRenderer',
                'compactVideoRenderer',
                'playlistRenderer',
                'shelfRenderer',
                'richItemRenderer',
                'richGridRenderer',
                'horizontalListRenderer',
                'thumbnail',
                'avatar',
                'lottieData',
                'themedPalette',
                'trackingParams'
            ]);

            for (const key of Object.keys(obj)) {
                if (skipKeys.has(key)) continue;
                const val = obj[key];
                if (val && typeof val === 'object') {
                    this.findExternalLinksInPayload(val, discoveredUrls, seenObjects);
                }
            }

            return discoveredUrls;
        },

        /**
         * Cleans external URLs, filters out YouTube URLs, and deduplicates using Utils.isSameExternalUrl.
         * @param {Iterable<string>|Array<string>} rawLinks
         * @returns {string[]}
         */
        filterAndCleanExternalLinks: function (rawLinks) {
            if (!rawLinks) return [];
            const isYouTubeUrl = (u) => {
                try {
                    const parsed = new URL(u);
                    return /^(www\.)?(m\.)?youtube\.com$/i.test(parsed.hostname) || /^youtu\.be$/i.test(parsed.hostname);
                } catch {
                    return /youtube\.com|youtu\.be/i.test(u);
                }
            };

            const cleanedLinks = [];
            for (const link of rawLinks) {
                if (!link) continue;
                const cleaned = Utils.cleanExternalUrl(link);
                if (!cleaned || isYouTubeUrl(cleaned)) continue;
                const alreadySeen = cleanedLinks.some(existing => Utils.isSameExternalUrl(existing, cleaned));
                if (!alreadySeen) {
                    cleanedLinks.push(cleaned);
                }
            }
            return cleanedLinks;
        },

        /**
         * Parses a playerResponse payload (from Innertube or movie_player.getPlayerResponse())
         * and returns standard ytData structure, or null if invalid/mismatched.
         * @param {Object} playerResponse
         * @param {string} expectedVideoId
         * @returns {Object|null}
         */
        parsePlayerResponse: function (playerResponse, expectedVideoId) {
            if (!playerResponse || typeof playerResponse !== 'object') return null;
            if (playerResponse.videoDetails?.videoId !== expectedVideoId) return null;

            const videoDetails = playerResponse.videoDetails;
            if (!videoDetails || !videoDetails.title || (!videoDetails.author && !videoDetails.channelId)) {
                return null;
            }

            const title = videoDetails.title || '';
            const channelTitle = videoDetails.author || '';
            const channelId = videoDetails.channelId || '';
            const microformat = playerResponse.microformat?.playerMicroformatRenderer;

            let channelHandle = null;
            let handleSource = null;

            const ownerProfileUrl = microformat?.ownerProfileUrl;
            const handleMatch = ownerProfileUrl ? ownerProfileUrl.match(/\/(@[^\/?#]+)/) : null;
            if (handleMatch) {
                channelHandle = decodeURIComponent(handleMatch[1]);
                handleSource = 'player_microformat';
            } else if (channelId) {
                const cached = DOMScanner.getChannelRecord(channelId);
                if (cached?.handle) {
                    channelHandle = cached.handle.startsWith('@') ? cached.handle : `@${cached.handle}`;
                    handleSource = 'cache';
                }
            }

            if (channelId && channelHandle) {
                DOMScanner.cacheChannelData(channelHandle, channelId, null, false, channelTitle);
            }

            const durationSeconds = parseInt(microformat?.lengthSeconds || videoDetails.lengthSeconds || '0', 10);
            const directMs = parseInt(playerResponse.streamingData?.adaptiveFormats?.[0]?.approxDurationMs || '0', 10);

            const description = (
                videoDetails.shortDescription
                ?? microformat?.description?.simpleText
                ?? ''
            ).trim();

            const category = microformat?.category || '';
            const { parsedTracks } = Utils.parseTracklist(description, channelTitle);

            return {
                id: expectedVideoId,
                snippet: {
                    title,
                    channelTitle,
                    channelId,
                    channelHandle,
                    handleSource,
                    description,
                    hasDescription: description.length > 0,
                    hasTracklist: parsedTracks.length > 0,
                    tracklistCount: parsedTracks.length,
                    category
                },
                contentDetails: {
                    duration: `PT${durationSeconds}S`,
                    durationMs: durationSeconds * 1000,
                    directMs
                }
            };
        },

        /**
         * Parses a browseResponse payload (from Innertube or ytd-browse.data)
         * and returns standard channelData structure, or null if invalid/mismatched.
         * @param {Object} browseResponse
         * @param {string|null} [expectedTarget=null] - Expected handle (@...) or channel ID (UC...)
         * @returns {Object|null}
         */
        parseBrowseResponse: function (browseResponse, expectedTarget = null) {
            if (!browseResponse || typeof browseResponse !== 'object') return null;

            // 1. Extract channelId
            const channelId = browseResponse.metadata?.channelMetadataRenderer?.externalId
                || browseResponse.header?.c4TabbedHeaderRenderer?.channelId
                || browseResponse.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.actions?.flexibleActionsViewModel?.actionsRows?.[0]?.actions?.[0]?.subscribeButtonViewModel?.channelId
                || browseResponse.microformat?.microformatDataRenderer?.channelProfileMicroformatDetails?.profilePage?.mainEntity?.url?.match(/\/channel\/(UC[A-Za-z0-9_-]+)/)?.[1];

            // 2. Extract handle
            let handle = null;
            const vanityUrl = browseResponse.metadata?.channelMetadataRenderer?.vanityChannelUrl;
            const vanityMatch = vanityUrl ? vanityUrl.match(/\/(@[^\/?#]+)/) : null;
            if (vanityMatch) {
                handle = vanityMatch[1];
            } else if (browseResponse.microformat?.microformatDataRenderer?.channelProfileMicroformatDetails?.profilePage?.mainEntity?.alternateName) {
                handle = browseResponse.microformat.microformatDataRenderer.channelProfileMicroformatDetails.profilePage.mainEntity.alternateName;
            } else if (browseResponse.header?.c4TabbedHeaderRenderer?.channelHandleText?.runs?.[0]?.text) {
                handle = browseResponse.header.c4TabbedHeaderRenderer.channelHandleText.runs[0].text;
            } else {
                const metadataRows = browseResponse.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows;
                if (Array.isArray(metadataRows)) {
                    for (const row of metadataRows) {
                        for (const part of (row?.metadataParts || [])) {
                            const text = Utils.extractTextFromYtObject(part?.text);
                            const m = text.match(/(@[^\s/?#]+)/);
                            if (m) {
                                handle = m[1];
                                break;
                            }
                        }
                        if (handle) break;
                    }
                }
            }

            if (handle) {
                handle = decodeURIComponent(handle).trim();
                if (!handle.startsWith('@')) handle = `@${handle}`;
            }

            // 3. Validation against expectedTarget (reject stale SPA browse objects)
            if (expectedTarget) {
                const targetClean = decodeURIComponent(expectedTarget).replace(/^@+/, '').toLowerCase();
                if (expectedTarget.startsWith('UC')) {
                    if (channelId !== expectedTarget) return null;
                } else {
                    const handleMatches = handle && handle.toLowerCase() === `@${targetClean}`;
                    const vanityMatches = vanityUrl && decodeURIComponent(vanityUrl).toLowerCase().endsWith(`/${targetClean}`);
                    const cachedMatches = DOMScanner.getChannelRecord(targetClean)?.channelId === channelId;
                    if (!handleMatches && !vanityMatches && !cachedMatches) {
                        return null;
                    }
                }
            }

            if (!channelId || !channelId.startsWith('UC')) {
                return null;
            }

            // Fallback handle from cache if browse response didn't contain handle
            if (!handle) {
                const cached = DOMScanner.getChannelRecord(channelId);
                if (cached?.handle) {
                    handle = cached.handle.startsWith('@') ? cached.handle : `@${cached.handle}`;
                }
            }

            // 4. Extract channelTitle
            const channelTitle = (
                browseResponse.metadata?.channelMetadataRenderer?.title
                || browseResponse.microformat?.microformatDataRenderer?.channelProfileMicroformatDetails?.profilePage?.mainEntity?.name
                || browseResponse.header?.pageHeaderRenderer?.pageTitle
                || browseResponse.header?.c4TabbedHeaderRenderer?.title
                || Utils.extractTextFromYtObject(browseResponse.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.title)
                || ''
            ).trim();

            if (!channelTitle) {
                return null;
            }

            // 5. Extract and clean external links
            const rawLinks = Array.from(this.findExternalLinksInPayload(browseResponse));
            const externalLinks = this.filterAndCleanExternalLinks(rawLinks);

            const canonicalUrl = new URL(`https://www.youtube.com/channel/${channelId}`).href;
            const handleUrl = handle ? new URL(`https://www.youtube.com/${handle.startsWith('@') ? handle : '@' + handle}`).href : null;

            return {
                channelId,
                handle,
                channelTitle,
                canonicalUrl,
                handleUrl,
                externalLinks,
                hasMicroformat: Boolean(browseResponse.microformat?.microformatDataRenderer)
            };
        }
    };

    /**
     * Primary extractor executing direct POST requests against YouTube's Innertube API.
     */
    const InnertubeExtractor = {
        /**
         * Safely retrieves Innertube API key and context, deep-cloning context
         * and optionally forcing Desktop WEB client for channel browse calls.
         * @param {boolean} [forceWebClient=false]
         * @returns {{ apiKey: string|null, context: Object|null }}
         * @private
         */
        _getContext: function (forceWebClient = false) {
            const apiKey = Utils.getYtcfgValue('INNERTUBE_API_KEY');
            const rawContext = Utils.getYtcfgValue('INNERTUBE_CONTEXT');
            if (!rawContext) return { apiKey, context: null };

            const context = JSON.parse(JSON.stringify(rawContext));
            if (forceWebClient) {
                if (!context.client) context.client = {};
                const isWebAlready = context.client.clientName === 'WEB';
                context.client.clientName = 'WEB';
                context.client.clientVersion = (isWebAlready && context.client.clientVersion)
                    ? context.client.clientVersion
                    : '2.20260220.00.00';
            }
            return { apiKey, context };
        },

        /**
         * Fetches and parses video data for a videoId via POST /youtubei/v1/player.
         * @param {string} videoId
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<{ data: Object|null, durationMs: number, source: string, error: Error|null }>}
         */
        extractVideoData: async function (videoId, signal = null) {
            const startTime = performance.now();
            try {
                if (signal?.aborted) {
                    throw new DOMException('The operation was aborted', 'AbortError');
                }
                const { apiKey, context } = this._getContext(false);
                if (!context) {
                    throw new Error('Missing Innertube context');
                }

                const url = `/youtubei/v1/player?prettyPrint=false${apiKey ? `&key=${apiKey}` : ''}`;
                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ context, videoId }),
                    signal
                });

                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }

                const raw = await res.json();
                const data = YouTubeSchemaParser.parsePlayerResponse(raw, videoId);
                return {
                    data,
                    durationMs: Math.round(performance.now() - startTime),
                    source: 'innertube_player',
                    error: null
                };
            } catch (err) {
                if (err?.name === 'AbortError' || signal?.aborted) {
                    throw err;
                }
                console.warn(`[${GM.info.script.name}] Innertube video extraction failed for ${videoId}:`, err);
                return {
                    data: null,
                    durationMs: Math.round(performance.now() - startTime),
                    source: 'innertube_player',
                    error: err
                };
            }
        },

        /**
         * Resolves a handle (@...) or path to canonical UC... channelId using resolve_url.
         * @param {string} handleOrPath
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<string|null>}
         */
        resolveChannelId: async function (handleOrPath, signal = null) {
            if (!handleOrPath) return null;
            if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
            const cached = DOMScanner.getChannelRecord(handleOrPath);
            if (cached?.channelId) return cached.channelId;

            try {
                const { apiKey, context } = this._getContext(false);
                if (!context) return null;

                const cleanTarget = handleOrPath.startsWith('/') ? handleOrPath : `/${handleOrPath}`;
                const resolveUrl = new URL(cleanTarget, 'https://www.youtube.com').href;
                const url = `/youtubei/v1/navigation/resolve_url?prettyPrint=false${apiKey ? `&key=${apiKey}` : ''}`;

                const res = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ context, url: resolveUrl }),
                    signal
                });

                if (res.ok) {
                    const data = await res.json();
                    const browseId = data?.endpoint?.browseEndpoint?.browseId;
                    if (browseId && browseId.startsWith('UC')) {
                        const cleanHandle = handleOrPath.replace(/^\/?@?/, '');
                        DOMScanner.cacheChannelData(cleanHandle, browseId);
                        return browseId;
                    }
                }
            } catch (err) {
                if (err?.name === 'AbortError' || signal?.aborted) throw err;
                console.warn(`[${GM.info.script.name}] Failed to resolve ${handleOrPath} via Innertube:`, err);
            }
            return null;
        },

        /**
         * Fetches and parses channel metadata and external links via POST /youtubei/v1/browse.
         * @param {string} expectedTarget - Handle (@...) or channel ID (UC...)
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<{ data: Object|null, durationMs: number, source: string, error: Error|null }>}
         */
        extractChannelData: async function (expectedTarget, signal = null) {
            const startTime = performance.now();
            if (signal?.aborted) {
                throw new DOMException('The operation was aborted', 'AbortError');
            }

            // Check verified session cache first
            const cached = DOMScanner.getChannelRecord(expectedTarget);
            if (cached?.innertubeFetched && cached.channelId && cached.channelTitle && Array.isArray(cached.externalLinks)) {
                return {
                    data: {
                        channelId: cached.channelId,
                        handle: cached.handle ? (cached.handle.startsWith('@') ? cached.handle : `@${cached.handle}`) : null,
                        channelTitle: cached.channelTitle,
                        canonicalUrl: new URL(`https://www.youtube.com/channel/${cached.channelId}`).href,
                        handleUrl: cached.handle ? new URL(`https://www.youtube.com/${cached.handle.startsWith('@') ? cached.handle : '@' + cached.handle}`).href : null,
                        externalLinks: cached.externalLinks,
                        hasMicroformat: true,
                        resolutionSource: 'session_cache'
                    },
                    durationMs: Math.round(performance.now() - startTime),
                    source: 'innertube_browse',
                    error: null
                };
            }

            try {
                let channelId = null;
                if (expectedTarget?.startsWith('UC')) {
                    channelId = expectedTarget;
                } else {
                    channelId = await this.resolveChannelId(expectedTarget, signal);
                }

                if (signal?.aborted) {
                    throw new DOMException('The operation was aborted', 'AbortError');
                }

                if (!channelId) {
                    throw new Error(`Could not resolve channelId for ${expectedTarget}`);
                }

                const { apiKey, context } = this._getContext(true);
                if (!context) {
                    throw new Error('Missing Innertube context');
                }

                const url = `/youtubei/v1/browse?prettyPrint=false${apiKey ? `&key=${apiKey}` : ''}`;
                const headers = {
                    'Content-Type': 'application/json',
                    'X-YouTube-Client-Name': '1'
                };
                if (context?.client?.clientVersion) {
                    headers['X-YouTube-Client-Version'] = context.client.clientVersion;
                }

                const res = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ context, browseId: channelId }),
                    signal
                });

                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }

                const raw = await res.json();
                const parsed = YouTubeSchemaParser.parseBrowseResponse(raw, expectedTarget);
                if (!parsed) {
                    throw new Error(`Failed to parse browse response for ${expectedTarget}`);
                }

                DOMScanner.cacheChannelData(parsed.handle || expectedTarget, parsed.channelId, parsed.externalLinks, true, parsed.channelTitle);
                parsed.resolutionSource = 'innertube_browse';

                return {
                    data: parsed,
                    durationMs: Math.round(performance.now() - startTime),
                    source: 'innertube_browse',
                    error: null
                };
            } catch (err) {
                if (err?.name === 'AbortError' || signal?.aborted) {
                    throw err;
                }
                console.warn(`[${GM.info.script.name}] Innertube channel extraction failed for ${expectedTarget}:`, err);
                return {
                    data: null,
                    durationMs: Math.round(performance.now() - startTime),
                    source: 'innertube_browse',
                    error: err
                };
            }
        }
    };

    /**
     * Handles all interactions with the ListenBrainz API.
     */
    const rateLimitState = {
        isBlocked: false,
        resetTime: 0,
    };

    const ListenBrainzAPI = {
        _searchCache: new Map(),
        /**
         * Generic helper for making requests to the ListenBrainz API.
         * @param {string} endpoint - The API endpoint path.
         * @param {Object} options - Configuration for the request.
         * @param {string} options.token - The user's ListenBrainz token.
         * @param {string} [options.method='GET'] - The HTTP method.
         * @param {Object|null} [options.body=null] - The JSON body for POST requests.
         * @returns {Promise<Object>} The parsed JSON response.
         */
        async apiRequest(endpoint, { token, method = 'GET', body = null }) {
            if (rateLimitState.isBlocked && Date.now() < rateLimitState.resetTime) {
                const waitMs = (rateLimitState.resetTime - Date.now()) + 100;
                console.warn(`[${GM.info.script.name}] Rate limited locally. Waiting ${Math.ceil(waitMs / 1000)}s...`);
                await new Promise(resolve => setTimeout(resolve, waitMs));
            }
            rateLimitState.isBlocked = false;
            const url = Config.LISTENBRAINZ_API_ROOT + endpoint;
            const headers = {
                ...(token ? { 'Authorization': `Token ${token}` } : {}),
                ...(body ? { 'Content-Type': 'application/json' } : {})
            };
            try {
                const response = await Utils.gmXmlHttpRequest({
                    method,
                    url,
                    headers,
                    data: body ? JSON.stringify(body) : null,
                }, 'ListenBrainz API');
                const remaining = response.responseHeaders.match(/x-ratelimit-remaining:\s*(\d+)/i);
                const resetIn = response.responseHeaders.match(/x-ratelimit-reset-in:\s*(\d+)/i);

                if (remaining && resetIn && parseInt(remaining[1], 10) === 0) {
                    const resetInMs = parseInt(resetIn[1], 10) * 1000;
                    rateLimitState.isBlocked = true;
                    rateLimitState.resetTime = Date.now() + resetInMs;
                }

                if (response.status === 429) {
                    const retryAfter = response.responseHeaders.match(/retry-after:\s*(\d+)/i) || resetIn;
                    const retryAfterMs = parseInt(retryAfter ? retryAfter[1] : '10', 10) * 1000;
                    rateLimitState.isBlocked = true;
                    rateLimitState.resetTime = Date.now() + retryAfterMs;
                    console.warn(`[${GM.info.script.name}] 429 Rate limit exceeded. Waiting ${retryAfterMs / 1000}s before retrying...`);
                    await new Promise(resolve => setTimeout(resolve, retryAfterMs + 100));
                    return this.apiRequest(endpoint, { token, method, body });
                }

                return response.responseText ? JSON.parse(response.responseText) : {};
            } catch (error) {
                console.error(`[${GM.info.script.name}] ListenBrainz API Error:`, error);
                throw error;
            }
        },

        async searchPlaylists(query) {
            if (this._searchCache.has(query)) {
                return this._searchCache.get(query);
            }
            const token = await TokenManager.getToken();
            if (!token) throw new Error("ListenBrainz token not set.");

            const endpoint = `playlist/search?query=${encodeURIComponent(query)}&count=100`;
            const data = await this.apiRequest(endpoint, { token });
            this._searchCache.set(query, data);
            return data;
        },

        async lookupTrack(artist, title) {
            const token = await TokenManager.getToken();
            const endpoint = `metadata/lookup/?artist_name=${encodeURIComponent(artist)}&recording_name=${encodeURIComponent(title)}&metadata=false&inc=artist`;
            const data = await this.apiRequest(endpoint, { token });

            return data.recording_mbid ? { title, creator: artist, identifier: `https://musicbrainz.org/recording/${data.recording_mbid}` } : null;
        },

        async createPlaylist(token, title, annotation, tracks, isPublic) {
            const jspf = { playlist: { title, track: tracks, annotation, extension: { "https://musicbrainz.org/doc/jspf#playlist": { public: isPublic } } } };
            return this.apiRequest('playlist/create', { method: 'POST', token, body: jspf });
        },

        async fetchPlaylist(token, mbid) {
            const data = await this.apiRequest(`playlist/${mbid}`, { token });
            return data.playlist;
        },

        async deletePlaylistItems(token, mbid, index, count) {
            if (count === 0) return;
            return this.apiRequest(`playlist/${mbid}/item/delete`, { method: 'POST', token, body: { index, count } });
        },

        async addPlaylistItemAtOffset(token, mbid, offset, tracks) {
            const jspf = { playlist: { track: tracks } };
            return this.apiRequest(`playlist/${mbid}/item/add/${offset}`, { method: 'POST', token, body: jspf });
        },

        /**
         * Edits a playlist's core metadata, including title, annotation, visibility, and description.
         * @param {string} token - The user's ListenBrainz token.
         * @param {string} mbid - The MBID of the playlist to edit.
         * @param {Object} details - The metadata to update.
         * @param {string} details.title - The new title.
         * @param {string} details.annotation - The new annotation.
         * @param {boolean} details.isPublic - The public status.
         * @param {string} details.description - The full description to store in additional_metadata.
         */
        async editPlaylistMetadata(token, mbid, { title, annotation, isPublic, description }) {
            const jspf = {
                playlist: {
                    title,
                    annotation: annotation || '',
                    extension: {
                        "https://musicbrainz.org/doc/jspf#playlist": {
                            public: isPublic,
                            additional_metadata: { "youtube_description": description }
                        }
                    }
                }
            };
            return this.apiRequest(`playlist/edit/${mbid}`, { method: 'POST', token, body: jspf });
        },
    };

    /**
     * Scans the DOM for relevant elements and extracts information.
     */
    const DOMScanner = {
        _channelCache: new Map(),

        /**
         * Retrieves a cached channel record by channelId or handle.
         * @param {string} key - channelId (UC...) or handle (@handle or handle)
         * @returns {{ channelId?: string, handle?: string, externalLinks?: string[] }|null}
         */
        getChannelRecord: function (key) {
            if (!key || typeof key !== 'string') return null;
            const normalizedKey = key.startsWith('UC') ? key : decodeURIComponent(key).replace(/^@+/, '').trim().toLowerCase();
            return this._channelCache.get(normalizedKey) || null;
        },

        /**
         * Caches or updates a channel record mapping handle and channelId to a shared record.
         * @param {string} [handle]
         * @param {string} [channelId]
         * @param {string[]} [externalLinks]
         * @returns {{ channelId?: string, handle?: string, externalLinks?: string[] }}
         */
        cacheChannelData: function (handle, channelId, externalLinks = null, innertubeFetched = false, channelTitle = null) {
            const cleanHandle = handle ? decodeURIComponent(handle).replace(/^@+/, '').trim().toLowerCase() : null;
            const cleanId = channelId && channelId.startsWith('UC') ? channelId : null;

            if (!cleanHandle && !cleanId) return null;

            const recordById = cleanId ? this._channelCache.get(cleanId) : null;
            const recordByHandle = cleanHandle ? this._channelCache.get(cleanHandle) : null;

            // Guard against conflicting records: only merge if they belong to the same entity
            let record;
            if (recordById && recordByHandle) {
                if (recordById === recordByHandle) {
                    record = recordById;
                } else {
                    // Conflict: different existing records. Keep separate to prevent cross-creator pollution.
                    record = cleanId ? recordById : recordByHandle;
                }
            } else {
                record = recordById || recordByHandle || {};
            }

            // Prevent overwriting someone else's ID or handle
            if (cleanId) {
                if (record.channelId && record.channelId !== cleanId) {
                    record = { channelId: cleanId };
                } else {
                    record.channelId = cleanId;
                }
            }
            if (cleanHandle) {
                if (record.handle && record.handle !== cleanHandle) {
                    record = { handle: cleanHandle, ...(cleanId ? { channelId: cleanId } : {}) };
                } else {
                    record.handle = cleanHandle;
                }
            }

            if (channelTitle && typeof channelTitle === 'string') {
                record.channelTitle = channelTitle;
            }
            if (Array.isArray(externalLinks)) {
                record.externalLinks = externalLinks;
            }
            if (innertubeFetched) {
                record.innertubeFetched = true;
            }

            // Index under both keys pointing to the same shared object reference
            if (record.channelId) this._channelCache.set(record.channelId, record);
            if (record.handle) this._channelCache.set(record.handle, record);

            return record;
        },

        /**
         * Resolves a channel @handle to its canonical UC... channelId using Innertube resolve_url.
         * @param {string} handle
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<string|null>}
         */
        resolveChannelId: function (handle, signal = null) {
            return InnertubeExtractor.resolveChannelId(handle, signal);
        },

        /**
         * Outputs a consolidated Wide Event summary for video data extraction and MusicBrainz matching.
         * @param {Object} summary
         */
        logVideoSummary: function (summary) {
            const {
                ytData,
                canonicalYtUrl,
                urlsToQuery = [],
                mbResults = new Map(),
                cachedUrlMap = new Map(),
                outcome = 'unknown',
                actionResult = null,
                timing = {},
                error = null
            } = summary;

            const formatMsToHms = (ms) => {
                if (ms === null || ms === undefined || isNaN(ms)) return 'N/A';
                const totalSec = Math.floor(ms / 1000);
                const h = Math.floor(totalSec / 3600);
                const m = Math.floor((totalSec % 3600) / 60);
                const s = totalSec % 60;
                const pad = (n) => String(n).padStart(2, '0');
                return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
            };

            let cacheHits = 0;
            let cacheMisses = 0;

            const lookups = urlsToQuery.map(url => {
                const mbUrlEntity = mbResults.get(url);
                const lookupError = mbResults?.errors?.get?.(url) || null;
                const isVideo = url.includes('/watch?v=');
                const source = mbResults.sources?.get(url) || (cachedUrlMap.get(url) ? 'cache' : 'network');
                if (source === 'cache') {
                    cacheHits++;
                } else {
                    cacheMisses++;
                }

                if (lookupError) {
                    return {
                        url,
                        type: isVideo ? 'video' : 'channel',
                        source,
                        status: 'error',
                        matches: null,
                        error: lookupError.message
                    };
                }

                if (isVideo) {
                    const recordingRelations = (mbUrlEntity?.relations || []).filter(
                        rel => rel['type-id'] === Config.MUSICBRAINZ_FREE_STREAMING_RELATION_TYPE_ID &&
                            rel['target-type'] === 'recording' &&
                            rel.recording && rel.recording.id
                    );
                    const matches = recordingRelations.map(r => ({
                        id: r.recording.id,
                        title: r.recording.title,
                        length: r.recording.length
                    }));
                    return {
                        url,
                        type: 'video',
                        source,
                        status: matches.length > 0 ? 'linked' : 'unlinked',
                        matches: matches.length > 0 ? matches : null
                    };
                }

                const entities = [];
                if (mbUrlEntity?.relations) {
                    for (const rel of mbUrlEntity.relations) {
                        const targetType = rel['target-type'];
                        const targetObj = targetType ? rel[targetType] : null;
                        if (targetObj && targetObj.id) {
                            entities.push({
                                targetType,
                                id: targetObj.id,
                                name: targetObj.name || targetObj.title || ''
                            });
                        }
                    }
                }
                return {
                    url,
                    type: 'channel',
                    source,
                    status: entities.length > 0 ? 'linked' : 'unlinked',
                    matches: entities.length > 0 ? entities : null
                };
            });

            const lookupDiagnostics = mbResults?.diagnostics ? {
                ...mbResults.diagnostics,
                cacheHits,
                cacheMisses
            } : null;

            console.info(`[${GM.info.script.name}] Video: "${ytData ? (ytData.snippet.title || ytData.id) : 'N/A'}"`, {
                event: 'video_processed',
                version: GM.info.script.version,
                videoId: ytData ? ytData.id : '',
                videoTitle: ytData ? ytData.snippet.title : '',
                canonicalUrl: canonicalYtUrl || (ytData ? `https://www.youtube.com/watch?v=${ytData.id}` : null),
                videoDuration: ytData ? `${formatMsToHms(ytData.contentDetails.durationMs)} (${ytData.contentDetails.durationMs || 0}ms)` : 'N/A',
                category: ytData?.snippet?.category || 'N/A',
                hasDescription: Boolean(ytData?.snippet?.hasDescription),
                hasTracklist: Boolean(ytData?.snippet?.hasTracklist),
                channel: {
                    title: ytData ? ytData.snippet.channelTitle : '',
                    id: ytData ? ytData.snippet.channelId : '',
                    handle: ytData ? ytData.snippet.channelHandle : '',
                    handleSource: ytData?.snippet?.handleSource || 'none'
                },
                outcome,
                timing: {
                    totalDurationMs: timing.totalDurationMs || 0,
                    buttonRenderedMs: timing.buttonRenderedMs ?? null,
                    anchorWaitMs: timing.anchorWaitMs ?? null,
                    heldUpAfterAnchorMs: timing.heldUpAfterAnchorMs ?? null,
                    metadataExtractionMs: timing.metadataExtractionMs || 0,
                    lookupDurationMs: timing.lookupDurationMs || 0
                },
                ...(lookupDiagnostics ? { lookupDiagnostics } : {}),
                musicbrainzLookups: lookups,
                ...(actionResult ? { actionResult } : {}),
                ...(error ? { error } : {})
            });
        },

        /**
         * Outputs a consolidated Wide Event summary for channel data extraction and MusicBrainz matching.
         * @param {Object} summary
         */
        logChannelSummary: function (summary) {
            const {
                channelData,
                urlsToQuery = [],
                mbResults = new Map(),
                cachedUrlMap = new Map(),
                externalLinks = [],
                seedLinksEnabled = false,
                linkSources = {},
                outcome = 'unknown',
                actionResult = null,
                timing = {},
                error = null
            } = summary;

            let cacheHits = 0;
            let cacheMisses = 0;

            const lookups = (urlsToQuery || []).map(url => {
                const mbUrlEntity = mbResults?.get?.(url);
                const lookupError = mbResults?.errors?.get?.(url) || null;
                const source = mbResults?.sources?.get?.(url) || (cachedUrlMap?.get?.(url) ? 'cache' : 'network');
                if (source === 'cache') {
                    cacheHits++;
                } else {
                    cacheMisses++;
                }

                if (lookupError) {
                    return {
                        url,
                        source,
                        status: 'error',
                        matches: null,
                        error: lookupError.message
                    };
                }

                const entities = [];
                if (mbUrlEntity?.relations) {
                    for (const rel of mbUrlEntity.relations) {
                        const targetType = rel['target-type'];
                        const targetObj = targetType ? rel[targetType] : null;
                        if (targetObj && targetObj.id) {
                            entities.push({
                                targetType,
                                id: targetObj.id,
                                name: targetObj.name || targetObj.title || ''
                            });
                        }
                    }
                }
                return {
                    url,
                    source,
                    status: entities.length > 0 ? 'linked' : 'unlinked',
                    matches: entities.length > 0 ? entities : null
                };
            });

            const lookupDiagnostics = mbResults?.diagnostics ? {
                ...mbResults.diagnostics,
                cacheHits,
                cacheMisses
            } : null;

            console.info(`[${GM.info.script.name}] Channel: "${channelData.channelTitle || channelData.handle || 'N/A'}"`, {
                event: 'channel_processed',
                version: GM.info.script.version,
                channelTitle: channelData.channelTitle || '',
                channelId: channelData.channelId || '',
                handle: channelData.handle || '',
                canonicalUrl: channelData.canonicalUrl,
                handleUrl: channelData.handleUrl,
                resolutionSource: channelData.resolutionSource || 'unknown',
                outcome,
                timing: {
                    totalDurationMs: timing.totalDurationMs || 0,
                    buttonRenderedMs: timing.buttonRenderedMs ?? null,
                    anchorWaitMs: timing.anchorWaitMs ?? null,
                    heldUpAfterAnchorMs: timing.heldUpAfterAnchorMs ?? null,
                    linkExtractionMs: timing.linkExtractionMs || 0,
                    lookupDurationMs: timing.lookupDurationMs || 0
                },
                linkExtraction: {
                    totalLinks: externalLinks.length,
                    links: externalLinks,
                    seedLinksEnabled: Boolean(seedLinksEnabled),
                    sources: linkSources
                },
                ...(lookupDiagnostics ? { lookupDiagnostics } : {}),
                musicbrainzLookups: lookups,
                ...(actionResult ? { actionResult } : {}),
                ...(error ? { error } : {})
            });
        },

        /**
         * Checks if the current page is a YouTube video watch page.
         * @returns {string|null} The video ID if it's a video page, otherwise null.
         */
        getVideoId: function () {
            const videoIdMatch = location.href.match(/[?&]v=([A-Za-z0-9_-]{11})/);
            return videoIdMatch ? videoIdMatch[1] : null;
        },

        /**
         * Checks if the current page is a YouTube channel or user page.
         * @returns {boolean} True if the current page is a channel page.
         */
        isChannelPage: function () {
            if (this.getVideoId()) return false;
            const decodedPath = decodeURIComponent(location.pathname);
            return /^\/(?:@[^\/]+|channel\/UC[\w-]+|c\/[^\/]+|user\/[^\/]+)(?:\/|$)/u.test(decodedPath);
        },

/**
         * Checks if the current page is a YouTube channel or user page.
         * @returns {string|null} The channel identifier or null.
         */
        getChannelIdOrHandle: function () {
            const decodedPath = decodeURIComponent(location.pathname);
            const match = decodedPath.match(/^\/(?:channel\/(UC[\w-]+)|@([^\/?#]+)|user\/([^\/?#]+)|c\/([^\/?#]+))/);
            return match ? (match[1] || match[2] || match[3] || match[4]) : null;
        },

        /**
         * Extracts the canonical channel target (@handle, UC..., or c/user path) from a decoded pathname.
         * @param {string} channelKey
         * @returns {string|null}
         */
        extractChannelTarget: function (channelKey) {
            const handleMatch = channelKey.match(/\/(@[^\/?#]+)/);
            if (handleMatch) return handleMatch[1];
            const pathChannelMatch = channelKey.match(/\/channel\/(UC[A-Za-z0-9_-]+)/);
            if (pathChannelMatch) return pathChannelMatch[1];
            const legacyPathMatch = channelKey.match(/^\/((?:c|user)\/[^\/?#]+)/);
            return legacyPathMatch ? legacyPathMatch[1] : null;
        },

        /**
         * Finds the DOM element where the watch page buttons should be appended.
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<HTMLElement|null>} A promise that resolves with the dock element, or null if not found.
         */
        getButtonAnchorElement: async function (signal = null) {
            try {
                try {
                    return await Utils.waitForElement(Config.SELECTORS.BUTTON_DOCK, 10000, signal);
                } catch (err) {
                    if (signal?.aborted || err?.name === 'AbortError') throw err;
                    return await Utils.waitForElement(Config.SELECTORS.BUTTON_DOCK_FALLBACK, 5000, signal);
                }
            } catch (e) {
                if (!signal?.aborted && e?.name !== 'AbortError') {
                    console.error(`[${GM.info.script.name}] Could not find button dock element:`, e);
                }
                return null;
            }
        },

        /**
         * Finds the DOM element where channel page buttons should be appended,
         * waiting until the channel header matches the expected handle/channelId to prevent docking onto stale SPA elements.
         * @param {string|null} [expectedHandleOrId=null]
         * @param {number} [maxWaitMs=5000]
         * @param {number} [intervalMs=100]
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<HTMLElement|null>} A promise that resolves with the channel dock element, or null.
         */
        getChannelAnchorElement: async function (expectedHandleOrId = null, maxWaitMs = 5000, intervalMs = 100, signal = null) {
            const startTime = performance.now();
            const target = expectedHandleOrId ? expectedHandleOrId.toLowerCase().replace(/^@+/, '') : null;

            while (performance.now() - startTime < maxWaitMs) {
                if (signal?.aborted) return null;

                const dock = document.querySelector(Config.SELECTORS.CHANNEL_DOCK);
                if (dock) {
                    if (!target) return dock;
                    const header = dock.closest('yt-page-header-view-model, ytd-page-header-renderer, ytd-c4-tabbed-header-renderer, ytm-c4-tabbed-header-renderer, ytm-channel-header-renderer')
                        || document.querySelector('yt-page-header-view-model, ytd-page-header-renderer, ytd-c4-tabbed-header-renderer, ytm-c4-tabbed-header-renderer, ytm-channel-header-renderer');
                    if (header) {
                        const headerText = (header.textContent || '').toLowerCase();
                        const subVmId = header.querySelector('yt-subscribe-button-view-model, subscribe-button-view-model')?.data?.channelId;
                        if (headerText.includes(`@${target}`) || headerText.includes(target) || (subVmId && subVmId.toLowerCase() === target)) {
                            return dock;
                        }
                    }
                }
                await Utils.sleep(intervalMs, signal);
            }

            if (signal?.aborted) return null;
            // Fallback to any mounted dock element after timeout
            return document.querySelector(Config.SELECTORS.CHANNEL_DOCK);
        },
    };

    /**
     * Base class managing button container lifecycle, docking, and state transitions.
     */
    class BaseButtonManager {
        /**
         * @param {string} [extraClass=''] - Additional CSS classes for the container.
         */
        constructor(extraClass = '') {
            this._containerDiv = document.createElement('div');
            this._containerDiv.className = `holder ${Config.CLASS_NAMES.CONTAINER} ${extraClass}`.trim();
            this._containerDiv.style.display = 'none';
        }

        get container() {
            return this._containerDiv;
        }

        init() {
            // Lifecycle hook for initial setup
        }

        /**
         * Appends the button container to the specified dock element.
         * @param {HTMLElement|null} dockElement - Target container in DOM.
         */
        appendToDock(dockElement) {
            if (!dockElement || dockElement.contains(this._containerDiv)) return;
            if (dockElement.classList?.contains('slim-video-action-bar-actions')) {
                const existingMbContainer = dockElement.querySelector('.' + Config.CLASS_NAMES.CONTAINER);
                if (existingMbContainer && existingMbContainer !== this._containerDiv && existingMbContainer.parentNode === dockElement) {
                    existingMbContainer.after(this._containerDiv);
                    return;
                }
                const subscribeAnchor = dockElement.querySelector('.slim-subscribe-button');
                if (subscribeAnchor && subscribeAnchor.parentNode === dockElement) {
                    subscribeAnchor.after(this._containerDiv);
                    return;
                }
            }
            dockElement.appendChild(this._containerDiv);
        }

        /**
         * Sets pending/dimmed state during background requests.
         * @param {boolean} [isPending=true]
         */
        setPending(isPending = true) {
            if (this._containerDiv.style.display !== 'none') {
                this._containerDiv.style.opacity = isPending ? '0.5' : '1';
                this._containerDiv.style.pointerEvents = isPending ? 'none' : 'auto';
            }
        }

        show() {
            this._containerDiv.style.display = 'inline-flex';
            this._containerDiv.style.opacity = '1';
            this._containerDiv.style.pointerEvents = 'auto';
        }

        hide() {
            this._containerDiv.style.display = 'none';
            this._containerDiv.style.opacity = '1';
            this._containerDiv.style.pointerEvents = 'auto';
        }

        clear() {
            while (this._containerDiv.firstChild) {
                this._containerDiv.removeChild(this._containerDiv.firstChild);
            }
        }

        /**
         * Replaces container children with the provided element(s).
         * @param {HTMLElement|YTButton|Array<HTMLElement|YTButton>} elements
         */
        setContent(elements) {
            this.clear();
            const nodes = Array.isArray(elements) ? elements : [elements];
            nodes.forEach(node => {
                if (node instanceof YTButton) {
                    this._containerDiv.appendChild(node.container);
                } else if (node) {
                    this._containerDiv.appendChild(node);
                }
            });
            this.show();
        }

        /**
         * Displays an error button with a given message, optionally clickable to retry.
         * @param {string} message - The error message to display.
         * @param {Function|null} [onRetry=null] - Optional callback invoked when the user clicks to retry.
         */
        displayError(message, onRetry = null) {
            const isRetryable = typeof onRetry === 'function';
            const title = isRetryable ? `${message}\n${L10n.getString('clickToRetry')}` : message;
            const btn = new YTButton({
                tag: 'button',
                label: message,
                title,
                icon: SVGIcons.alert,
                variant: 'error',
                disabled: !isRetryable,
                onClick: isRetryable ? (e) => {
                    e?.preventDefault?.();
                    btn.setPending(true);
                    onRetry();
                } : null
            });
            this.setContent(btn);
        }

        /**
         * Displays an informational button with a given message.
         * @param {string} message - The info message to display.
         */
        displayInfo(message) {
            this.setContent(new YTButton({
                tag: 'button',
                label: message,
                title: message,
                icon: SVGIcons.alert,
                variant: 'info',
                disabled: true
            }));
        }

        /**
         * Neutralizes previous interactive handlers/links and dims the existing button in-place
         * during SPA navigation without hiding or changing its label/width until the new page resolves.
         */
        prepareForNavigation() {
            this.setPending(true);
        }

        resetState() {
            this.clear();
            this.hide();
        }

        reset() {
            this.resetState();
        }
    }

    /**
     * Manages the creation, display, and state of the MusicBrainz import button.
     */
    class RecordingButtonManagerClass extends BaseButtonManager {
        constructor() {
            super();
            this._form = document.createElement('form');
            this._form.method = 'get';
            this._form.action = '//musicbrainz.org/recording/create';
            this._form.acceptCharset = 'UTF-8';
            this._form.target = '_blank';
            this._form.style.display = 'none';

            this._submitButton = new YTButton({
                tag: 'button',
                type: 'submit',
                label: L10n.getString('loading'),
                title: L10n.getString('addRecordingTitle'),
                icon: SVGIcons.musicbrainz,
                variant: 'brand-mb',
                disabled: true
            });

            this._form.appendChild(this._submitButton.container);
            this._containerDiv.appendChild(this._form);
        }

        _addField(name, value) {
            const field = document.createElement('input');
            field.type = 'hidden';
            field.name = name;
            field.value = value;
            this._form.insertBefore(field, this._submitButton.container);
        }

        _setMousedownHandler(handler, targetElement = this._submitButton.element) {
            if (this._mousedownHandler && this._mousedownTarget) {
                this._mousedownTarget.removeEventListener('pointerdown', this._mousedownHandler);
                this._mousedownTarget.removeEventListener('mousedown', this._mousedownHandler);
                this._mousedownHandler = null;
                this._mousedownTarget = null;
            }
            if (handler && targetElement) {
                let fired = false;
                this._mousedownHandler = (e) => {
                    if (fired) return;
                    fired = true;
                    handler(e);
                };
                this._mousedownTarget = targetElement;
                targetElement.addEventListener('pointerdown', this._mousedownHandler, { once: true });
                targetElement.addEventListener('mousedown', this._mousedownHandler, { once: true });
            }
        }

        prepareForNavigation() {
            this._setMousedownHandler(null);
            Array.from(this._form.querySelectorAll('input[type="hidden"]')).forEach(input => this._form.removeChild(input));
            Array.from(this._containerDiv.querySelectorAll('a[href]')).forEach(a => a.removeAttribute('href'));
            if (this._containerDiv.style.display !== 'none') {
                this._containerDiv.style.opacity = '0.5';
                this._containerDiv.style.pointerEvents = 'none';
            }
        }

        resetState() {
            this._setMousedownHandler(null);
            Array.from(this._form.querySelectorAll('input[type="hidden"]')).forEach(input => this._form.removeChild(input));
            this.clear();
            this._form.style.display = 'none';
            this._containerDiv.appendChild(this._form);
            this._submitButton.update({
                label: L10n.getString('loading'),
                title: L10n.getString('addRecordingTitle'),
                icon: SVGIcons.musicbrainz,
                variant: 'brand-mb',
                disabled: true
            });
            this.hide();
        }

        reset() {
            this.resetState();
        }

        setPending(isPending = true) {
            this._setMousedownHandler(null);
            super.setPending(isPending);
            const isAlreadyVisible = this._containerDiv.style.display !== 'none' && this._containerDiv.childElementCount > 0;
            if (isPending) {
                if (isAlreadyVisible) {
                    // Preserve existing button label, variant, and width during SPA navigation
                    this.prepareForNavigation();
                    const activeBtn = this._containerDiv.querySelector('.yt-spec-button-shape-next__icon, .ytSpecButtonShapeNextIcon');
                    if (activeBtn) {
                        while (activeBtn.firstChild) {
                            activeBtn.removeChild(activeBtn.firstChild);
                        }
                        const svg = createSvgElement(SVGIcons.spinner);
                        if (svg) activeBtn.appendChild(svg);
                    }
                    return;
                }
                if (this._submitButton) {
                    this.clear();
                    this._containerDiv.appendChild(this._form);
                    this._submitButton.update({
                        label: L10n.getString('loading'),
                        title: L10n.getString('loading'),
                        variant: 'tonal',
                        disabled: true
                    });
                    this._form.style.display = 'inline-flex';
                    this._submitButton.setPending(true);
                }
                this.show();
            } else if (this._submitButton) {
                this._submitButton.setPending(false);
            }
        }

        prepareAddButton(youtubeVideoData, canonicalYtUrl, artistMbid, videoId) {
            this.resetState();

            const title = youtubeVideoData.snippet.title;
            const artist = youtubeVideoData.snippet.channelTitle;
            const length = (youtubeVideoData.contentDetails && typeof youtubeVideoData.contentDetails.durationMs === 'number')
                ? youtubeVideoData.contentDetails.durationMs
                : 0;

            this._addField('edit-recording.name', title);
            if (artistMbid) {
                this._addField('artist', artistMbid);
                this._addField('edit-recording.artist_credit.names.0.artist.name', artist);
            } else {
                this._addField('edit-recording.artist_credit.names.0.name', artist);
            }

            if (typeof length === 'number' && !isNaN(length) && length > 0) {
                this._addField('edit-recording.length', length);
            }

            this._addField('edit-recording.video', '1');
            this._addField('edit-recording.url.0.text', canonicalYtUrl);
            this._addField('edit-recording.url.0.link_type_id', Config.MUSICBRAINZ_FREE_STREAMING_LINK_TYPE_ID);
            const scriptInfo = GM.info.script;
            const editNote = `${canonicalYtUrl}\n—\n${scriptInfo.name} (v${scriptInfo.version})`;
            this._addField('edit-recording.edit_note', editNote);

            this._submitButton.update({
                label: L10n.getString('addRecording'),
                title: L10n.getString('addRecordingTitle'),
                icon: SVGIcons.musicbrainz,
                variant: 'brand-mb',
                disabled: false
            });

            this._form.style.display = 'inline-flex';
            this.show();

            const invalidateCacheAndPrefetch = () => {
                const urlsToInvalidate = [canonicalYtUrl];
                if (!artistMbid) {
                    if (youtubeVideoData.snippet.channelId) {
                        urlsToInvalidate.push(new URL(`https://www.youtube.com/channel/${youtubeVideoData.snippet.channelId}`).toString());
                    }
                    if (youtubeVideoData.snippet.channelHandle) {
                        const cleanHandle = youtubeVideoData.snippet.channelHandle.startsWith('@')
                            ? youtubeVideoData.snippet.channelHandle
                            : `@${youtubeVideoData.snippet.channelHandle}`;
                        const handleUrl = new URL(`https://www.youtube.com/${cleanHandle}`).toString();
                        if (!urlsToInvalidate.includes(handleUrl)) {
                            urlsToInvalidate.push(handleUrl);
                        }
                    }
                }
                console.info(`[${GM.info.script.name}] Action button clicked: Clearing cache for video ID "${videoId}"`, {
                    event: 'action_button_clicked',
                    action: 'import_recording',
                    videoId,
                    urlsToInvalidate
                });
                YouTubeMusicBrainzImporter._mbApi.invalidateCacheForUrl(urlsToInvalidate);
            };
            this._setMousedownHandler(invalidateCacheAndPrefetch);

            return {
                outcome: 'unlinked_add_recording',
                buttonVariant: 'brand-mb',
                resolvedArtistMbid: artistMbid || null,
                resolvedRecordingMbid: null
            };
        }

        displayExistingButton(allRelevantRecordingRelations, urlEntityId, youtubeVideoData, canonicalYtUrl) {
            this.resetState();

            let button;
            let outcome = 'linked_recording';
            let actionResult = null;

            if (allRelevantRecordingRelations.length === 1) {
                const existingRecordingRelation = allRelevantRecordingRelations[0];
                const recordingMBID = existingRecordingRelation.recording.id;
                const recordingTitle = existingRecordingRelation.recording.title || 'View Recording';
                const hasLength = existingRecordingRelation.recording.length != null;
                const ytHasLength = youtubeVideoData && youtubeVideoData.contentDetails && (youtubeVideoData.contentDetails.durationMs > 0 || youtubeVideoData.contentDetails.directMs > 0);

                if (!hasLength && ytHasLength) {
                    outcome = 'update_length';
                    const lengthInMs = youtubeVideoData.contentDetails.durationMs || youtubeVideoData.contentDetails.directMs;
                    const scriptInfo = GM.info.script;
                    const editNote = `${canonicalYtUrl}\n—\n${scriptInfo.name} (v${scriptInfo.version})`;
                    const encodedEditNote = encodeURIComponent(editNote);
                    const href = `//musicbrainz.org/recording/${recordingMBID}/edit?edit-recording.length=${lengthInMs}&edit-recording.edit_note=${encodedEditNote}`;

                    button = new YTButton({
                        tag: 'a',
                        href,
                        target: '_blank',
                        label: L10n.getString('updateLength'),
                        title: L10n.getString('updateLengthTitle', { length: Math.round(lengthInMs / 1000) }),
                        icon: SVGIcons.clock,
                        variant: 'update'
                    });
                    const invalidateVideoCache = () => {
                        const urlsToInvalidate = [canonicalYtUrl];
                        console.info(`[${GM.info.script.name}] Action button clicked: Clearing cache for video ID "${youtubeVideoData?.id || ''}"`, {
                            event: 'action_button_clicked',
                            action: 'update_length',
                            videoId: youtubeVideoData?.id || '',
                            urlsToInvalidate
                        });
                        YouTubeMusicBrainzImporter._mbApi.invalidateCacheForUrl(urlsToInvalidate);
                    };
                    this._setMousedownHandler(invalidateVideoCache, button.element);
                    actionResult = {
                        outcome,
                        buttonVariant: 'update',
                        resolvedRecordingMbid: recordingMBID,
                        resolvedRecordingTitle: recordingTitle,
                        mbLengthMs: null,
                        videoLengthMs: lengthInMs
                    };
                } else {
                    outcome = 'linked_recording';
                    button = new YTButton({
                        tag: 'a',
                        href: `//musicbrainz.org/recording/${recordingMBID}`,
                        target: '_blank',
                        label: L10n.getString('onMB'),
                        title: L10n.getString('linkedToRecordingTitle', { title: recordingTitle }),
                        icon: SVGIcons.musicbrainz,
                        variant: 'tonal'
                    });
                    actionResult = {
                        outcome,
                        buttonVariant: 'tonal',
                        resolvedRecordingMbid: recordingMBID,
                        resolvedRecordingTitle: recordingTitle,
                        mbLengthMs: existingRecordingRelation.recording.length,
                        videoLengthMs: youtubeVideoData?.contentDetails?.durationMs || null
                    };
                }
            } else {
                outcome = 'multi_linked';
                button = new YTButton({
                    tag: 'a',
                    href: `//musicbrainz.org/url/${urlEntityId}`,
                    target: '_blank',
                    label: L10n.getString('onMBMulti'),
                    title: L10n.getString('linkedToMultiTitle'),
                    icon: SVGIcons.musicbrainz,
                    variant: 'tonal'
                });
                actionResult = {
                    outcome,
                    buttonVariant: 'tonal',
                    resolvedUrlEntityId: urlEntityId,
                    recordingRelationsCount: allRelevantRecordingRelations.length
                };
            }

            this.setContent(button);
            return actionResult;
        }
    }
    const RecordingButtonManager = new RecordingButtonManagerClass();

    /**
     * Manages the UI for the ListenBrainz playlist button.
     */
    class PlaylistButtonManagerClass extends BaseButtonManager {
        setStateTokenNeeded(onSuccessCallback) {
            this.setContent(new YTButton({
                tag: 'button',
                label: L10n.getString('tokenMissing'),
                title: L10n.getString('tokenMissingTitle'),
                icon: SVGIcons.alert,
                variant: 'error',
                onClick: async () => {
                    const token = await TokenManager.getToken(true);
                    if (token) {
                        onSuccessCallback();
                    }
                }
            }));
        }

        setStateCreate(onClick) {
            this.setContent(new YTButton({
                tag: 'button',
                label: L10n.getString('createPlaylist'),
                title: L10n.getString('createPlaylistTitle'),
                icon: SVGIcons.listenbrainz,
                variant: 'brand-lb',
                onClick
            }));
        }

        setStateSync(title, mbid, onClick) {
            const linkBtn = new YTButton({
                tag: 'a',
                href: `//listenbrainz.org/playlist/${mbid}`,
                target: '_blank',
                label: L10n.getString('onLB'),
                title: L10n.getString('linkedToPlaylistTitle', { title }),
                icon: SVGIcons.listenbrainz,
                variant: 'tonal'
            });

            const syncBtn = new YTButton({
                tag: 'button',
                label: L10n.getString('syncPlaylist'),
                title: L10n.getString('syncPlaylistTitle'),
                icon: SVGIcons.sync,
                variant: 'sync',
                onClick
            });

            this.setContent([linkBtn, syncBtn]);
        }

        setStateExists(title, targetUrl) {
            const uuidRegex = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
            const href = uuidRegex.test(targetUrl)
                ? `//listenbrainz.org/playlist/${targetUrl}`
                : (targetUrl.startsWith('http') ? targetUrl : `//${targetUrl}`);

            const text = title === 'On LB (Multi)' ? 'On LB (Multi) ✓' : L10n.getString('onLB');
            this.setContent(new YTButton({
                tag: 'a',
                href,
                target: '_blank',
                label: text,
                title: L10n.getString('linkedToPlaylistTitle', { title }),
                icon: SVGIcons.listenbrainz,
                variant: 'tonal'
            }));
        }

        setStateReport(title, mbid, openReportCallback) {
            const linkBtn = new YTButton({
                tag: 'a',
                href: `//listenbrainz.org/playlist/${mbid}`,
                target: '_blank',
                label: L10n.getString('onLB'),
                title: L10n.getString('linkedToPlaylistTitle', { title }),
                icon: SVGIcons.listenbrainz,
                variant: 'tonal'
            });

            const reportBtn = new YTButton({
                tag: 'button',
                label: L10n.getString('viewReport'),
                title: L10n.getString('viewReportTitle'),
                icon: SVGIcons.report,
                variant: 'report',
                onClick: openReportCallback
            });

            this.setContent([linkBtn, reportBtn]);
        }

        setStateInProgress(message) {
            this.setContent(new YTButton({
                tag: 'button',
                label: message,
                title: message,
                icon: SVGIcons.spinner,
                variant: 'tonal',
                disabled: true
            }));
        }
    }
    const PlaylistButtonManager = new PlaylistButtonManagerClass();

    /**
     * Manages the creation, display, and state of the MusicBrainz channel page button.
     */
    class ChannelButtonManagerClass extends BaseButtonManager {
        constructor() {
            super('ytFlexibleActionsViewModelAction channel-mb-holder');
            this._mainButton = new YTButton({
                tag: 'a',
                label: L10n.getString('loading'),
                title: L10n.getString('loading'),
                icon: SVGIcons.musicbrainz,
                variant: 'tonal',
                disabled: true
            });
            this._seedLinksButton = new YTButton({
                tag: 'a',
                label: '',
                title: '',
                icon: SVGIcons.musicbrainz,
                variant: 'brand-mb',
                disabled: false
            });
            this._button = this._mainButton; // Backwards-compatible alias
            this._containerDiv.appendChild(this._mainButton.container);
            this._containerDiv.appendChild(this._seedLinksButton.container);
            this._seedLinksButton.hide();
        }

        _setMainMousedownHandler(handler) {
            if (this._mainMousedownHandler) {
                this._mainButton.element.removeEventListener('pointerdown', this._mainMousedownHandler);
                this._mainButton.element.removeEventListener('mousedown', this._mainMousedownHandler);
                this._mainMousedownHandler = null;
            }
            if (handler) {
                let fired = false;
                this._mainMousedownHandler = (e) => {
                    if (fired) return;
                    fired = true;
                    handler(e);
                };
                this._mainButton.element.addEventListener('pointerdown', this._mainMousedownHandler, { once: true });
                this._mainButton.element.addEventListener('mousedown', this._mainMousedownHandler, { once: true });
            }
        }

        _setSeedMousedownHandler(handler) {
            if (this._seedMousedownHandler) {
                this._seedLinksButton.element.removeEventListener('pointerdown', this._seedMousedownHandler);
                this._seedLinksButton.element.removeEventListener('mousedown', this._seedMousedownHandler);
                this._seedMousedownHandler = null;
            }
            if (handler) {
                let fired = false;
                this._seedMousedownHandler = (e) => {
                    if (fired) return;
                    fired = true;
                    handler(e);
                };
                this._seedLinksButton.element.addEventListener('pointerdown', this._seedMousedownHandler, { once: true });
                this._seedLinksButton.element.addEventListener('mousedown', this._seedMousedownHandler, { once: true });
            }
        }

        reset() {
            this._setMainMousedownHandler(null);
            this._setSeedMousedownHandler(null);
            this.hide();
            if (this._mainButton) {
                this._mainButton.update({
                    label: L10n.getString('loading'),
                    title: L10n.getString('loading'),
                    icon: SVGIcons.musicbrainz,
                    variant: 'tonal',
                    disabled: true,
                    href: null,
                    onClick: null
                });
                if (this._mainButton.element?.tagName === 'A') {
                    this._mainButton.element.removeAttribute('href');
                    this._mainButton.element.removeAttribute('target');
                }
            }
            if (this._seedLinksButton) {
                this._seedLinksButton.update({
                    label: '',
                    title: '',
                    href: null,
                    onClick: null
                });
                if (this._seedLinksButton.element?.tagName === 'A') {
                    this._seedLinksButton.element.removeAttribute('href');
                    this._seedLinksButton.element.removeAttribute('target');
                }
                this._seedLinksButton.hide();
            }
        }

        _clearMainButtonActionAttributes() {
            if (!this._mainButton?.element) return;
            this._mainButton.element.removeAttribute('role');
            this._mainButton.element.removeAttribute('tabindex');
            this._mainButton.element.style.cursor = '';
        }

        prepareForNavigation() {
            this._setMainMousedownHandler(null);
            this._setSeedMousedownHandler(null);
            this._clearMainButtonActionAttributes();
            if (this._mainButton) {
                this._mainButton.update({ onClick: null });
            }
            if (this._mainButton?.element?.tagName === 'A') {
                this._mainButton.element.removeAttribute('href');
            }
            if (this._seedLinksButton?.element?.tagName === 'A') {
                this._seedLinksButton.element.removeAttribute('href');
            }
            if (this._containerDiv.style.display !== 'none') {
                this._containerDiv.style.opacity = '0.5';
                this._containerDiv.style.pointerEvents = 'none';
            }
        }

        setPending(isPending = true) {
            this._setMainMousedownHandler(null);
            this._setSeedMousedownHandler(null);
            super.setPending(isPending);
            const isAlreadyVisible = this._containerDiv.style.display !== 'none' && this._mainButton?.element?.textContent && this._mainButton.element.textContent !== L10n.getString('loading');
            if (isPending) {
                if (isAlreadyVisible) {
                    // Preserve existing button label, variant, and width during SPA navigation
                    this.prepareForNavigation();
                    this._mainButton.setPending(true);
                    return;
                }
                if (this._mainButton) {
                    this._mainButton.update({
                        label: L10n.getString('loading'),
                        title: L10n.getString('loading'),
                        variant: 'tonal',
                        disabled: true,
                        href: null,
                        onClick: null
                    });
                    if (this._mainButton.element?.tagName === 'A') {
                        this._mainButton.element.removeAttribute('href');
                    }
                    this._mainButton.setPending(true);
                }
                if (this._seedLinksButton) {
                    if (this._seedLinksButton.element?.tagName === 'A') {
                        this._seedLinksButton.element.removeAttribute('href');
                    }
                    this._seedLinksButton.hide();
                }
                this.show();
            } else if (this._mainButton) {
                this._mainButton.setPending(false);
            }
        }

        displayLinkedEntity(targetType, entityId, entityName, candidateExternalLinks = [], channelUrl = '', urlsToInvalidate = []) {
            const formattedType = targetType.charAt(0).toUpperCase() + targetType.slice(1);
            let label = L10n.getString('onMB');
            if (targetType === 'artist') {
                label = L10n.getString('onMBArtist') || 'Artist on MB ✓';
            } else if (targetType === 'label') {
                label = L10n.getString('onMBLabel') || 'Label on MB ✓';
            } else {
                label = `${formattedType} on MB ✓`;
            }

            const title = `Linked to ${formattedType}: ${entityName || entityId}`;

            this._clearMainButtonActionAttributes();
            this._mainButton.update({
                tag: 'a',
                href: `//musicbrainz.org/${targetType}/${entityId}`,
                target: '_blank',
                label: label,
                title: title,
                icon: SVGIcons.musicbrainz,
                variant: 'tonal',
                disabled: false,
                onClick: null
            });

            if (candidateExternalLinks && candidateExternalLinks.length > 0) {
                const params = new URLSearchParams();
                candidateExternalLinks.forEach((link, idx) => {
                    params.set(`edit-${targetType}.url.${idx}.text`, link);
                });
                let sourceUrl = channelUrl;
                if (!sourceUrl || sourceUrl.includes('/@')) {
                    const handleMatch = (sourceUrl || location.pathname).match(/\/(@[^\/?#]+)/);
                    if (handleMatch) {
                        const cached = DOMScanner.getChannelRecord(handleMatch[1]);
                        if (cached?.channelId) {
                            sourceUrl = new URL(`https://www.youtube.com/channel/${cached.channelId}`).href;
                        }
                    }
                }
                const scriptInfo = (typeof GM !== 'undefined' && GM.info) ? GM.info.script : (typeof GM_info !== 'undefined' ? GM_info.script : { name: 'YouTube: MusicBrainz Importer', version: 'dev' });
                const editNote = `${sourceUrl || location.href.split('?')[0]}\n—\n${scriptInfo.name} (v${scriptInfo.version})`;
                params.set(`edit-${targetType}.edit_note`, editNote);

                const seedUrl = `//musicbrainz.org/${targetType}/${entityId}/edit?${params.toString()}`;
                const count = candidateExternalLinks.length;
                const seedLabel = L10n.getString('addLinksToMB', { count }) || `+ Add Links (${count})`;
                const seedTitle = L10n.getString('addLinksToMBTitle', { count, name: entityName || formattedType }) || `Seed ${count} external link(s) to ${entityName || formattedType} on MusicBrainz`;

                this._seedLinksButton.update({
                    tag: 'a',
                    href: seedUrl,
                    target: '_blank',
                    label: seedLabel,
                    title: seedTitle,
                    icon: SVGIcons.musicbrainz,
                    variant: 'brand-mb',
                    disabled: false
                });

                if (urlsToInvalidate && urlsToInvalidate.length > 0) {
                    const invalidateCache = () => {
                        console.info(`[${GM.info.script.name}] Action button clicked: Invalidate cache for channel "${entityName || ''}"`, {
                            event: 'action_button_clicked',
                            action: 'seed_channel_links',
                            entityId,
                            targetType,
                            urlsToInvalidate,
                            seedUrl,
                            candidateExternalLinks
                        });
                        YouTubeMusicBrainzImporter._mbApi.invalidateCacheForUrl(urlsToInvalidate);
                    };
                    this._setSeedMousedownHandler(invalidateCache);
                }

                this._seedLinksButton.show();
            } else {
                this._seedLinksButton.hide();
            }

            this.show();
        }

        displayMultiLinked(urlEntityId) {
            this._seedLinksButton.hide();
            this._clearMainButtonActionAttributes();
            this._mainButton.update({
                tag: 'a',
                href: `//musicbrainz.org/url/${urlEntityId}`,
                target: '_blank',
                label: L10n.getString('onMBMulti'),
                title: L10n.getString('linkedToMultiTitle'),
                icon: SVGIcons.musicbrainz,
                variant: 'tonal',
                disabled: false,
                onClick: null
            });
            this.show();
        }

        displaySearchOrAdd(channelTitle, targetUrl, urlsToInvalidate = [], externalLinks = []) {
            this._seedLinksButton.hide();
            let cleanUrl = targetUrl;

            // Channel seeding MUST send canonical channel ID URL (https://www.youtube.com/channel/UC...) rather than handle
            if (!cleanUrl || cleanUrl.includes('/@')) {
                const handleMatch = (cleanUrl || location.pathname).match(/\/(@[^\/?#]+)/);
                if (handleMatch) {
                    const cached = DOMScanner.getChannelRecord(handleMatch[1]);
                    if (cached?.channelId) {
                        cleanUrl = new URL(`https://www.youtube.com/channel/${cached.channelId}`).href;
                    }
                }
            }
            if (!cleanUrl && location.pathname.startsWith('/channel/UC')) {
                cleanUrl = location.href.split('?')[0];
            }

            const params = new URLSearchParams();
            if (channelTitle) {
                params.set('edit-artist.name', channelTitle);
                params.set('edit-artist.sort_name', channelTitle);
            }

            let urlIndex = 0;
            if (cleanUrl) {
                params.set(`edit-artist.url.${urlIndex}.text`, cleanUrl);
                urlIndex++;
            }

            const addedLinks = [];
            if (cleanUrl) addedLinks.push(cleanUrl);

            for (const link of externalLinks) {
                const cleaned = Utils.cleanExternalUrl(link);
                if (cleaned && !addedLinks.some(existing => Utils.isSameExternalUrl(existing, cleaned))) {
                    addedLinks.push(cleaned);
                    params.set(`edit-artist.url.${urlIndex}.text`, cleaned);
                    urlIndex++;
                }
            }

            const scriptInfo = (typeof GM !== 'undefined' && GM.info) ? GM.info.script : (typeof GM_info !== 'undefined' ? GM_info.script : { name: 'YouTube: MusicBrainz Importer', version: 'dev' });
            const editNote = `${cleanUrl || location.href.split('?')[0]}\n—\n${scriptInfo.name} (v${scriptInfo.version})`;
            params.set('edit-artist.edit_note', editNote);

            const createUrl = `//musicbrainz.org/artist/create?${params.toString()}`;

            this._clearMainButtonActionAttributes();
            this._mainButton.update({
                tag: 'a',
                href: createUrl,
                target: '_blank',
                label: L10n.getString('searchAddMB') || 'Add to MB',
                title: L10n.getString('searchAddMBTitle', { name: channelTitle }),
                icon: SVGIcons.musicbrainz,
                variant: 'brand-mb',
                disabled: false,
                onClick: null
            });

            if (urlsToInvalidate && urlsToInvalidate.length > 0) {
                const invalidateCache = () => {
                    console.info(`[${GM.info.script.name}] Action button clicked: Invalidate cache for channel "${channelTitle}"`, {
                        event: 'action_button_clicked',
                        action: 'add_channel_artist',
                        channelTitle,
                        urlsToInvalidate,
                        createUrl,
                        externalLinks
                    });
                    YouTubeMusicBrainzImporter._mbApi.invalidateCacheForUrl(urlsToInvalidate);
                };
                this._setMainMousedownHandler(invalidateCache);
            }

            this.show();
        }

        displayError(message, onRetry = null) {
            this._seedLinksButton.hide();
            this._setMainMousedownHandler(null);
            const isRetryable = typeof onRetry === 'function';
            const title = isRetryable ? `${message}\n${L10n.getString('clickToRetry')}` : message;
            if (isRetryable) {
                this._mainButton.element.setAttribute('role', 'button');
                this._mainButton.element.setAttribute('tabindex', '0');
                this._mainButton.element.style.cursor = 'pointer';
            } else {
                this._clearMainButtonActionAttributes();
            }
            this._mainButton.update({
                tag: 'button',
                href: null,
                label: message,
                title,
                icon: SVGIcons.alert,
                variant: 'error',
                disabled: !isRetryable,
                onClick: isRetryable ? (e) => {
                    e?.preventDefault?.();
                    this._mainButton.setPending(true);
                    onRetry();
                } : null
            });
            this.show();
        }
    }
    const ChannelButtonManager = new ChannelButtonManagerClass();

    /**
     * High-level logic for creating and syncing ListenBrainz playlists.
     */
    const PlaylistLogic = {
        _generateReportHTML: function (notFoundTracks, unparsedLines, videoTitle) {
            let html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Playlist Import Report: ${videoTitle}</title>
            <style>body{font-family:sans-serif;padding:1em 2em;background-color:#f9f9f9;} h1,h2{border-bottom:1px solid #ccc;padding-bottom:5px;} ul{list-style:none;padding-left:0;} li{margin-bottom:0.8em;padding:0.5em;background-color:white;border:1px solid #ddd;border-radius:4px;} a{text-decoration:none;color:#007bff;font-weight:bold;margin-left:1em;}</style>
            </head><body><h1>Playlist Import Report</h1><h2>${videoTitle}</h2>`;

            if (notFoundTracks.length > 0) {
                html += '<h2>Unmatched Tracks</h2><p>These lines were parsed as tracks but could not be found on MusicBrainz.</p><ul>';
                notFoundTracks.forEach(track => {
                    const mbQuery = `artist:"${track.artist}" AND recording:"${track.title}"`;
                    const mbSearchUrl = `https://musicbrainz.org/search?query=${encodeURIComponent(mbQuery)}&type=recording&method=advanced`;
                    const googleQuery = `"${track.artist}" "${track.title}"`;
                    const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(googleQuery)}&nfpr=1`;
                    html += `<li>${track.originalLine} <a href="${mbSearchUrl}" target="_blank">[Search MB]</a> <a href="${googleSearchUrl}" target="_blank">[Search Google]</a></li>`;
                });
                html += '</ul>';
            }

            if (unparsedLines.length > 0) {
                html += '<h2>Unparsed Lines</h2><p>These lines from the description did not match any track format.</p><ul>';
                unparsedLines.forEach(line => {
                    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(line)}`;
                    html += `<li>${line} <a href="${searchUrl}" target="_blank">[Search Google]</a></li>`;
                });
                html += '</ul>';
            }

            html += '</body></html>';
            return html;
        },

        async _processTracklist(description, fallbackArtist = '', progressCallback = null) {
            const { parsedTracks, unparsedLines } = Utils.parseTracklist(description, fallbackArtist);
            if (parsedTracks.length === 0) {
                return { foundTracks: [], notFoundTracks: [], unparsedLines };
            }

            parsedTracks.sort((a, b) => a.timestampSeconds - b.timestampSeconds);

            // --- Heuristic ---
            const uniqueArtists = new Set(parsedTracks.map(t => t.artist)).size;
            const uniqueTitles = new Set(parsedTracks.map(t => t.title)).size;
            const parserIsLikelySwapped = (uniqueArtists > 0 && uniqueTitles > 0 && parsedTracks.length > 3)
                ? (uniqueArtists > uniqueTitles)
                : false;
            // --- End of heuristic ---

            let foundTracks = [];
            let potentiallyNotFound = []; // Tracks not found in the first pass

            // --- First Pass: Use the heuristic's best guess ---
            let i = 0;
            for (const track of parsedTracks) {
                if (progressCallback) progressCallback(i, parsedTracks.length, 'Pass 1'); // Indicate pass 1

                const artistGuess1 = parserIsLikelySwapped ? track.title.trim() : track.artist.trim();
                const titleGuess1 = parserIsLikelySwapped ? track.artist.trim() : track.title.trim();

                try {
                    const result = await ListenBrainzAPI.lookupTrack(artistGuess1, titleGuess1);
                    if (result) {
                        foundTracks.push(result);
                    } else {
                        // Add original track object with the heuristic's guess applied for potential second pass/reporting
                        potentiallyNotFound.push({
                            artist: artistGuess1,
                            title: titleGuess1,
                            timestamp: track.timestamp,
                            timestampSeconds: track.timestampSeconds,
                            originalLine: track.originalLine,
                            // Store the alternative guess for the second pass
                            altArtist: parserIsLikelySwapped ? track.artist.trim() : track.title.trim(),
                            altTitle: parserIsLikelySwapped ? track.title.trim() : track.artist.trim()
                        });
                    }
                } catch (error) {
                    console.error(`[${GM.info.script.name}] Error during Pass 1 lookup for track: "${artistGuess1} - ${titleGuess1}" (Original line: ${track.originalLine})`, error);
                    // Add to potentiallyNotFound on error too, using heuristic guess for report
                    potentiallyNotFound.push({
                        artist: artistGuess1,
                        title: titleGuess1,
                        timestamp: track.timestamp,
                        timestampSeconds: track.timestampSeconds,
                        originalLine: track.originalLine,
                        altArtist: parserIsLikelySwapped ? track.artist.trim() : track.title.trim(),
                        altTitle: parserIsLikelySwapped ? track.title.trim() : track.artist.trim()
                    });
                }
                i++;
            }

            // --- Second Pass (Conditional): Try swapped order only if the first pass found nothing ---
            let finalNotFoundTracks = potentiallyNotFound; // Assume all potential misses are final unless found in pass 2

            if (foundTracks.length === 0 && potentiallyNotFound.length > 0) {
                foundTracks = []; // Reset foundTracks for the second pass results
                finalNotFoundTracks = []; // Reset finalNotFoundTracks for the second pass results
                let j = 0;

                for (const trackInfo of potentiallyNotFound) {
                    if (progressCallback) progressCallback(j, potentiallyNotFound.length, 'Pass 2'); // Indicate pass 2

                    try {
                        // Use the alternative guess stored earlier
                        const result = await ListenBrainzAPI.lookupTrack(trackInfo.altArtist, trackInfo.altTitle);
                        if (result) {
                            foundTracks.push(result);
                        } else {
                            // Track still not found, add its *heuristic guess* to final report list
                            finalNotFoundTracks.push({
                                artist: trackInfo.artist, // Report using heuristic guess
                                title: trackInfo.title,   // Report using heuristic guess
                                timestamp: trackInfo.timestamp,
                                timestampSeconds: trackInfo.timestampSeconds,
                                originalLine: trackInfo.originalLine
                            });
                        }
                    } catch (error) {
                        console.error(`[${GM.info.script.name}] Error during Pass 2 lookup for track: "${trackInfo.altArtist} - ${trackInfo.altTitle}" (Original line: ${trackInfo.originalLine})`, error);
                        // Add heuristic guess to report on error
                        finalNotFoundTracks.push({
                            artist: trackInfo.artist,
                            title: trackInfo.title,
                            timestamp: trackInfo.timestamp,
                            timestampSeconds: trackInfo.timestampSeconds,
                            originalLine: trackInfo.originalLine
                        });
                    }
                    j++;
                }
            } else if (potentiallyNotFound.length > 0) {
                // First pass found *some* tracks, so don't run second pass.
                // Convert potentiallyNotFound (which includes altArtist/altTitle)
                // back to the simple structure needed for the report.
                finalNotFoundTracks = potentiallyNotFound.map(trackInfo => ({
                    artist: trackInfo.artist, // Report using heuristic guess
                    title: trackInfo.title,   // Report using heuristic guess
                    timestamp: trackInfo.timestamp,
                    timestampSeconds: trackInfo.timestampSeconds,
                    originalLine: trackInfo.originalLine
                }));
            }

            return { foundTracks, notFoundTracks: finalNotFoundTracks, unparsedLines };
        },

        async createPlaylist(ytData, canonicalYtUrl) {
            const token = await TokenManager.getToken();
            if (!token) {
                PlaylistButtonManager.setStateTokenNeeded(() => this.createPlaylist(ytData, canonicalYtUrl));
                return;
            }

            PlaylistButtonManager.setStateInProgress('Processing...');
            try {
                const { foundTracks, notFoundTracks, unparsedLines } = await this._processTracklist(
                    ytData.snippet.description,
                    ytData.snippet.channelTitle,
                    (current, total) => {
                        PlaylistButtonManager.setStateInProgress(`Looking up: ${current}/${total}`);
                    }
                );

                if (foundTracks.length === 0) {
                    PlaylistButtonManager.displayError('No tracks found');
                    return;
                }

                let playlistTitle = ytData.snippet.title;
                if (notFoundTracks.length > 0) {
                    playlistTitle = `[INCOMPLETE] ${playlistTitle}`;
                }

                PlaylistButtonManager.setStateInProgress('Creating...');
                const createResponse = await ListenBrainzAPI.createPlaylist(token, playlistTitle, canonicalYtUrl, foundTracks, true);
                const newMbid = createResponse.playlist_mbid;

                PlaylistButtonManager.setStateInProgress('Storing metadata...');
                await ListenBrainzAPI.editPlaylistMetadata(token, newMbid, {
                    title: playlistTitle,
                    annotation: canonicalYtUrl,
                    isPublic: true,
                    description: ytData.snippet.description
                });

                if (notFoundTracks.length > 0 || unparsedLines.length > 0) {
                    const reportHtml = this._generateReportHTML(notFoundTracks, unparsedLines, ytData.snippet.title);
                    const openReport = () => {
                        const blob = new Blob([reportHtml], { type: 'text/html' });
                        const url = URL.createObjectURL(blob);
                        const reportWindow = window.open(url);
                        if (reportWindow) {
                            reportWindow.addEventListener('pagehide', () => {
                                URL.revokeObjectURL(url);
                            });
                        } else {
                            alert('Popup blocked! Please allow popups for this site to view the report.');
                        }
                    };
                    PlaylistButtonManager.setStateReport(playlistTitle, newMbid, openReport);
                } else {
                    PlaylistButtonManager.setStateExists(playlistTitle, newMbid);
                }

            } catch (error) {
                PlaylistButtonManager.displayError('Creation Failed');
                console.error(`[${GM.info.script.name}] Error creating playlist:`, error);
            }
        },

        async syncPlaylist(ytData, canonicalYtUrl, playlistMbid) {
            const token = await TokenManager.getToken();
            if (!token) {
                PlaylistButtonManager.setStateTokenNeeded(() => this.syncPlaylist(ytData, canonicalYtUrl, playlistMbid));
                return;
            }

            PlaylistButtonManager.setStateInProgress('Syncing...');
            try {
                // Step 1: Fetch existing playlist and process new tracklist
                PlaylistButtonManager.setStateInProgress('Fetching data...');
                const existingPlaylist = await ListenBrainzAPI.fetchPlaylist(token, playlistMbid);
                const oldTracks = existingPlaylist.track || [];
                const oldMbids = oldTracks.map(t => t.identifier[0].split('/').pop());

                const { foundTracks: newTracks, notFoundTracks, unparsedLines } = await this._processTracklist(
                    ytData.snippet.description,
                    ytData.snippet.channelTitle,
                    (current, total) => {
                        PlaylistButtonManager.setStateInProgress(`Looking up: ${current}/${total}`);
                    }
                );
                const newMbids = newTracks.map(t => t.identifier.split('/').pop());

                // Steps 2 & 3: Calculate and perform deletions and additions
                PlaylistButtonManager.setStateInProgress('Updating tracks...');
                const lcsMbids = Utils.findLCS(oldMbids, newMbids);
                const lcsMbidsSet = new Set(lcsMbids);

                const indicesToDelete = oldMbids.map((mbid, index) => lcsMbidsSet.has(mbid) ? -1 : index).filter(index => index !== -1);
                indicesToDelete.sort((a, b) => b - a);

                const deleteGroups = Utils.groupDeletions(indicesToDelete);
                for (const group of deleteGroups) {
                    await ListenBrainzAPI.deletePlaylistItems(token, playlistMbid, group.index, group.count);
                }

                const currentServerMbids = oldMbids.filter(mbid => lcsMbidsSet.has(mbid));
                let serverIndex = 0;
                for (let i = 0; i < newMbids.length; i++) {
                    const newMbid = newMbids[i];
                    if (serverIndex < currentServerMbids.length && currentServerMbids[serverIndex] === newMbid) {
                        serverIndex++;
                    } else {
                        const chunkToAdd = [];
                        let lookaheadIndex = i;
                        while (lookaheadIndex < newMbids.length && (serverIndex >= currentServerMbids.length || currentServerMbids[serverIndex] !== newMbids[lookaheadIndex])) {
                            const trackToAdd = newTracks.find(t => t.identifier.endsWith(newMbids[lookaheadIndex]));
                            chunkToAdd.push(trackToAdd);
                            lookaheadIndex++;
                        }
                        if (chunkToAdd.length > 0) {
                            await ListenBrainzAPI.addPlaylistItemAtOffset(token, playlistMbid, i, chunkToAdd);
                            i = lookaheadIndex - 1;
                        }
                    }
                }

                // Step 4: Update Playlist Metadata on the server
                PlaylistButtonManager.setStateInProgress('Updating title...');
                let finalTitle = existingPlaylist.title;
                if (notFoundTracks.length === 0) {
                    finalTitle = existingPlaylist.title.replace(/\[INCOMPLETE\]\s*/, '');
                } else if (!existingPlaylist.title.startsWith('[INCOMPLETE]')) {
                    finalTitle = `[INCOMPLETE] ${existingPlaylist.title}`;
                }

                const isPublic = existingPlaylist.extension["https://musicbrainz.org/doc/jspf#playlist"].public;
                await ListenBrainzAPI.editPlaylistMetadata(token, playlistMbid, {
                    title: finalTitle,
                    annotation: existingPlaylist.annotation,
                    isPublic: isPublic,
                    description: ytData.snippet.description
                });

                if (notFoundTracks.length > 0 || unparsedLines.length > 0) {
                    const reportHtml = this._generateReportHTML(notFoundTracks, unparsedLines, ytData.snippet.title);
                    const openReport = () => {
                        const blob = new Blob([reportHtml], { type: 'text/html' });
                        const url = URL.createObjectURL(blob);
                        const reportWindow = window.open(url);
                        if (reportWindow) {
                            reportWindow.addEventListener('pagehide', () => {
                                URL.revokeObjectURL(url);
                            });
                        } else {
                            alert('Popup blocked! Please allow popups for this site to view the report.');
                        }
                    };
                    PlaylistButtonManager.setStateReport(finalTitle, playlistMbid, openReport);
                } else {
                    PlaylistButtonManager.setStateExists(finalTitle, playlistMbid);
                }

            } catch (error) {
                PlaylistButtonManager.displayError('Sync Failed');
                console.error(`[${GM.info.script.name}] Error syncing playlist:`, error);
            }
        },
    };

    /**
     * Main application logic for the userscript.
     */
    const YouTubeMusicBrainzImporter = {
        _activeVideoId: null,
        _activeChannelKey: null,
        _activeAbortController: null,
        _mbApi: null,

        _cancelActiveRoute: function () {
            if (this._activeAbortController) {
                this._activeAbortController.abort();
                this._activeAbortController = null;
            }
            this._activeVideoId = null;
            this._activeChannelKey = null;
        },

        _formatApiErrorMessage: function (error) {
            const apiName = error?.apiName || 'API';
            if (error?.status === 503 || error?.status === 429) {
                return L10n.getString('errorApiRateLimit', { apiName });
            }
            if (error?.status === 0 || error?.status === 408 || /network error|timed out/i.test(error?.message || '')) {
                return L10n.getString('errorApiNetwork', { apiName });
            }
            return L10n.getString('errorProcessing');
        },

        lookupMbUrls: async function (canonicalUrls, signal = null) {
            try {
                return await this._mbApi.lookupUrl(canonicalUrls, [
                    'recording-rels',
                    'artist-rels',
                    'label-rels',
                    'place-rels',
                    'event-rels',
                    'series-rels'
                ], signal);
            } catch (error) {
                if (error?.name === 'AbortError' || signal?.aborted) {
                    throw error;
                }
                if (error.name !== 'PermanentError') {
                    console.error(`[${GM.info.script.name}] An unexpected error occurred looking up MusicBrainz URLs:`, error);
                }
                // On error, return a map with null values and record the error per URL
                const resultsMap = new Map();
                const errorsMap = new Map();
                const urls = Array.isArray(canonicalUrls) ? canonicalUrls : [canonicalUrls];
                urls.forEach(url => {
                    resultsMap.set(url, null);
                    if (error?.name !== 'PermanentError') {
                        errorsMap.set(url, error);
                    }
                });
                resultsMap.errors = errorsMap;
                return resultsMap;
            }
        },

        _extractArtistMbid: function (channelUrlEntity) {
            if (!channelUrlEntity?.relations) return null;
            const artistRelation = channelUrlEntity.relations.find(rel => rel['target-type'] === 'artist' && rel.artist);
            return artistRelation?.artist.id || null;
        },

        /**
         * Initializes the application: injects CSS, initializes managers, and sets up observers.
         */
        init: async function () {
            this._mbApi = new MusicBrainzAPI({ user_agent: USER_AGENT });
            this._injectCSS();
            await TokenManager.init();
            await MenuManager.init();
            RecordingButtonManager.init();
            PlaylistButtonManager.init(); // Initialize playlist button manager
            ChannelButtonManager.init(); // Initialize channel button manager
            this._setupObservers();

            this._routePage();
        },

        /**
         * Injects custom CSS rules into the document head for button styling.
         */
        _injectCSS: function () {
            const head = document.head || document.getElementsByTagName('head')[0];
            if (head) {
                const style = document.createElement('style');
                style.setAttribute('type', 'text/css');
                style.textContent = `
                    .${Config.CLASS_NAMES.CONTAINER} {
                        display: inline-flex;
                        align-items: center;
                        align-self: center;
                        gap: 8px;
                        margin-left: 8px;
                    }
                    yt-flexible-actions-view-model .${Config.CLASS_NAMES.CONTAINER},
                    .ytFlexibleActionsViewModelAction.${Config.CLASS_NAMES.CONTAINER} {
                        margin-left: 0;
                    }
                    /* YouTube Mobile Action Bar Integration (strictly calibrated to 32px SizeS Subscribe chip) */
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.CONTAINER} {
                        margin-left: 0 !important;
                        margin-right: 0 !important;
                        flex-shrink: 0 !important;
                        height: 32px !important;
                        display: inline-flex !important;
                        align-items: center !important;
                    }
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.CONTAINER} + .${Config.CLASS_NAMES.CONTAINER} {
                        margin-left: 8px !important;
                    }
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} a,
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} button {
                        height: 32px !important;
                        min-height: 32px !important;
                        max-height: 32px !important;
                        line-height: 32px !important;
                        padding: 0 12px !important;
                        border-radius: 16px !important;
                        font-size: 12px !important;
                        font-weight: 500 !important;
                        box-sizing: border-box !important;
                        display: inline-flex !important;
                        align-items: center !important;
                    }
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} .yt-spec-button-shape-next__icon,
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} .ytSpecButtonShapeNextIcon {
                        width: 16px !important;
                        height: 16px !important;
                        display: inline-flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                        margin-right: 6px !important;
                        margin-left: 0 !important;
                        flex-shrink: 0 !important;
                    }
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} .yt-spec-button-shape-next__icon svg,
                    .slim-video-action-bar-actions .${Config.CLASS_NAMES.BUTTON_RENDERER} .ytSpecButtonShapeNextIcon svg {
                        max-width: 16px !important;
                        max-height: 16px !important;
                        width: 16px !important;
                        height: 16px !important;
                        display: block !important;
                    }
                    /* YouTube Mobile Channel Header Integration */
                    ytm-app .channel-mb-holder {
                        width: 100%;
                        display: flex;
                        box-sizing: border-box;
                        margin-top: 8px;
                        gap: 8px;
                    }
                    ytm-app .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} {
                        flex: 1 1 0px;
                        min-width: 0;
                    }
                    ytm-app .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER}[style*="display: none"] {
                        display: none !important;
                    }
                    ytm-app .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} a,
                    ytm-app .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} button {
                        width: 100%;
                        height: 40px;
                        border-radius: 20px;
                        justify-content: center;
                        box-sizing: border-box;
                    }
                    /* Landscape / Inline Channel Actions: align horizontally beside Subscribe without vertical drift or stretching */
                    ytm-app .ytFlexibleActionsViewModelInline .channel-mb-holder {
                        width: auto;
                        margin: 0;
                        display: inline-flex;
                        align-items: center;
                    }
                    ytm-app .ytFlexibleActionsViewModelInline .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} {
                        flex: 0 0 auto;
                        width: auto;
                    }
                    ytm-app .ytFlexibleActionsViewModelInline .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} a,
                    ytm-app .ytFlexibleActionsViewModelInline .channel-mb-holder .${Config.CLASS_NAMES.BUTTON_RENDERER} button {
                        width: auto;
                        height: 40px;
                        border-radius: 20px;
                        padding: 0 16px;
                    }
                    .${Config.CLASS_NAMES.BUTTON_RENDERER} {
                        display: inline-flex;
                        align-items: center;
                        align-self: center;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextHost {
                        align-self: center;
                    }
                    .holder {
                        height: 100%;
                        display: inline-flex;
                        align-items: center;
                    }
                    .musicbrainz-userscript-container form {
                        display: inline-flex;
                        align-items: center;
                        align-self: center;
                        margin: 0;
                        padding: 0;
                    }

                    /* Ensure SVG icons scale cleanly inside YouTube icon slot */
                    .musicbrainz-button-renderer .yt-spec-button-shape-next__icon svg,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextIcon svg {
                        width: 100%;
                        height: 100%;
                        max-width: 20px;
                        max-height: 20px;
                        display: block;
                    }

                    /* Brand Modifiers */
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--brand-mb,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--brand-mb {
                        background-color: #BA478F !important;
                        color: #ffffff !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--brand-mb:hover,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--brand-mb:hover {
                        background-color: #a53f7c !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--brand-lb,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--brand-lb {
                        background-color: #EB743B !important;
                        color: #ffffff !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--brand-lb:hover,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--brand-lb:hover {
                        background-color: #d16631 !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--update,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--update {
                        background-color: #065fd4 !important;
                        color: #ffffff !important;
                    }
                    html[dark] .musicbrainz-button-renderer .yt-spec-button-shape-next--update,
                    [dark] .musicbrainz-button-renderer .yt-spec-button-shape-next--update {
                        background-color: #3ea6ff !important;
                        color: #0f0f0f !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--update:hover {
                        background-color: #004fc4 !important;
                    }
                    html[dark] .musicbrainz-button-renderer .yt-spec-button-shape-next--update:hover,
                    [dark] .musicbrainz-button-renderer .yt-spec-button-shape-next--update:hover {
                        background-color: #65b8ff !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--sync,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--sync {
                        background-color: #007bff !important;
                        color: #ffffff !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--sync:hover {
                        background-color: #0069d9 !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--report,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--report {
                        background-color: #f59e0b !important;
                        color: #111827 !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--report:hover {
                        background-color: #d97706 !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--error,
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextFilled.yt-spec-button-shape-next--error {
                        background-color: #cc0000 !important;
                        color: #ffffff !important;
                    }
                    .musicbrainz-button-renderer .yt-spec-button-shape-next--error:hover {
                        background-color: #b30000 !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next--info {
                        background-color: #3ea6ff !important;
                        color: #0f0f0f !important;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next__icon svg:not(.yt-spec-button-shape-next__spinner),
                    .musicbrainz-button-renderer .ytSpecButtonShapeNextIcon svg:not(.yt-spec-button-shape-next__spinner) {
                        fill: currentColor;
                    }

                    .musicbrainz-button-renderer .yt-spec-button-shape-next__spinner,
                    .musicbrainz-button-renderer svg.yt-spec-button-shape-next__spinner,
                    .musicbrainz-button-renderer .yt-spec-button-shape-next__spinner circle,
                    .musicbrainz-button-renderer .yt-spec-button-shape-next__spinner path {
                        fill: none !important;
                    }

                    .musicbrainz-button-renderer [disabled],
                    .musicbrainz-button-renderer .disabled {
                        opacity: 0.6 !important;
                        cursor: not-allowed !important;
                        pointer-events: none !important;
                    }
                    @keyframes yt-btn-spin {
                        0% { transform: rotate(0deg); }
                        100% { transform: rotate(360deg); }
                    }
                    .yt-spec-button-shape-next__spinner {
                        animation: yt-btn-spin 0.8s linear infinite;
                        transform-origin: center center;
                    }
                `;
                head.appendChild(style);
            }
        },

        _lastUrl: location.href,
        _orientationDebounceTimer: null,

        /**
         * Sets up observers for YouTube's SPA navigation and dynamic DOM mutations.
         */
        _setupObservers: function () {
            // 1. Standard Navigation API (unified SPA route change detection for desktop and mobile)
            const nav = pageWin.navigation || window.navigation;
            nav.addEventListener('currententrychange', () => this._checkUrlChange());

            // 2. Handle mobile orientation change and window resize
            const handleResizeOrOrientation = () => {
                clearTimeout(this._orientationDebounceTimer);
                this._orientationDebounceTimer = setTimeout(() => {
                    this._ensureDockAttached();
                }, 150);
            };

            window.addEventListener('orientationchange', handleResizeOrOrientation);
            window.addEventListener('resize', handleResizeOrOrientation);

            // 3. MutationObserver to re-attach docks after DOM reconstruction
            let mutationDebounceTimer = null;
            const observer = new MutationObserver(() => {
                if (!mutationDebounceTimer) {
                    mutationDebounceTimer = setTimeout(() => {
                        mutationDebounceTimer = null;
                        this._ensureDockAttached();
                    }, 200);
                }
            });

            observer.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
        },

        _checkUrlChange: function () {
            if (location.href === this._lastUrl) return;
            this._lastUrl = location.href;
            this._routePage();
        },

        _ensureDockAttached: async function () {
            const signal = this._activeAbortController?.signal || null;
            const currentVideoId = DOMScanner.getVideoId();
            if (currentVideoId) {
                if (RecordingButtonManager.container && !document.contains(RecordingButtonManager.container)) {
                    const dock = await DOMScanner.getButtonAnchorElement(signal);
                    if (dock && !signal?.aborted) {
                        ChannelButtonManager.reset();
                        RecordingButtonManager.appendToDock(dock);
                        PlaylistButtonManager.appendToDock(dock);
                    }
                }
            } else if (DOMScanner.isChannelPage()) {
                if (ChannelButtonManager.container && !document.contains(ChannelButtonManager.container)) {
                    const channelKey = decodeURIComponent(location.pathname);
                    const expectedTarget = DOMScanner.extractChannelTarget(channelKey);
                    const dock = await DOMScanner.getChannelAnchorElement(expectedTarget, 5000, 100, signal);
                    if (dock && !signal?.aborted) {
                        RecordingButtonManager.reset();
                        PlaylistButtonManager.reset();
                        ChannelButtonManager.appendToDock(dock);
                    }
                }
            }
        },

        /**
         * Evaluates current URL and coordinates page-specific logic.
         */
        _routePage: function () {
            const currentVideoId = DOMScanner.getVideoId();
            if (currentVideoId) {
                if (this._activeVideoId === currentVideoId && !this._activeChannelKey) {
                    return;
                }
                RecordingButtonManager.prepareForNavigation();
                PlaylistButtonManager.prepareForNavigation();
                ChannelButtonManager.prepareForNavigation();
                this.triggerUpdate(currentVideoId);
            } else if (DOMScanner.isChannelPage()) {
                const channelKey = decodeURIComponent(location.pathname);
                if (this._activeChannelKey === channelKey && !this._activeVideoId) {
                    return;
                }
                RecordingButtonManager.prepareForNavigation();
                PlaylistButtonManager.prepareForNavigation();
                ChannelButtonManager.prepareForNavigation();
                this.triggerChannelUpdate();
            } else {
                this._cancelActiveRoute();
                RecordingButtonManager.reset();
                PlaylistButtonManager.reset();
                ChannelButtonManager.reset();
            }
        },

        _runRouteTask: async function (routeState, taskFn, errorContext) {
            this._cancelActiveRoute();
            const controller = new AbortController();
            this._activeVideoId = routeState.videoId || null;
            this._activeChannelKey = routeState.channelKey || null;
            this._activeAbortController = controller;

            try {
                await taskFn(controller.signal);
            } catch (err) {
                if (err?.name !== 'AbortError' && !controller.signal.aborted) {
                    console.error(`[${GM.info.script.name}] Uncaught error processing ${errorContext}:`, err);
                }
            } finally {
                if (this._activeAbortController === controller) {
                    this._activeAbortController = null;
                }
            }
        },

        /**
         * Triggers the channel lookup and UI update.
         */
        triggerChannelUpdate: function () {
            const channelKey = decodeURIComponent(location.pathname);

            if (this._activeChannelKey === channelKey && this._activeAbortController) {
                return;
            }

            this._runRouteTask(
                { channelKey },
                (signal) => this._performChannelUpdate(channelKey, signal),
                `channel ${channelKey}`
            );
        },

        /**
         * Performs the channel lookup and renders the appropriate MusicBrainz channel action.
         * @param {string} channelKey
         * @param {AbortSignal} signal
         */
        _performChannelUpdate: async function (channelKey, signal) {
            const startTime = performance.now();
            const expectedTarget = DOMScanner.extractChannelTarget(channelKey);

            if (!expectedTarget || signal.aborted) return;

            const innertubePromise = InnertubeExtractor.extractChannelData(expectedTarget, signal);
            innertubePromise.catch(() => null);

            const anchorStartTime = performance.now();
            const dockElement = await DOMScanner.getChannelAnchorElement(expectedTarget, 5000, 100, signal);
            const anchorWaitMs = Math.round(performance.now() - anchorStartTime);
            if (signal.aborted) return;
            RecordingButtonManager.reset();
            PlaylistButtonManager.reset();
            if (!dockElement) return;

            ChannelButtonManager.appendToDock(dockElement);

            let mbResults = null;
            let outcome = 'unknown';
            let actionResult = null;
            let lookupDurationMs = 0;
            let linkExtractionMs = 0;
            let channelData = null;
            let urlsToQuery = [];
            let cachedUrlMap = new Map();

            try {
                const itRes = await innertubePromise;
                channelData = itRes?.data;
                linkExtractionMs = itRes?.durationMs ?? 0;

                if (signal.aborted) return;

                if (!channelData) {
                    console.warn(`[${GM.info.script.name}] Failed to extract channel data for: ${expectedTarget}`);
                    ChannelButtonManager.hide();
                    return;
                }

                if (channelData.canonicalUrl) urlsToQuery.push(channelData.canonicalUrl);
                if (channelData.handleUrl && !urlsToQuery.includes(channelData.handleUrl)) {
                    urlsToQuery.push(channelData.handleUrl);
                }

                if (urlsToQuery.length === 0) {
                    ChannelButtonManager.hide();
                    return;
                }

                cachedUrlMap = new Map(urlsToQuery.map(u => [u, this._mbApi.getFromCache(u) !== undefined]));
                const isAllCached = urlsToQuery.every(u => cachedUrlMap.get(u));
                if (!isAllCached) {
                    ChannelButtonManager.setPending();
                }

                const seedLinksEnabled = MenuManager.isSeedLinksEnabled();
                const lookupStartTime = performance.now();
                mbResults = await this.lookupMbUrls(urlsToQuery, signal);
                lookupDurationMs = Math.round(performance.now() - lookupStartTime);

                if (signal.aborted) return;

                const candidateExternalLinks = seedLinksEnabled ? (channelData.externalLinks || []) : [];

                // Collect all matched entities across queried URLs
                const foundEntities = [];
                let urlEntityId = null;

                for (const url of urlsToQuery) {
                    const mbUrlEntity = mbResults.get(url);
                    if (mbUrlEntity) {
                        if (!urlEntityId) urlEntityId = mbUrlEntity.id;
                        for (const rel of (mbUrlEntity.relations || [])) {
                            const targetType = rel['target-type'];
                            const targetObj = targetType ? rel[targetType] : null;
                            if (targetObj && targetObj.id) {
                                const id = targetObj.id;
                                const name = targetObj.name || targetObj.title || '';
                                if (!foundEntities.some(e => e.id === id)) {
                                    foundEntities.push({ targetType, id, name });
                                }
                            }
                        }
                    }
                }

                if (foundEntities.length === 1) {
                    const { targetType, id, name } = foundEntities[0];
                    let missingExternalLinks = [];

                    if (seedLinksEnabled && candidateExternalLinks.length > 0) {
                        try {
                            const entityStartTime = performance.now();
                            const entityDetails = await this._mbApi.get(targetType, id, ['url-rels'], signal);
                            lookupDurationMs += Math.round(performance.now() - entityStartTime);

                            const existingMbUrls = (entityDetails?.relations || [])
                                .filter(r => r['target-type'] === 'url' && r.url?.resource)
                                .map(r => r.url.resource);

                            missingExternalLinks = candidateExternalLinks.filter(
                                link => !existingMbUrls.some(mbUrl => Utils.isSameExternalUrl(link, mbUrl))
                            );
                        } catch (err) {
                            if (err?.name === 'AbortError' || signal.aborted) return;
                            console.warn(`[${GM.info.script.name}] Failed to fetch URL relationships for ${targetType} ${id}:`, err);
                        }
                    }

                    if (signal.aborted) return;

                    ChannelButtonManager.displayLinkedEntity(
                        targetType,
                        id,
                        name,
                        missingExternalLinks,
                        channelData.canonicalUrl || channelData.handleUrl,
                        urlsToQuery
                    );
                    outcome = `linked_${targetType}`;
                    actionResult = {
                        buttonVariant: 'tonal',
                        resolvedEntity: { targetType, id, name },
                        prefilledExternalLinksCount: missingExternalLinks.length,
                        candidateExternalLinks: missingExternalLinks
                    };
                } else if (foundEntities.length > 1) {
                    ChannelButtonManager.displayMultiLinked(urlEntityId);
                    outcome = 'multi_linked';
                    actionResult = {
                        buttonVariant: 'tonal',
                        resolvedEntityId: urlEntityId,
                        foundEntitiesCount: foundEntities.length,
                        prefilledExternalLinksCount: 0
                    };
                } else {
                    const lookupError = urlsToQuery.map(u => mbResults?.errors?.get?.(u)).find(Boolean);
                    if (lookupError) {
                        const errorMessage = this._formatApiErrorMessage(lookupError);
                        ChannelButtonManager.displayError(errorMessage, () => this.triggerChannelUpdate());
                        outcome = 'error';
                        actionResult = {
                            outcome: 'error',
                            buttonVariant: 'error',
                            error: {
                                message: lookupError.message,
                                status: lookupError.status,
                                apiName: lookupError.apiName || 'MusicBrainz API'
                            }
                        };
                    } else {
                        ChannelButtonManager.displaySearchOrAdd(
                            channelData.channelTitle,
                            channelData.canonicalUrl || (channelData.channelId ? new URL(`https://www.youtube.com/channel/${channelData.channelId}`).href : null),
                            urlsToQuery,
                            candidateExternalLinks
                        );
                        outcome = 'unlinked_add_artist';
                        actionResult = {
                            buttonVariant: 'brand-mb',
                            resolvedEntity: null,
                            prefilledExternalLinksCount: candidateExternalLinks.length,
                            candidateExternalLinks
                        };
                    }
                }

                const buttonRenderedMs = Math.round(performance.now() - startTime);
                const heldUpAfterAnchorMs = Math.max(0, buttonRenderedMs - anchorWaitMs);

                const rawExternalLinks = channelData?.externalLinks || [];
                DOMScanner.logChannelSummary({
                    channelData,
                    urlsToQuery,
                    mbResults,
                    cachedUrlMap,
                    externalLinks: rawExternalLinks,
                    seedLinksEnabled,
                    linkSources: {
                        source: channelData.resolutionSource,
                        count: rawExternalLinks.length
                    },
                    outcome,
                    actionResult,
                    timing: {
                        totalDurationMs: Math.round(performance.now() - startTime),
                        buttonRenderedMs,
                        anchorWaitMs,
                        heldUpAfterAnchorMs,
                        linkExtractionMs,
                        lookupDurationMs
                    }
                });
            } catch (error) {
                if (error?.name === 'AbortError' || signal.aborted) return;
                console.error(`[${GM.info.script.name}] Error in channel lookup:`, error);
                const apiName = error.apiName || 'API';
                const errorMessage = error.status === 503 ? L10n.getString('errorApiRateLimit', { apiName }) : L10n.getString('errorProcessing');
                ChannelButtonManager.displayError(errorMessage, () => this.triggerChannelUpdate());

                DOMScanner.logChannelSummary({
                    channelData: channelData || { handle: expectedTarget },
                    urlsToQuery,
                    mbResults: mbResults || new Map(),
                    cachedUrlMap,
                    externalLinks: channelData?.externalLinks || [],
                    linkSources: {
                        source: channelData?.resolutionSource || 'error',
                        count: (channelData?.externalLinks || []).length
                    },
                    outcome: 'error',
                    actionResult: null,
                    error: { message: error.message, status: error.status, apiName },
                    timing: {
                        totalDurationMs: Math.round(performance.now() - startTime),
                        buttonRenderedMs: typeof buttonRenderedMs !== 'undefined' ? buttonRenderedMs : null,
                        anchorWaitMs: typeof anchorWaitMs !== 'undefined' ? anchorWaitMs : null,
                        heldUpAfterAnchorMs: typeof heldUpAfterAnchorMs !== 'undefined' ? heldUpAfterAnchorMs : null,
                        linkExtractionMs,
                        lookupDurationMs
                    }
                });
            }
        },

        /**
         * Triggers the update process for a given video ID.
         * This function acts as a gatekeeper to ensure only one update runs at a time.
         * @param {string|null} videoId - The YouTube video ID to process.
         */
        triggerUpdate: function (videoId) {
            if (!videoId) {
                this._cancelActiveRoute();
                RecordingButtonManager.hide();
                PlaylistButtonManager.hide();
                return;
            }

            if (this._activeVideoId === videoId && this._activeAbortController) {
                return;
            }

            this._runRouteTask(
                { videoId },
                (signal) => this._performUpdate(videoId, signal),
                `video ${videoId}`
            );
        },

        /**
         * Performs the unified API calls and updates recording and playlist UI buttons.
         * @summary Unified single-pass extraction, MusicBrainz lookup, and UI resolution pipeline.
         * @param {string} videoId - The YouTube video ID to process.
         * @param {AbortSignal} signal
         * @returns {Promise<void>}
         */
        _performUpdate: async function (videoId, signal) {
            const startTime = performance.now();
            const extractionStartTime = performance.now();
            if (signal.aborted) return;
            const innertubePromise = InnertubeExtractor.extractVideoData(videoId, signal);
            innertubePromise.catch(() => null);

            const anchorStartTime = performance.now();
            const dockElement = await DOMScanner.getButtonAnchorElement(signal);
            const anchorWaitMs = Math.round(performance.now() - anchorStartTime);
            if (signal.aborted) return;
            ChannelButtonManager.reset();
            if (!dockElement) return;
            RecordingButtonManager.appendToDock(dockElement);
            PlaylistButtonManager.appendToDock(dockElement);

            let ytData = null;
            let canonicalYtUrl = null;
            let urlsToQuery = [];
            let cachedUrlMap = new Map();
            let mbResults = null;
            let outcome = 'unknown';
            let actionResult = null;
            let metadataExtractionMs = 0;
            let lookupDurationMs = 0;

            try {
                const itRes = await innertubePromise;
                ytData = itRes?.data;
                metadataExtractionMs = itRes?.durationMs ?? Math.round(performance.now() - extractionStartTime);

                if (signal.aborted) return;

                if (!ytData) {
                    console.warn(`[${GM.info.script.name}] Could not extract metadata for video ID: ${videoId}`);
                    RecordingButtonManager.displayInfo(L10n.getString('errorVideoNotFound'));
                    PlaylistButtonManager.hide();
                    return;
                }

                canonicalYtUrl = new URL(`https://www.youtube.com/watch?v=${videoId}`).toString();
                const youtubeChannelUrl = ytData.snippet.channelId ? new URL(`https://www.youtube.com/channel/${ytData.snippet.channelId}`).toString() : null;
                const cleanHandle = ytData.snippet.channelHandle ? (ytData.snippet.channelHandle.startsWith('@') ? ytData.snippet.channelHandle : `@${ytData.snippet.channelHandle}`) : null;
                const youtubeHandleUrl = cleanHandle ? new URL(`https://www.youtube.com/${cleanHandle}`).toString() : null;

                // Prepare Single Query Array (Batched lookup)
                urlsToQuery = [canonicalYtUrl];
                if (youtubeChannelUrl) urlsToQuery.push(youtubeChannelUrl);
                if (youtubeHandleUrl && !urlsToQuery.includes(youtubeHandleUrl)) urlsToQuery.push(youtubeHandleUrl);

                cachedUrlMap = new Map(urlsToQuery.map(u => [u, this._mbApi.getFromCache(u) !== undefined]));
                const isFullyCached = urlsToQuery.every(u => cachedUrlMap.get(u));

                // If uncached, set pending dimmed state while querying to avoid layout jump
                if (!isFullyCached) {
                    RecordingButtonManager.setPending();
                    PlaylistButtonManager.setPending();
                }

                // Fetch MusicBrainz Data (single batched HTTP request for both video and channel)
                const lookupStartTime = performance.now();
                mbResults = await this.lookupMbUrls(urlsToQuery, signal);
                lookupDurationMs = Math.round(performance.now() - lookupStartTime);

                if (signal.aborted) return;

                const mbVideoUrlEntity = mbResults.get(canonicalYtUrl);
                const artistMbid = (youtubeChannelUrl ? this._extractArtistMbid(mbResults.get(youtubeChannelUrl)) : null)
                    || (youtubeHandleUrl ? this._extractArtistMbid(mbResults.get(youtubeHandleUrl)) : null);

                // ===== Run Recording Importer Logic and Playlist Logic in Parallel =====
                const recordingPromise = this._handleRecordingImport(ytData, canonicalYtUrl, youtubeChannelUrl, mbResults, mbVideoUrlEntity, artistMbid, youtubeHandleUrl, signal);
                const playlistPromise = this._handlePlaylistLogic(ytData, canonicalYtUrl, signal);

                [actionResult] = await Promise.all([recordingPromise, playlistPromise]);
                if (signal.aborted) return;

                const buttonRenderedMs = Math.round(performance.now() - startTime);
                const heldUpAfterAnchorMs = Math.max(0, buttonRenderedMs - anchorWaitMs);
                outcome = actionResult?.outcome || 'unknown';

                DOMScanner.logVideoSummary({
                    ytData,
                    canonicalYtUrl,
                    urlsToQuery,
                    mbResults,
                    cachedUrlMap,
                    outcome,
                    actionResult,
                    timing: {
                        totalDurationMs: Math.round(performance.now() - startTime),
                        buttonRenderedMs,
                        anchorWaitMs,
                        heldUpAfterAnchorMs,
                        metadataExtractionMs,
                        lookupDurationMs
                    }
                });
            } catch (error) {
                if (error?.name === 'AbortError' || signal.aborted) return;
                console.error(`[${GM.info.script.name}] Error in video update pipeline:`, error);
                const apiName = error.apiName || 'API';
                const errorMessage = error.status === 503 ? L10n.getString('errorApiRateLimit', { apiName }) : L10n.getString('errorProcessing');
                RecordingButtonManager.displayError(errorMessage, () => this.triggerUpdate(videoId));
                PlaylistButtonManager.hide();

                if (ytData) {
                    DOMScanner.logVideoSummary({
                        ytData,
                        canonicalYtUrl: canonicalYtUrl || `https://www.youtube.com/watch?v=${videoId}`,
                        urlsToQuery,
                        mbResults: mbResults || new Map(),
                        cachedUrlMap,
                        outcome: 'error',
                        actionResult: null,
                        error: { message: error.message, status: error.status, apiName },
                        timing: {
                            totalDurationMs: Math.round(performance.now() - startTime),
                            buttonRenderedMs: typeof buttonRenderedMs !== 'undefined' ? buttonRenderedMs : null,
                            anchorWaitMs: typeof anchorWaitMs !== 'undefined' ? anchorWaitMs : null,
                            heldUpAfterAnchorMs: typeof heldUpAfterAnchorMs !== 'undefined' ? heldUpAfterAnchorMs : null,
                            metadataExtractionMs,
                            lookupDurationMs
                        }
                    });
                }
            }
        },

        /**
         * Resolves recording import status and configures the recording button.
         * @summary Evaluates MusicBrainz URL relationships and configures button state.
         * @param {Object} ytData - Extracted video data.
         * @param {string} canonicalYtUrl - Canonical watch URL.
         * @param {string|null} youtubeChannelUrl - Canonical channel URL if available.
         * @param {Map<string, Object|null>} mbResults - Map of MusicBrainz lookup results.
         * @param {Object|null} [mbVideoUrlEntity] - Resolved video URL entity if pre-computed.
         * @param {string|null} [artistMbid] - Resolved artist MBID if pre-computed.
         * @param {string|null} [youtubeHandleUrl] - Handle channel URL if available.
         * @param {AbortSignal|null} [signal=null]
         * @returns {Promise<string>} Outcome status
         */
        _handleRecordingImport: async function (ytData, canonicalYtUrl, youtubeChannelUrl, mbResults, mbVideoUrlEntity, artistMbid, youtubeHandleUrl = null, signal = null) {
            try {
                if (signal?.aborted) return null;
                const videoLookupError = mbResults?.errors?.get?.(canonicalYtUrl);
                if (videoLookupError) {
                    const errorMessage = this._formatApiErrorMessage(videoLookupError);
                    RecordingButtonManager.displayError(errorMessage, () => this.triggerUpdate(ytData.id));
                    return {
                        outcome: 'error',
                        buttonVariant: 'error',
                        error: {
                            message: videoLookupError.message,
                            status: videoLookupError.status,
                            apiName: videoLookupError.apiName || 'MusicBrainz API'
                        }
                    };
                }

                const videoUrlEntity = mbVideoUrlEntity !== undefined ? mbVideoUrlEntity : mbResults.get(canonicalYtUrl);
                const artistId = artistMbid !== undefined
                    ? artistMbid
                    : ((youtubeChannelUrl ? this._extractArtistMbid(mbResults.get(youtubeChannelUrl)) : null)
                        || (youtubeHandleUrl ? this._extractArtistMbid(mbResults.get(youtubeHandleUrl)) : null));

                if (videoUrlEntity) {
                    const allRelevantRecordingRelations = (videoUrlEntity.relations || []).filter(
                        rel => rel['type-id'] === Config.MUSICBRAINZ_FREE_STREAMING_RELATION_TYPE_ID &&
                            rel['target-type'] === "recording" &&
                            rel.recording && rel.recording.id
                    );

                    if (allRelevantRecordingRelations.length > 0) {
                        return RecordingButtonManager.displayExistingButton(allRelevantRecordingRelations, videoUrlEntity.id, ytData, canonicalYtUrl);
                    } else {
                        return RecordingButtonManager.prepareAddButton(ytData, canonicalYtUrl, artistId, ytData.id);
                    }
                } else {
                    return RecordingButtonManager.prepareAddButton(ytData, canonicalYtUrl, artistId, ytData.id);
                }
            } catch (error) {
                if (error?.name === 'AbortError' || signal?.aborted) return null;
                console.error(`[${GM.info.script.name}] Error in recording import logic:`, error);
                const apiName = error.apiName || 'API';
                const errorMessage = this._formatApiErrorMessage(error);
                RecordingButtonManager.displayError(errorMessage, () => this.triggerUpdate(ytData.id));
                return {
                    outcome: 'error',
                    buttonVariant: 'error',
                    error: { message: error.message, status: error.status, apiName }
                };
            }
        },

        _handlePlaylistLogic: async function (ytData, canonicalYtUrl, signal = null) {
            try {
                if (signal?.aborted) return;
                if (!TokenManager.getTokenValue()) {
                    PlaylistButtonManager.hide();
                    return;
                }

                const fallbackArtist = typeof ytData?.snippet?.channelTitle === 'string' ? ytData.snippet.channelTitle : '';
                const { parsedTracks } = Utils.parseTracklist(ytData.snippet.description, fallbackArtist);
                if (parsedTracks.length === 0) {
                    PlaylistButtonManager.hide();
                    return;
                }

                const searchResults = await ListenBrainzAPI.searchPlaylists(ytData.id);
                if (signal?.aborted) return;
                const perfectMatches = (searchResults.playlists || []).filter(p => p.playlist.annotation && p.playlist.annotation.includes(canonicalYtUrl));

                if (perfectMatches.length === 1) {
                    const playlist = perfectMatches[0].playlist;
                    const playlistMbid = playlist.identifier.split('/').pop();
                    const isINCOMPLETE = playlist.title.startsWith('[INCOMPLETE]');

                    if (isINCOMPLETE) {
                        PlaylistButtonManager.setStateSync(playlist.title, playlistMbid, () => {
                            PlaylistLogic.syncPlaylist(ytData, canonicalYtUrl, playlistMbid);
                        });
                    } else {
                        PlaylistButtonManager.setStateExists(playlist.title, playlistMbid);
                    }
                } else if (perfectMatches.length > 1) {
                    // Handle multiple matches case if necessary, for now link to search
                    const searchUrl = `https://listenbrainz.org/search/?search_type=playlist&search_term=${encodeURIComponent(canonicalYtUrl)}`;
                    PlaylistButtonManager.setStateExists('On LB (Multi)', searchUrl);
                } else {
                    PlaylistButtonManager.setStateCreate(() => {
                        PlaylistLogic.createPlaylist(ytData, canonicalYtUrl);
                    });
                }
            } catch (error) {
                if (error?.name === 'AbortError' || signal?.aborted) return;
                console.error(`[${GM.info.script.name}] Error in playlist logic:`, error);
                const apiName = error.apiName || 'API';
                const errorMessage = error.status === 503 ? L10n.getString('errorApiRateLimit', { apiName }) : L10n.getString('errorProcessing');
                PlaylistButtonManager.hide();
                if (error?.message && !error.message.includes('token not set')) {
                    PlaylistButtonManager.displayError(errorMessage, () => this.triggerUpdate(ytData.id));
                }
            }
        },
    };

    /**
     * Helper function to set the checked state of a checkbox by simulating a click.
     * @param {HTMLInputElement} checkbox - The checkbox element.
     * @param {boolean} isChecked - The desired checked state.
     */
    function setCheckboxState(checkbox, isChecked) {
        if (!checkbox || checkbox.disabled) {
            return;
        }
        if (checkbox.checked !== isChecked) {
            checkbox.click();
        }
    }

    /**
     * Handles logic specific to the MusicBrainz recording creation page.
     */
    const MusicBrainzRecordingCreatePage = {
        _mainVideoCheckbox: null,
        _externalLinksEditor: null,
        _mutationObserver: null,
        _isInternalSync: false,

        init: async function () {
            try {
                this._externalLinksEditor = await Utils.waitForElement(Config.SELECTORS.MUSICBRAINZ_EXTERNAL_LINKS_EDITOR, 10000);
                this._mainVideoCheckbox = await Utils.waitForElement(Config.SELECTORS.MUSICBRAINZ_MAIN_VIDEO_CHECKBOX, 10000);

                this._setupListeners();
                this._setupMutationObserver();
                this._initialSync();
            } catch (error) {
                // Not on MusicBrainz recording create page or elements not found
            }
        },

        /**
         * A wrapper function to prevent event loops during checkbox synchronization.
         * It ensures the sync flag is always reset, even if an error occurs.
         * @param {Function} action - The function to execute while the guard is active.
         */
        _withSyncGuard: function (action) {
            if (this._isInternalSync) return;

            this._isInternalSync = true;
            try {
                action();
            } finally {
                this._isInternalSync = false;
            }
        },

        /**
         * Gets all 'video' checkboxes associated with external links.
         * @returns {NodeListOf<HTMLInputElement>} A NodeList of the checkbox elements.
         */
        _getIndividualVideoCheckboxes: function () {
            return this._externalLinksEditor.querySelectorAll(Config.SELECTORS.MUSICBRAINZ_INDIVIDUAL_VIDEO_CHECKBOX);
        },

        /**
         * Synchronizes the state of the main video checkbox to all individual video checkboxes.
         * @param {boolean} isChecked - The desired checked state.
         */
        _syncMainToIndividual: function (isChecked) {
            this._getIndividualVideoCheckboxes().forEach(checkbox => {
                setCheckboxState(checkbox, isChecked);
            });
        },

        /**
         * Synchronizes the state of individual video checkboxes to the main video checkbox.
         */
        _syncIndividualToMain: function () {
            const anyIndividualChecked = Array.from(this._getIndividualVideoCheckboxes()).some(checkbox => checkbox.checked);
            setCheckboxState(this._mainVideoCheckbox, anyIndividualChecked);
        },

        /**
         * Sets up event listeners for the main and existing individual video checkboxes.
         */
        _setupListeners: function () {
            this._mainVideoCheckbox.addEventListener('change', () => {
                this._withSyncGuard(() => {
                    this._syncMainToIndividual(this._mainVideoCheckbox.checked);
                });
            });

            this._getIndividualVideoCheckboxes().forEach(checkbox => {
                checkbox.addEventListener('change', () => {
                    this._withSyncGuard(() => {
                        this._syncIndividualToMain();
                    });
                });
            });
        },

        /**
         * Sets up a MutationObserver to detect dynamically added external link rows and attach listeners.
         */
        _setupMutationObserver: function () {
            this._mutationObserver = new MutationObserver(mutations => {
                mutations.forEach(mutation => {
                    if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                        mutation.addedNodes.forEach(node => {
                            if (node.nodeType === 1) {
                                const relationshipItems = node.matches('.relationship-item') ? [node] : node.querySelectorAll('.relationship-item');
                                relationshipItems.forEach(item => {
                                    const checkbox = item.querySelector(Config.SELECTORS.MUSICBRAINZ_INDIVIDUAL_VIDEO_CHECKBOX);
                                    if (checkbox && !checkbox.dataset.mbSyncListenerAdded) {
                                        checkbox.addEventListener('change', () => {
                                            this._withSyncGuard(() => {
                                                this._syncIndividualToMain();
                                            });
                                        });
                                        checkbox.dataset.mbSyncListenerAdded = 'true';

                                        if (this._mainVideoCheckbox && this._mainVideoCheckbox.checked) {
                                            setCheckboxState(checkbox, true);
                                        }
                                    }
                                });
                            }
                        });
                    }
                });
            });

            this._mutationObserver.observe(this._externalLinksEditor, {
                childList: true,
                subtree: true
            });
        },

        /**
         * Performs an initial synchronization of checkbox states when the script loads.
         */
        _initialSync: function () {
            this._withSyncGuard(() => {
                if (this._mainVideoCheckbox.checked) {
                    this._syncMainToIndividual(true);
                } else {
                    this._syncIndividualToMain();
                }
            });
        }
    };

    if (window.location.href.includes('musicbrainz.org/recording/create')) {
        MusicBrainzRecordingCreatePage.init();
    } else if (window.location.hostname.includes('youtube.com')) {
        YouTubeMusicBrainzImporter.init();
    }

})();
