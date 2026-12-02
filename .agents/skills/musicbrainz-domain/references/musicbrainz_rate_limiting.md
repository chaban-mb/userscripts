# MusicBrainz Web Service (`/ws/2/`) Rate Limiting & Consistency Reference

This reference documents the verified runtime behavior of MusicBrainz `/ws/2/` rate limiting, response headers, CORS exposure, and `/ws/2/url?resource=...` database consistency, compiled from MetaBrainz primary sources and audited against [`lib/MusicBrainzAPI.js`](../../../../lib/MusicBrainzAPI.js).

## Table of Contents

1. [Architecture: Where Rate Limiting Lives](#1-architecture-where-rate-limiting-lives)
2. [HTTP Status Codes](#2-http-status-codes)
3. [Response Headers (200 OK vs 503 Rate-Limited)](#3-response-headers-200-ok-vs-503-rate-limited)
4. [CORS & `Access-Control-Expose-Headers`](#4-cors--access-control-expose-headers)
5. [`Retry-After` Format (RFC 9110 §10.2.3)](#5-retry-after-format-rfc-9110-1023)
6. [`/ws/2/url?resource=...` Consistency (PostgreSQL vs Solr)](#6-ws2urlresource-consistency-postgresql-vs-solr)
7. [Audit of `lib/MusicBrainzAPI.js` Discrepancies & Bugs](#7-audit-of-libmusicbrainzapijs-discrepancies--bugs)
8. [Recommended Client Implementation Guidelines](#8-recommended-client-implementation-guidelines)
9. [Primary Sources](#9-primary-sources)

---

## 1. Architecture: Where Rate Limiting Lives

- **`metabrainz/musicbrainz-server` does NOT implement rate limiting natively.** As documented in `musicbrainz-server/INSTALL.md` and confirmed in [MBH-593](https://tickets.metabrainz.org/browse/MBH-593) (Michael Wiencek, 2026-01-23), rate limiting is enforced externally by MetaBrainz's edge reverse-proxy gateways running **OpenResty (Nginx + Lua)** (`metabrainz/openresty-gateways`, private repo; gateway nodes such as `rex` and `rudi`).
- Historically, MetaBrainz used a separate Perl UDP daemon ([`metabrainz/ratelimit-server`](https://github.com/metabrainz/ratelimit-server)), later replaced by the OpenResty/Lua gateway rate limiter (identifiable via `Server: openresty` and `X-MB-Rate-Limiter: lua`).
- **Baseline Policy** ([MusicBrainz API Rate Limiting](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)):
  - **Per-IP**: Average of **1 request per second** per source IP address.
  - **User-Agent**: Meaningful `User-Agent` required (`AppName/Version ( contact-url-or-email )`). Missing, blank, or generic library UAs are heavily throttled in a shared pool or rejected.
  - **Global / Endpoint Load Shedding**: Even clients strictly adhering to ≤1 req/s with a valid `User-Agent` will receive `503` responses during cluster-wide or Solr load spikes ([MBS-14463](https://tickets.metabrainz.org/browse/MBS-14463), [Discourse #259737](https://community.metabrainz.org/t/what-do-the-x-ratelimit-headers-mean-and-how-should-they-be-used/259737)).

---

## 2. HTTP Status Codes

| Condition | HTTP Status Code | Notes & Primary Source |
|---|---|---|
| Per-IP rate limit exceeded (`X-RateLimit-Zone: per-ip`) | **`503 Service Temporarily Unavailable`** | Gateway rejects with `503`, NOT `429`. Body contains JSON/text error ("Your requests are exceeding the allowable rate limit..."). ([MBH-192](https://tickets.metabrainz.org/browse/MBH-192), [MBH-593](https://tickets.metabrainz.org/browse/MBH-593), [Discourse #259737](https://community.metabrainz.org/t/what-do-the-x-ratelimit-headers-mean-and-how-should-they-be-used/259737)) |
| Global server overload (`X-RateLimit-Zone: global`) | **`503 Service Temporarily Unavailable`** | Triggered when global capacity is saturated. Confirmed live on 2026-12-02 and in [MBS-14463](https://tickets.metabrainz.org/browse/MBS-14463) ("The MusicBrainz web server is currently busy. Please try again later."). |
| Search/Solr load shedding (`X-RateLimit-Zone: search`) | **`503 Service Temporarily Unavailable`** | Observed on `/ws/2/` search endpoints when Solr is under pressure; often paired with `Retry-After: 0`. |
| Bad / generic / missing `User-Agent` | **`503`** (throttled pool) or **`403 Forbidden`** (blocked) | Throttled in shared UA pool per [MBH-192](https://tickets.metabrainz.org/browse/MBH-192); outright missing/disallowed UAs can receive `403`. |
| Other MetaBrainz APIs (ListenBrainz, AcousticBrainz) / custom mirrors / future MB changes | **`429 Too Many Requests`** | Emitted by [`metabrainz/brainzutils-python`](https://github.com/metabrainz/brainzutils-python/blob/master/brainzutils/ratelimit.py) (`werkzeug.exceptions.TooManyRequests`). Not currently emitted by `musicbrainz.org/ws/2/`, but clients **must** treat `429` as retryable rather than permanent. |

---

## 3. Response Headers (200 OK vs 503 Rate-Limited)

### 3.1 Live 503 (`global` zone) Response Observed (2026-12-02)

Single polite `HEAD` probe to `https://musicbrainz.org/ws/2/url?resource=https://www.discogs.com/artist/1&fmt=json`:

```http
HTTP/1.1 503 Service Temporarily Unavailable
Server: openresty
Date: Wed, 02 Dec 2026 19:37:14 GMT
Content-Type: application/json
Connection: keep-alive
Keep-Alive: timeout=15
Retry-After: 1
X-RateLimit-Zone: global
X-RateLimit-Who: global
X-MB-Rate-Limiter: lua
Access-Control-Allow-Origin: *
X-MB-Gateway: rex
```

Key observations from this live 503 response:
- **`Retry-After` IS sent** by MusicBrainz's OpenResty/Lua gateway (integer delay-seconds: `1` above; `0` has also been observed in the wild on `search`/`global` shedding).
- **`X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` are NOT guaranteed to be present on 503 responses** (all three were absent on this global 503).
- **Gateway diagnostic headers** present on refusals:
  - `X-RateLimit-Zone`: `global`, `per-ip`, or `search`.
  - `X-RateLimit-Who`: scope identifier (e.g., `global`).
  - `X-MB-Rate-Limiter`: `lua`.
  - `X-MB-Gateway`: edge node name (e.g., `rex`, `rudi`).

### 3.2 Normal `200 OK` Response Headers

Verified from MetaBrainz lead developer Robert Kaye's live capture in [MBH-589](https://tickets.metabrainz.org/browse/MBH-589) ([gist](https://gist.githubusercontent.com/mayhem/91ef1abfb3beb66c6fd1e1ec2948f3f5/raw)), [PICARD-1681](https://tickets.metabrainz.org/browse/PICARD-1681), and Zas's explanation in [Discourse #259737](https://community.metabrainz.org/t/what-do-the-x-ratelimit-headers-mean-and-how-should-they-be-used/259737):

```http
X-RateLimit-Limit: 1200
X-RateLimit-Remaining: 762
X-RateLimit-Reset: 1742488579
```

| Header | Type / Unit | Exact Semantics & Caveats |
|---|---|---|
| `X-RateLimit-Limit` | Integer | Ceiling for the **global** 2-second window across all clients (e.g., `1200` for lookups, `360` for searches, historically `800`). **Not** the caller's per-IP limit ([MBH-589](https://tickets.metabrainz.org/browse/MBH-589)). |
| `X-RateLimit-Remaining` | Integer | Remaining requests in the **global** 2-second window across all clients. Drops by 50–100+ between consecutive requests milliseconds apart. **Does not reflect the caller's per-IP allowance.** |
| `X-RateLimit-Reset` | Integer (**Unix epoch seconds, UTC**) | Timestamp (whole seconds since 1970-01-01T00:00:00Z) when the current 2-second window resets. **NOT delta seconds.** Can already be in the past relative to client `Date.now()` due to sub-second truncation, window rollover lag, or client/server clock skew (observed 3× in a row in [MBH-589](https://tickets.metabrainz.org/browse/MBH-589)). |
| `Retry-After` | Integer seconds (observed) or RFC 9110 `HTTP-date` | Sent on gateway `503` responses (observed `1` and `0`). Not sent on `200 OK`. |
| `Date` | `HTTP-date` (GMT) | Standard server clock timestamp; essential for computing clock-skew-free deltas against `X-RateLimit-Reset` or an `HTTP-date` `Retry-After`. |

> [!WARNING]
> **Unofficial / Non-Stable Status**: Zas explicitly noted in [PICARD-1681](https://tickets.metabrainz.org/browse/PICARD-1681) and [Discourse #259737](https://community.metabrainz.org/t/what-do-the-x-ratelimit-headers-mean-and-how-should-they-be-used/259737) that MusicBrainz's `X-RateLimit-*` headers are **unofficial, undocumented, and may change or disappear at any time**. Furthermore, [MBH-589](https://tickets.metabrainz.org/browse/MBH-589) (still Open) documents that they reflect the **global** bucket rather than per-IP usage. Clients should treat them as supplemental hints—never as a replacement for client-side 1 req/s per-IP pacing.

---

## 4. CORS & `Access-Control-Expose-Headers`

- **`musicbrainz-server`** ([`lib/MusicBrainz/Server/Controller/Role/CORS.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Controller/Role/CORS.pm)):
  - Sets `Access-Control-Allow-Origin: *` on all WS/2 responses.
  - On `OPTIONS` preflight, sets `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers: Authorization, Content-Type, User-Agent`.
  - **Does NOT set `Access-Control-Expose-Headers`.**
- **`openresty-gateways`** ([MBH-593](https://tickets.metabrainz.org/browse/MBH-593), PR #16 deployed 2026-01-26):
  - Fixed missing CORS headers on gateway `503` rate-limit responses by adding `Access-Control-Allow-Origin: *`.
  - **Still does NOT set `Access-Control-Expose-Headers`** (verified live on 2026-12-02).
- **Client Impact**:
  - **Browser `fetch()` / `XMLHttpRequest` (cross-origin)**: Cannot read `Retry-After`, `X-RateLimit-*`, `X-RateLimit-Zone`, or `Date` because they are not CORS-safelisted response headers. Only `res.status` and the JSON body are accessible.
  - **`GM.xmlHttpRequest` (userscripts)**: Runs in the userscript manager's privileged extension context, bypassing CORS header filtering. `res.responseHeaders` **does** expose all rate-limit headers (`Retry-After`, `X-RateLimit-*`, `Date`, etc.).

---

## 5. `Retry-After` Format (RFC 9110 §10.2.3)

Per [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3):

```abnf
Retry-After = HTTP-date / delay-seconds
```

1. **`delay-seconds`**: Non-negative decimal integer representing seconds to wait after receiving the response (e.g., `Retry-After: 1`, `Retry-After: 0`, `Retry-After: 120`).
2. **`HTTP-date`**: Absolute GMT timestamp in IMF-fixdate format (e.g., `Retry-After: Wed, 02 Dec 2026 19:37:20 GMT`).

**Parsing Pitfall**: `parseInt(value, 10)` returns `NaN` for `HTTP-date` values (e.g., `parseInt('Wed, 02 Dec 2026 19:37:20 GMT', 10) === NaN`). A compliant parser must test `/^\d+$/` for `delay-seconds` and fall back to `Date.parse(value)` (computing `targetMs - serverNowMs` using the response `Date` header when available, else `Date.now()`).

### Header Line Endings & Delimiters (RFC 9110 §5.5)

- HTTP/1.1 uses `\r\n` (`CRLF`), but userscript managers (`GM.xmlHttpRequest`) and HTTP/2 header normalizers may produce `\n`-only line endings or omit the space after `:` (`key:value`, since RFC 9110 §5.5 defines OWS as zero or more `SP`/`HTAB`).
- Parsing should split on `/\r?\n/`, split each line on the first `:` (`indexOf(':')`), lowercase the key, and `.trim()` both key and value.

---

## 6. `/ws/2/url?resource=...` Consistency (PostgreSQL vs Solr)

**Verified directly in `metabrainz/musicbrainz-server`:**

- [`lib/MusicBrainz/Server/Controller/WS/2/URL.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Controller/WS/2/URL.pm):
  - `url_search` checks `if defined $c->req->query_params->{resource}` and detaches to `url_lookup_by_resource`. It **only** calls `$self->_search($c, 'url')` (Solr) when `resource` is absent (i.e., `?query=...`).
  - `url_lookup_by_resource` caps batch lookups at `$MAX_RESOURCE_PARAMS = 100`, calling `$c->model('URL')->get_by_url($resource)` (single) or `$c->model('URL')->find_by_urls($resource)` (array).
- [`lib/MusicBrainz/Server/Data/URL.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Data/URL.pm) & [`lib/MusicBrainz/Server/Data/Role/QueryToList.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Data/Role/QueryToList.pm):
  - Both `get_by_url` and `find_by_urls` query **PostgreSQL directly** (`SELECT ... FROM url WHERE url = ?` / `WHERE url = any(?)`), **NOT Solr**.
  - Both use `$self->c->prefer_ro_sql` (read-only streaming standby replica if configured, otherwise primary). Thus `/ws/2/url?resource=...` has **near-immediate consistency** after an edit (milliseconds of PostgreSQL streaming replication lag, compared to Solr's asynchronous search index lag).
  - Both normalize input URLs server-side via `URI->new($url)->canonical`.

---

## 7. Audit of `lib/MusicBrainzAPI.js` Discrepancies & Bugs

Audited against [`d:\Documents\git\userscripts\lib\MusicBrainzAPI.js`](../../../../lib/MusicBrainzAPI.js) (`v0.2.12`, lines 86–101, 132–265, 324–332):

| # | Location | Current Behavior | Bug / Discrepancy |
|---|---|---|---|
| 1 | `_parseHeaders` (L86–101) | Splits strictly on `\r\n` (`\u000d\u000a`) and `": "` (`\u003a\u0020`). | Breaks if a userscript manager emits `\n`-only line endings or `key:value` without a space (valid under RFC 9110 §5.5 OWS / HTTP/2). Should split on `/\r?\n/`, find first `:`, and `.trim()` key and value. |
| 2 | `onload` status handling (L200–209) | Only `res.status === 503` is retryable; all `4xx` (`400 <= status < 500`) throw `PermanentError`. | **`429 Too Many Requests` (and `408`) is misclassified as `PermanentError`**: immediately aborts retries AND **permanently caches `null`** in `lookupUrl()` (L374–375). `429` must be treated as retryable alongside `503`. |
| 3 | `X-RateLimit-Reset` clock skew (L186, L192–193) | `rateLimitReset = parseInt(headers['x-ratelimit-reset'], 10) * 1000`, stored directly as `next_available_request_time` and compared to local `Date.now()`. | **Unprotected against client/server clock skew.** If the client clock is ahead of UTC, `waitTime <= 0` (no wait); if behind UTC, the client stalls for the entire skew duration. Must compute delta against response `Date` header (and clamp to a sane upper bound). |
| 4 | `X-RateLimit-Remaining === 0` drops 1s floor (L192–196) | `else if (!isNaN(rateLimitReset) && rateLimitRemaining === 0) { this.next_available_request_time = rateLimitReset; }` | Two flaws: (a) On MB `/ws/2/`, `X-RateLimit-Remaining` is the **global** 2s bucket ([MBH-589](https://tickets.metabrainz.org/browse/MBH-589)), and `X-RateLimit-Reset` can already be in the past; when it is, skipping the `else` branch **eliminates the 1000ms `rate_limit_delay` floor**, firing the next request immediately! (b) Checks `=== 0` instead of `<= 0`. Always enforce `Math.max(responseTime + this.rate_limit_delay, ...)`. |
| 5 | `Retry-After` parsing (L188–191) | `parseInt(headers['retry-after'], 10)` | Fails (`NaN`) on RFC 9110 `HTTP-date` values. Also ignores `Retry-After: 0` (falls through to 1000ms, which is safe, though undocumented). |
| 6 | Double-wait / uncoordinated `Retry-After` + backoff (L190–191 & L259–263) | `onload` sets `next_available_request_time = responseTime + retryAfter * 1000`, then `catch` sleeps `rate_limit_delay * 2^i`, then the next iteration sleeps any remaining `next_available_request_time - now`. | Mixes `Retry-After` pacing and exponential backoff without coordination: for small `Retry-After` (e.g. `1`), backoff shadows it; for large `Retry-After`, it sleeps backoff first and then the rest of `Retry-After`, splitting telemetry between `retryBackoffWaitMs` and `rateLimitWaitMs`. |
| 7 | Concurrency burst in `lookupUrl()` (L136–141 & L324–332) | `urlChunks.map(chunk => this._request(...))` runs all chunks in parallel; `next_available_request_time` is only updated inside `onload`. | When >100 uncached URLs are passed to `lookupUrl()`, all chunks read the same `next_available_request_time` simultaneously and fire concurrently in a burst, immediately violating the 1 req/s per-IP limit and causing `503`s. |
| 8 | No jitter on backoff (L259) | `delay = this.rate_limit_delay * Math.pow(2, i)` | Synchronized retries during `X-RateLimit-Zone: global` overload; adding jitter reduces retry collisions. |

---

## 8. Recommended Client Implementation Guidelines

1. **Always enforce a ≥1000ms per-IP pacing floor** via a serialized queue or pre-dispatch slot reservation (`next_available_request_time` advanced *before* awaiting the network request, not only in `onload`).
2. **Parse headers defensively**: split on `/\r?\n/`, split on first `:`, lowercase key, `.trim()` both key and value.
3. **Parse `Retry-After` per RFC 9110**: support both `delay-seconds` (`/^\d+$/`) and `HTTP-date` (`Date.parse`), using the response `Date` header as `serverNow` to avoid clock skew.
4. **Use `X-RateLimit-Reset` safely (if at all)**: compute `deltaMs = (resetEpochSec * 1000) - serverNowMs`, clamp to e.g. `[0, 60_000]`, check `remaining <= 0`, and **always** take `Math.max(responseTime + rate_limit_delay, responseTime + deltaMs)`.
5. **Treat both `503` and `429` as retryable rate-limit responses** (never `PermanentError`, never cache `null` on `429`/`503`), and add random jitter to exponential backoff when `Retry-After` is absent or `0`.

---

## 9. Primary Sources

- **Official Documentation**: [MusicBrainz API / Rate Limiting](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)
- **MetaBrainz Server Source**:
  - [`lib/MusicBrainz/Server/Controller/WS/2/URL.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Controller/WS/2/URL.pm) (PostgreSQL lookup vs Solr search, `$MAX_RESOURCE_PARAMS = 100`)
  - [`lib/MusicBrainz/Server/Data/URL.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Data/URL.pm) (`get_by_url`, `find_by_urls`)
  - [`lib/MusicBrainz/Server/Data/Role/QueryToList.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Data/Role/QueryToList.pm) (`prefer_ro_sql`)
  - [`lib/MusicBrainz/Server/Controller/Role/CORS.pm`](https://github.com/metabrainz/musicbrainz-server/blob/master/lib/MusicBrainz/Server/Controller/Role/CORS.pm) (`Access-Control-Allow-Origin: *`, no `Access-Control-Expose-Headers`)
- **MetaBrainz JIRA Tickets**:
  - [MBH-589](https://tickets.metabrainz.org/browse/MBH-589) — *MusicBrainz X-RateLimit headers problems* (Open; includes [Robert Kaye's header capture gist](https://gist.githubusercontent.com/mayhem/91ef1abfb3beb66c6fd1e1ec2948f3f5/raw))
  - [MBH-593](https://tickets.metabrainz.org/browse/MBH-593) — *CORS headers not returned for rate limit responses* (Closed 2026-01-26; fixed in `metabrainz/openresty-gateways` PR #16)
  - [MBS-14463](https://tickets.metabrainz.org/browse/MBS-14463) — *Frequent and sporadic 503 errors* (Closed 2026-09-25; Zas post-mortem on gateway & Solr 503s)
  - [PICARD-1681](https://tickets.metabrainz.org/browse/PICARD-1681) — *Handle dynamic rate limit* (Open; Zas confirmation that MB `X-RateLimit-*` headers are unofficial/non-stable)
  - [MBH-192](https://tickets.metabrainz.org/browse/MBH-192) — *Bad User-Agent, v2* (Closed; UA -> IP -> global check order)
- **MetaBrainz Community Discourse**:
  - [Topic #259737: What do the X-RateLimit headers mean and how should they be used?](https://community.metabrainz.org/t/what-do-the-x-ratelimit-headers-mean-and-how-should-they-be-used/259737)
- **Other MetaBrainz Repositories**:
  - [`metabrainz/brainzutils-python/brainzutils/ratelimit.py`](https://github.com/metabrainz/brainzutils-python/blob/master/brainzutils/ratelimit.py) (ListenBrainz/AcousticBrainz 429 rate limiter contrast)
  - [`metabrainz/ratelimit-server`](https://github.com/metabrainz/ratelimit-server) (legacy UDP rate limiter)
  - [`metabrainz/picard/picard/webservice/ratecontrol.py`](https://github.com/metabrainz/picard/blob/master/picard/webservice/ratecontrol.py) (official client pacing implementation)
- **HTTP Specification**:
  - [RFC 9110 §10.2.3 (`Retry-After`)](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3) & [§5.5 (`Field Values` / OWS)](https://www.rfc-editor.org/rfc/rfc9110#section-5.5)
