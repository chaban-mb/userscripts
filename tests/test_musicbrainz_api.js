'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = path.resolve(__dirname, '..');
const MB_API_PATH = path.join(REPO_ROOT, 'lib', 'MusicBrainzAPI.js');
const MB_API_SOURCE = fs.readFileSync(MB_API_PATH, 'utf8');

function loadMusicBrainzAPI({ xhrHandler, initialNow = 1_700_000_000_000 } = {}) {
    let now = initialNow;
    const sleeps = [];

    class FakeDate extends Date {
        constructor(...args) {
            if (args.length === 0) {
                super(now);
            } else {
                super(...args);
            }
        }
        static now() {
            return now;
        }
    }

    const consoleErrors = [];
    const context = {
        URL,
        Map,
        Set,
        Promise,
        Error,
        DOMException,
        Math,
        Number,
        Object,
        Array,
        JSON,
        Date: FakeDate,
        parseInt,
        isNaN,
        setTimeout,
        clearTimeout,
        console: {
            log: () => {},
            warn: () => {},
            error: (...args) => consoleErrors.push(args),
        },
        window: {
            location: {
                hostname: 'www.youtube.com',
                origin: 'https://www.youtube.com',
            },
            addEventListener: () => {},
            removeEventListener: () => {},
        },
        location: {
            origin: 'https://www.youtube.com',
        },
        navigator: {
            onLine: true,
        },
        GM: {
            xmlHttpRequest: (details) => {
                if (!xhrHandler) {
                    throw new Error('Unexpected GM.xmlHttpRequest call');
                }
                return xhrHandler(details, {
                    getNow: () => now,
                    advanceNow: (ms) => { now += ms; },
                });
            },
        },
    };

    vm.createContext(context);
    vm.runInContext(
        `${MB_API_SOURCE}\nthis.MusicBrainzAPI = MusicBrainzAPI;\nthis.PermanentError = PermanentError;`,
        context,
        { filename: MB_API_PATH }
    );

    const createApi = (options = {}) => {
        const api = new context.MusicBrainzAPI(options);
        api._sleep = async (ms, signal = null) => {
            if (signal?.aborted) {
                throw new DOMException('The operation was aborted', 'AbortError');
            }
            sleeps.push(ms);
            now += ms;
        };
        return api;
    };

    return {
        MusicBrainzAPI: context.MusicBrainzAPI,
        PermanentError: context.PermanentError,
        createApi,
        sleeps,
        consoleErrors,
        getNow: () => now,
        advanceNow: (ms) => { now += ms; },
    };
}

test('_parseHeaders handles CRLF, LF-only, missing space after colon, and mixed case', () => {
    const { createApi } = loadMusicBrainzAPI();
    const api = createApi();

    const parsed = api._parseHeaders(
        'Retry-After: 3\nX-RateLimit-Remaining:0\r\nX-RateLimit-Reset:  1700000010 \r\nDate: Tue, 14 Nov 2023 22:13:20 GMT'
    );

    assert.equal(parsed['retry-after'], '3');
    assert.equal(parsed['x-ratelimit-remaining'], '0');
    assert.equal(parsed['x-ratelimit-reset'], '1700000010');
    assert.equal(parsed['date'], 'Tue, 14 Nov 2023 22:13:20 GMT');
});

test('lookupUrl([]) returns an empty Map with diagnostics, sources, and errors', async () => {
    const { createApi } = loadMusicBrainzAPI();
    const api = createApi();

    const results = await api.lookupUrl([]);
    assert.ok(results instanceof Map, 'Expected lookupUrl([]) to return a Map');
    assert.equal(results.size, 0);
    assert.ok(results.errors instanceof Map);
    assert.ok(results.sources instanceof Map);
    assert.equal(results.diagnostics.requests, 0);
});

test('lookupUrl records transient 503 exhaustion in results.errors, does not cache null, and counts 4 retries for 5 attempts', async () => {
    let attempts = 0;
    const { createApi } = loadMusicBrainzAPI({
        xhrHandler: (details) => {
            attempts++;
            details.onload({
                status: 503,
                statusText: 'Service Temporarily Unavailable',
                responseHeaders: 'Retry-After: 1\r\n',
                responseText: '{"error":"Your requests are exceeding the allowable rate limit."}',
            });
        },
    });

    const api = createApi({ max_retries: 5 });
    const url = 'https://www.youtube.com/watch?v=eTArfoeeUcw';
    const results = await api.lookupUrl([url], ['recording-rels']);

    assert.equal(attempts, 5);
    assert.equal(results.get(url), null);
    assert.equal(api.cache.has(url), false, 'Transient 503 must not be cached as null');
    assert.ok(results.errors instanceof Map, 'results.errors must be a Map');
    assert.equal(results.errors.has(url), true);

    const err = results.errors.get(url);
    assert.equal(err.status, 503);
    assert.equal(err.apiName, 'MusicBrainz API');

    assert.equal(results.diagnostics.requests, 1);
    assert.equal(results.diagnostics.retries, 4, '5 total attempts means 4 retries, not 5');
    assert.equal(results.diagnostics.errors.length, 5);
});

test('lookupUrl retries 429 and 408 as transient errors rather than caching as PermanentError', async () => {
    for (const status of [429, 408]) {
        let attempts = 0;
        const { createApi } = loadMusicBrainzAPI({
            xhrHandler: (details) => {
                attempts++;
                details.onload({
                    status,
                    statusText: status === 429 ? 'Too Many Requests' : 'Request Timeout',
                    responseHeaders: 'Retry-After: 1\r\n',
                    responseText: '{}',
                });
            },
        });

        const api = createApi({ max_retries: 3 });
        const url = `https://www.youtube.com/watch?v=status_${status}`;
        const results = await api.lookupUrl([url]);

        assert.equal(attempts, 3, `Expected HTTP ${status} to be retried 3 times`);
        assert.equal(api.cache.has(url), false, `HTTP ${status} must not be cached as null`);
        assert.equal(results.errors.has(url), true);
        assert.equal(results.errors.get(url).status, status);
        assert.equal(results.errors.get(url).apiName, 'MusicBrainz API');
    }
});

test('lookupUrl caches 404 PermanentError as null and does not add it to results.errors', async () => {
    let attempts = 0;
    const { createApi } = loadMusicBrainzAPI({
        xhrHandler: (details) => {
            attempts++;
            details.onload({
                status: 404,
                statusText: 'Not Found',
                responseHeaders: '',
                responseText: '{"error":"Not Found"}',
            });
        },
    });

    const api = createApi({ max_retries: 5 });
    const url = 'https://www.youtube.com/watch?v=notfound123';
    const results = await api.lookupUrl([url]);

    assert.equal(attempts, 1);
    assert.equal(results.get(url), null);
    assert.equal(api.cache.has(url), true);
    assert.equal(api.cache.get(url), null);
    assert.equal(results.errors.size, 0);
});

test('Retry-After HTTP-date and X-RateLimit-Reset (with Date clock skew and 1s floor) set next_available_request_time accurately', async () => {
    const clientNow = Date.parse('2026-12-02T20:00:00.000Z');

    // Case 1: Retry-After as HTTP-date 4 seconds after server Date (with +10s server clock skew)
    {
        const { createApi } = loadMusicBrainzAPI({
            initialNow: clientNow,
            xhrHandler: (details) => {
                details.onload({
                    status: 200,
                    statusText: 'OK',
                    responseHeaders: [
                        'Date: Wed, 02 Dec 2026 20:00:10 GMT',
                        'Retry-After: Wed, 02 Dec 2026 20:00:14 GMT',
                    ].join('\r\n'),
                    responseText: JSON.stringify({ id: 'u1', resource: 'https://www.youtube.com/watch?v=date1' }),
                });
            },
        });
        const api = createApi();
        await api.lookupUrl(['https://www.youtube.com/watch?v=date1']);
        assert.equal(api.next_available_request_time, clientNow + 4000);
    }

    // Case 2: X-RateLimit-Remaining: 0 with X-RateLimit-Reset in the past relative to server Date -> preserves 1000ms floor
    {
        const serverEpochSec = Math.floor(Date.parse('2026-12-02T20:00:10.000Z') / 1000);
        const { createApi } = loadMusicBrainzAPI({
            initialNow: clientNow,
            xhrHandler: (details) => {
                details.onload({
                    status: 200,
                    statusText: 'OK',
                    responseHeaders: [
                        'Date: Wed, 02 Dec 2026 20:00:10 GMT',
                        'X-RateLimit-Remaining: 0',
                        `X-RateLimit-Reset: ${serverEpochSec - 2}`,
                    ].join('\r\n'),
                    responseText: JSON.stringify({ id: 'u2', resource: 'https://www.youtube.com/watch?v=floor1' }),
                });
            },
        });
        const api = createApi();
        await api.lookupUrl(['https://www.youtube.com/watch?v=floor1']);
        assert.equal(api.next_available_request_time, clientNow + 1000, 'Must preserve >= 1000ms floor even when reset is in the past');
    }

    // Case 3: X-RateLimit-Remaining: 0 with +30s server clock skew and reset 3s after server Date -> waits 3s, not 33s
    {
        const serverEpochSec = Math.floor(Date.parse('2026-12-02T20:00:30.000Z') / 1000);
        const { createApi } = loadMusicBrainzAPI({
            initialNow: clientNow,
            xhrHandler: (details) => {
                details.onload({
                    status: 200,
                    statusText: 'OK',
                    responseHeaders: [
                        'Date: Wed, 02 Dec 2026 20:00:30 GMT',
                        'X-RateLimit-Remaining: 0',
                        `X-RateLimit-Reset: ${serverEpochSec + 3}`,
                    ].join('\r\n'),
                    responseText: JSON.stringify({ id: 'u3', resource: 'https://www.youtube.com/watch?v=skew1' }),
                });
            },
        });
        const api = createApi();
        await api.lookupUrl(['https://www.youtube.com/watch?v=skew1']);
        assert.equal(api.next_available_request_time, clientNow + 3000, 'Must adjust X-RateLimit-Reset by server Date header skew');
    }
});

test('onerror does not impose a hardcoded 5s cooldown that inflates rateLimitWaitMs', async () => {
    let attempts = 0;
    const { createApi } = loadMusicBrainzAPI({
        xhrHandler: (details) => {
            attempts++;
            if (attempts <= 2) {
                details.onerror(new Error('network down'));
            } else {
                details.onload({
                    status: 200,
                    statusText: 'OK',
                    responseHeaders: '',
                    responseText: JSON.stringify({ id: 'u4', resource: 'https://www.youtube.com/watch?v=net1' }),
                });
            }
        },
    });

    const api = createApi({ max_retries: 5 });
    const results = await api.lookupUrl(['https://www.youtube.com/watch?v=net1']);

    assert.equal(attempts, 3);
    assert.equal(results.diagnostics.retries, 2);
    assert.equal(results.diagnostics.retryBackoffWaitMs, 3000);
    assert.equal(results.diagnostics.rateLimitWaitMs, 0, 'Local network errors must not inflate rateLimitWaitMs');
});

test('malformed JSON on HTTP 200 rejects cleanly instead of hanging', async () => {
    let attempts = 0;
    const { createApi } = loadMusicBrainzAPI({
        xhrHandler: (details) => {
            attempts++;
            details.onload({
                status: 200,
                statusText: 'OK',
                responseHeaders: '',
                responseText: '<html>502 Bad Gateway</html>',
            });
        },
    });

    const api = createApi({ max_retries: 2 });
    const url = 'https://www.youtube.com/watch?v=badjson1';
    const results = await api.lookupUrl([url]);

    assert.equal(attempts, 2);
    assert.equal(results.errors.has(url), true);
    assert.equal(api.cache.has(url), false);
});

test('lookupUrl serializes multiple batches so chunks do not burst concurrently', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const { createApi } = loadMusicBrainzAPI({
        xhrHandler: (details) => {
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            setTimeout(() => {
                inFlight--;
                const parsed = new URL(details.url);
                const resources = parsed.searchParams.getAll('resource');
                const body = resources.length === 1
                    ? { id: 'single', resource: resources[0], relations: [] }
                    : { urls: resources.map((r, idx) => ({ id: `id-${idx}`, resource: r, relations: [] })) };
                details.onload({
                    status: 200,
                    statusText: 'OK',
                    responseHeaders: '',
                    responseText: JSON.stringify(body),
                });
            }, 5);
        },
    });

    const api = createApi({ batch_size: 2 });
    const urls = [
        'https://www.youtube.com/watch?v=aaaaaaaaaa1',
        'https://www.youtube.com/watch?v=aaaaaaaaaa2',
        'https://www.youtube.com/watch?v=aaaaaaaaaa3',
        'https://www.youtube.com/watch?v=aaaaaaaaaa4',
    ];
    const results = await api.lookupUrl(urls);

    assert.equal(maxInFlight, 1, 'Batch chunks must be serialized, not fired concurrently');
    assert.equal(results.size, 4);
    assert.equal(results.errors.size, 0);
});
