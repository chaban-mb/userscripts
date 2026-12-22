#!/usr/bin/env node

/**
 * tools/dev_server.js
 *
 * Local HTTP development server for Violentmonkey's native "Track external edits" workflow.
 * Serves userscripts from src/ in-place with on-the-fly development tagging:
 *   - Preserves @name identically so Violentmonkey updates installed scripts in-place
 *   - Injects git branch and short commit hash into @version (e.g. 1.28.0-dev.branch.hash or 1.28.0-dev.hash on dev)
 *   - Preserves original @updateURL and @downloadURL so scripts can cleanly update to stable upstream releases
 *   - Inlines local ../lib/*.js @require dependencies on-the-fly so scripts work across Violentmonkey Sync and reload on lib edits
 *   - Serves raw libraries from /lib/ when --no-inline or ?raw=1 is used
 *
 * Usage:
 *   node tools/dev_server.js                  # Start server on default port 8080
 *   node tools/dev_server.js --port 3000      # Custom port (also supports --port=3000)
 *   node tools/dev_server.js --no-inline      # Keep relative ../lib/ @require directives instead of inlining
 *   node tools/dev_server.js --no-tag         # Serve scripts without injecting dev metadata
 *   node tools/dev_server.js --changed        # Default dashboard to show only git-changed scripts
 *   node tools/dev_server.js --stop           # Stop any running dev server on the target port and exit
 *   node tools/dev_server.js --help           # Show CLI usage and tracking instructions
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function parseCliArgs(argv, env = process.env) {
  let portRaw = env.PORT || '8080';
  let host = env.HOST || '127.0.0.1';
  let root = null;
  let noTag = false;
  let noInline = false;
  let changedOnly = false;
  let killOccupant = false;
  let stopServer = false;
  let findPort = false;
  let help = false;
  let error = null;

  const readValue = (idx, eqValue, flagName) => {
    if (eqValue !== null) {
      if (eqValue === '') {
        error = `Missing value for ${flagName}`;
        return { value: null, consumeNext: false };
      }
      return { value: eqValue, consumeNext: false };
    }
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith('-')) {
      error = `Missing value for ${flagName}`;
      return { value: null, consumeNext: false };
    }
    return { value: next, consumeNext: true };
  };

  for (let i = 0; i < argv.length && !error; i++) {
    const token = argv[i];
    const eqIdx = token.indexOf('=');
    const flag = eqIdx !== -1 ? token.slice(0, eqIdx) : token;
    const eqValue = eqIdx !== -1 ? token.slice(eqIdx + 1) : null;

    if (flag === '--port' || flag === '-p') {
      const { value, consumeNext } = readValue(i, eqValue, flag);
      if (consumeNext) i++;
      if (value !== null) portRaw = value;
    } else if (flag === '--host') {
      const { value, consumeNext } = readValue(i, eqValue, flag);
      if (consumeNext) i++;
      if (value !== null) host = value;
    } else if (flag === '--root') {
      const { value, consumeNext } = readValue(i, eqValue, flag);
      if (consumeNext) i++;
      if (value !== null) root = value;
    } else if (flag === '--no-tag') {
      noTag = true;
    } else if (flag === '--no-inline') {
      noInline = true;
    } else if (flag === '--changed') {
      changedOnly = true;
    } else if (flag === '--kill' || flag === '--force') {
      killOccupant = true;
    } else if (flag === '--stop') {
      stopServer = true;
    } else if (flag === '--find-port') {
      findPort = true;
    } else if (flag === '--help' || flag === '-h') {
      help = true;
    }
  }

  let port = NaN;
  if (!error) {
    if (!/^\d+$/.test(String(portRaw).trim())) {
      error = `Invalid port "${portRaw}". Expected an integer between 1 and 65535.`;
    } else {
      port = parseInt(String(portRaw).trim(), 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        error = `Invalid port "${portRaw}". Expected an integer between 1 and 65535.`;
      }
    }
  }

  return {
    port,
    host,
    root,
    noTag,
    noInline,
    changedOnly,
    killOccupant,
    stopServer,
    findPort,
    help,
    error,
  };
}

const CLI = parseCliArgs(process.argv.slice(2));

if (require.main === module && CLI.help) {
  console.log(`
Violentmonkey Local Development Server
======================================

Serves userscripts from src/ for Violentmonkey's native "Track external edits" workflow.
Allows instant live reloading on local file saves without manual copy-pasting.

The server preserves @name identically for in-place tracking and tags @version with
the git branch and commit hash (e.g. 2.8.1-dev.branch.hash or 2.8.1-dev.hash on dev)
for exact build identification without duplicate script execution.

USAGE:
  node tools/dev_server.js [options]

OPTIONS:
  --port, -p <number> Server port (default: 8080, or process.env.PORT)
  --host <ip>         Server host (default: 127.0.0.1, or process.env.HOST)
  --root <dir>        Override repository root directory
  --no-inline         Keep relative ../lib/*.js @require directives instead of inlining them
  --no-tag            Serve raw script without injecting dev metadata
  --changed           Default dashboard to show only git-changed scripts
  --kill, --force     Terminate any existing process occupying the port before starting
  --stop              Terminate any existing process occupying the port and exit
  --find-port         Automatically select the next available port if requested port is in use
  --help, -h          Show this help screen and exit

HOW TO TRACK SCRIPTS IN VIOLENTMONKEY:
  1. Start the dev server:
       node tools/dev_server.js

  2. Open the dashboard in Chromium/Chrome/Brave:
       http://localhost:8080/

  3. Click "Track in Violentmonkey" for the script you are developing.

  4. In the Violentmonkey installation tab that opens:
       - Check "[x] Track external edits".
       - Check "[x] Reload tab" so active target websites reload on save.
       - Keep the installer/editor tab open (Violentmonkey polls while active).

  5. Edit and save the script in your editor (src/*.user.js):
       Violentmonkey polls local ETags and automatically updates the active page!
`);
  process.exit(0);
}

if (require.main === module && CLI.error) {
  console.error(`\x1b[31m[DevServer Error]\x1b[0m ${CLI.error}`);
  process.exit(1);
}

const PORT = Number.isInteger(CLI.port) ? CLI.port : 8080;
const HOST = CLI.host;
const NO_TAG = CLI.noTag;
const NO_INLINE = CLI.noInline;
const CHANGED_ONLY = CLI.changedOnly;
const KILL_OCCUPANT = CLI.killOccupant;
const STOP_SERVER = CLI.stopServer;
const FIND_PORT = CLI.findPort;

let currentPort = PORT;
const MAX_FALLBACK_PORT = PORT + 20;

function parseNetstatListeningPid(netstatOut, port) {
  if (!netstatOut) return null;
  const localPortRe = new RegExp(`:${port}$`);
  for (const line of String(netstatOut).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5) continue;
    const [proto, localAddr, , state, pidStr] = parts;
    if (!/^TCP/i.test(proto) || state.toUpperCase() !== 'LISTENING') continue;
    if (!localPortRe.test(localAddr)) continue;
    const pid = parseInt(pidStr, 10);
    if (!isNaN(pid) && pid > 0) {
      return pid;
    }
  }
  return null;
}

function getPortOccupant(port) {
  try {
    if (process.platform === 'win32') {
      const cmd = `powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue; \\"$($c.OwningProcess):$($p.ProcessName)\\" }"`;
      const out = execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 3000 }).trim();
      if (out && out.includes(':')) {
        const [pidStr, name] = out.split(':');
        const pid = parseInt(pidStr, 10);
        if (!isNaN(pid) && pid > 0) {
          return { pid, name: name ? `${name}.exe` : 'Unknown' };
        }
      }
      const netstatOut = execSync('netstat -ano -p tcp', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 2500 });
      const pid = parseNetstatListeningPid(netstatOut, port);
      if (pid) {
        return { pid, name: 'Unknown' };
      }
    } else {
      const pidStr = execSync(`lsof -i :${port} -sTCP:LISTEN -t`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 2500 }).trim();
      const pid = parseInt(pidStr.split('\n')[0], 10);
      if (!isNaN(pid) && pid > 0) {
        let name = 'Unknown';
        try {
          name = execSync(`ps -p ${pid} -o comm=`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 1000 }).trim();
        } catch {}
        return { pid, name };
      }
    }
  } catch {}
  return null;
}

function killProcess(pid) {
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /F /PID ${pid}`, { stdio: ['pipe', 'pipe', 'ignore'], timeout: 3000 });
    } else {
      process.kill(pid, 'SIGKILL');
    }
    return true;
  } catch {
    return false;
  }
}

function stopServerOnPort(port) {
  const occupant = getPortOccupant(port);
  if (occupant && occupant.pid !== process.pid) {
    console.log(`\x1b[33m[DevServer]\x1b[0m Stopping \x1b[36m${occupant.name}\x1b[0m (PID: \x1b[36m${occupant.pid}\x1b[0m) on port ${port}...`);
    killProcess(occupant.pid);
  } else {
    console.log(`\x1b[33m[DevServer]\x1b[0m No server running on port ${port}.`);
  }
  process.exit(0);
}

if (require.main === module && STOP_SERVER) {
  stopServerOnPort(PORT);
}

function preparePort(port) {
  if (KILL_OCCUPANT) {
    const occupant = getPortOccupant(port);
    if (occupant && occupant.pid !== process.pid) {
      console.log(`\x1b[33m[DevServer]\x1b[0m Terminating conflicting process \x1b[36m${occupant.name}\x1b[0m (PID: \x1b[36m${occupant.pid}\x1b[0m) on port ${port}...`);
      killProcess(occupant.pid);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    }
  }
}

const REPO_ROOT = path.resolve(CLI.root || path.resolve(__dirname, '..'));
const SRC_DIR = path.join(REPO_ROOT, 'src');
const LIB_DIR = path.join(REPO_ROOT, 'lib');

const GIT_INFO_TTL_MS = 1500;
const RELEASED_FILES_TTL_MS = 5000;
let gitInfoCache = { expiresAt: 0, value: null };
let releasedFilesCache = { expiresAt: 0, value: null };

function getGitInfo(options = {}) {
  const now = Date.now();
  if (!options.bypassCache && gitInfoCache.value && now < gitInfoCache.expiresAt) {
    return gitInfoCache.value;
  }
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8' })
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-');
    const hash = execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'ignore'], encoding: 'utf8' })
      .trim();
    const info = { branch, hash };
    gitInfoCache = { expiresAt: now + GIT_INFO_TTL_MS, value: info };
    return info;
  } catch {
    return { branch: 'local', hash: 'draft' };
  }
}

function unquoteGitPath(p) {
  const trimmed = p.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return trimmed;
}

function getReleasedScriptFiles(options = {}) {
  const now = Date.now();
  if (!options.bypassCache && releasedFilesCache.expiresAt > now) {
    return releasedFilesCache.value;
  }
  const refs = ['main', 'origin/main', 'origin/dist', 'dist'];
  for (const ref of refs) {
    try {
      const out = execSync(`git ls-tree -r --name-only ${ref} -- src/`, {
        cwd: REPO_ROOT,
        stdio: ['pipe', 'pipe', 'ignore'],
        encoding: 'utf8',
      });
      const files = new Set();
      for (const line of out.split(/\r?\n/)) {
        const cleaned = unquoteGitPath(line).replace(/\\/g, '/');
        if (cleaned.endsWith('.user.js')) {
          files.add(path.posix.basename(cleaned));
        }
      }
      releasedFilesCache = { expiresAt: now + RELEASED_FILES_TTL_MS, value: files };
      return files;
    } catch {}
  }
  releasedFilesCache = { expiresAt: now + RELEASED_FILES_TTL_MS, value: null };
  return null;
}

function listUserscriptFiles() {
  return fs.readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.user.js'))
    .sort((a, b) => a.localeCompare(b));
}

function createMemoizedScriptReader(baseReader = (f) => fs.readFileSync(path.join(SRC_DIR, f), 'utf8')) {
  const cache = new Map();
  return (file) => {
    if (!cache.has(file)) {
      cache.set(file, baseReader(file));
    }
    return cache.get(file);
  };
}

function parsePorcelainPaths(porcelainOutput) {
  if (!porcelainOutput) return [];
  const paths = [];
  for (const line of porcelainOutput.split(/\r?\n/)) {
    if (!line || line.length < 4) continue;
    let rawPath = line.slice(3).trim();
    const arrowIdx = rawPath.indexOf(' -> ');
    if (arrowIdx !== -1) {
      rawPath = rawPath.slice(arrowIdx + 4);
    }
    const normalized = unquoteGitPath(rawPath).replace(/\\/g, '/');
    if (normalized) paths.push(normalized);
  }
  return paths;
}

function resolveBaseRef(branch) {
  if (branch === 'main') return null;
  if (branch === 'dev') return 'main';
  return 'dev';
}

function getGitChangedPaths(branch) {
  const changed = new Set();
  const baseRef = resolveBaseRef(branch);
  try {
    const porcelain = execSync('git status --porcelain', {
      cwd: REPO_ROOT,
      stdio: ['pipe', 'pipe', 'ignore'],
      encoding: 'utf8',
    });
    for (const p of parsePorcelainPaths(porcelain)) {
      changed.add(p);
    }
  } catch {}
  if (baseRef) {
    try {
      const diffOut = execSync(`git diff --name-only ${baseRef}...HEAD`, {
        cwd: REPO_ROOT,
        stdio: ['pipe', 'pipe', 'ignore'],
        encoding: 'utf8',
      });
      for (const line of diffOut.split(/\r?\n/)) {
        const p = unquoteGitPath(line).replace(/\\/g, '/');
        if (p) changed.add(p);
      }
    } catch {}
  }
  return { baseRef, paths: [...changed] };
}

const LOCAL_REQUIRE_RE = /^[ \t]*\/\/[ \t]*@require[ \t]+(?:\.\.\/)?lib\/([^\s?#]+)(?:[?#][^\s]*)?[ \t]*(?:\r?\n)?/gm;
const USERSCRIPT_HEADER_RE = /\/\/[ \t]*==UserScript==[\s\S]*?\/\/[ \t]*==\/UserScript==\s*/;
const CLOSURE_START_RE = /(\(\s*function\s*\([^)]*\)\s*\{|\(\s*\(\)\s*=>\s*\{)/;
const FIRST_PARTY_REPO_URL_RE = /^https?:\/\/(?:raw\.githubusercontent\.com\/chaban-mb\/userscripts\/|github\.com\/chaban-mb\/userscripts\/raw\/)/i;

function extractUserscriptHeader(scriptText) {
  const match = String(scriptText).match(USERSCRIPT_HEADER_RE);
  return match ? match[0] : '';
}

function resolveChangedScripts(changedPaths, files, readScript) {
  const changedSet = new Set(changedPaths.map((p) => p.replace(/\\/g, '/')));
  const changedLibs = [...changedSet]
    .filter((p) => p.startsWith('lib/') && p.endsWith('.js'))
    .map((p) => path.posix.basename(p));

  const result = new Map();
  const addReason = (file, reason) => {
    if (!result.has(file)) result.set(file, []);
    const reasons = result.get(file);
    if (!reasons.includes(reason)) reasons.push(reason);
  };

  for (const file of files) {
    if (changedSet.has(`src/${file}`)) {
      addReason(file, 'modified');
    }
    if (changedLibs.length > 0) {
      const header = extractUserscriptHeader(readScript(file));
      if (!header) continue;
      const requireMatches = header.matchAll(/^\/\/\s*@require\s+(.+)$/gm);
      for (const m of requireMatches) {
        const cleanReqUrl = m[1].trim().split(/[?#]/)[0];
        const isLocalOrFirstParty =
          cleanReqUrl.startsWith('../lib/') ||
          cleanReqUrl.startsWith('./lib/') ||
          cleanReqUrl.startsWith('lib/') ||
          FIRST_PARTY_REPO_URL_RE.test(cleanReqUrl);
        if (!isLocalOrFirstParty) continue;
        for (const libName of changedLibs) {
          if (cleanReqUrl.endsWith(`/lib/${libName}`) || cleanReqUrl === `lib/${libName}`) {
            addReason(file, `lib:${libName}`);
          }
        }
      }
    }
  }
  return result;
}

function buildScriptEntries(
  files,
  reqHost,
  branch,
  hash,
  changedMap,
  readScript = (f) => fs.readFileSync(path.join(SRC_DIR, f), 'utf8'),
  options = {}
) {
  const noTag = options.noTag ?? NO_TAG;
  const releasedFiles = options.releasedFiles;

  return files.map((file) => {
    const raw = readScript(file);
    const header = extractUserscriptHeader(raw) || raw;
    const nameMatch = header.match(/\/\/\s*@name\s+(.+)/);
    const verMatch = header.match(/\/\/\s*@version\s+(\S+)/);
    const scriptName = nameMatch ? nameMatch[1].trim() : file;
    const version = verMatch ? verMatch[1].trim() : '?';
    const devVersion = formatDevVersion(version, branch, hash);
    const displayVersion = noTag ? version : devVersion;
    const url = `http://${reqHost}/${encodeURIComponent(file)}`;
    const isReleased = releasedFiles instanceof Set ? releasedFiles.has(file) : true;
    const restoreUrl = isReleased
      ? `https://raw.githubusercontent.com/chaban-mb/userscripts/dist/src/${encodeURIComponent(file)}`
      : null;
    const reasons = changedMap.get(file) || [];
    return {
      file,
      name: scriptName,
      version,
      devVersion,
      displayVersion,
      changed: reasons.length > 0,
      reasons,
      url,
      restoreUrl,
    };
  });
}

function extractLocalLibNames(scriptText) {
  const libs = [];
  const seen = new Set();
  for (const match of String(scriptText).matchAll(new RegExp(LOCAL_REQUIRE_RE.source, 'gm'))) {
    const filename = match[1].trim();
    if (filename && !seen.has(filename)) {
      seen.add(filename);
      libs.push(filename);
    }
  }
  return libs;
}

function cleanLibContent(libText) {
  return String(libText).replace(USERSCRIPT_HEADER_RE, '').trim();
}

function inlineLocalLibs(scriptText, options = {}) {
  const libDir = options.libDir || LIB_DIR;
  const readLib = options.readLib || ((filename) => {
    const fullPath = path.join(libDir, filename);
    return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : null;
  });

  const inlinedLibs = [];
  const libBlocks = [];
  const rawLibs = extractLocalLibNames(scriptText);

  for (const libFilename of rawLibs) {
    const rawLibText = readLib(libFilename);
    if (rawLibText == null) {
      console.warn(`[DevServer] Warning: Library file not found: lib/${libFilename}`);
      continue;
    }
    const cleaned = cleanLibContent(rawLibText);
    libBlocks.push(`    // --- Inlined Library: lib/${libFilename} ---\n${cleaned}\n    // --- End Inlined Library ---`);
    inlinedLibs.push(libFilename);
  }

  let transformed = String(scriptText).replace(new RegExp(LOCAL_REQUIRE_RE.source, 'gm'), '');
  transformed = transformed.replace(/(\r?\n){3,}/g, '\n\n');

  if (libBlocks.length > 0) {
    const combinedLibCode = libBlocks.join('\n\n');
    const closureMatch = CLOSURE_START_RE.exec(transformed);
    if (closureMatch) {
      const idx = closureMatch.index + closureMatch[0].length;
      const strictMatch = transformed.slice(idx).match(/^\s*('use strict'|"use strict");?/);
      const insertPos = strictMatch ? idx + strictMatch[0].length : idx;
      transformed = `${transformed.slice(0, insertPos)}\n\n${combinedLibCode}\n${transformed.slice(insertPos)}`;
    } else {
      const headerEnd = transformed.indexOf('// ==/UserScript==');
      if (headerEnd !== -1) {
        const lineEnd = transformed.indexOf('\n', headerEnd);
        if (lineEnd !== -1) {
          transformed = `${transformed.slice(0, lineEnd + 1)}\n${combinedLibCode}\n\n${transformed.slice(lineEnd + 1)}`;
        } else {
          transformed = `${transformed}\n\n${combinedLibCode}`;
        }
      } else {
        transformed = `${combinedLibCode}\n\n${transformed}`;
      }
    }
  }

  return { code: transformed, inlinedLibs };
}

function computeScriptEtag(scriptMtimeMs, rawCode, options = {}) {
  const branch = options.branch || 'local';
  const hash = options.hash || 'draft';
  const noTag = options.noTag ?? NO_TAG;
  const inlineLibs = options.inlineLibs ?? !NO_INLINE;
  const libDir = options.libDir || LIB_DIR;
  const getLibMtimeMs = options.getLibMtimeMs || ((filename) => {
    const fullPath = path.join(libDir, filename);
    return fs.existsSync(fullPath) ? fs.statSync(fullPath).mtimeMs : 0;
  });

  const base = `${Number(scriptMtimeMs).toString(36)}-${hash}-${branch}-${noTag ? 'notag' : 'tag'}-${inlineLibs ? 'inline' : 'raw'}`;
  if (!inlineLibs) return `"${base}"`;

  const libNames = extractLocalLibNames(rawCode);
  if (libNames.length === 0) return `"${base}"`;

  const libStamps = libNames.map((name) => `${name}:${Number(getLibMtimeMs(name) || 0).toString(36)}`).join(',');
  return `"${base}-${libStamps}"`;
}

function formatDevVersion(version, branch, hash) {
  const cleanVer = version.split('-dev')[0].split('+dev')[0];
  const hasBranch = branch && branch !== 'dev' && branch !== 'HEAD';
  const devTag = hasBranch ? `${branch}.${hash}` : hash;
  return `${cleanVer}-dev.${devTag}`;
}

function transformUserscript(rawCode, options = {}) {
  const noTag = options.noTag ?? NO_TAG;
  const inlineLibs = options.inlineLibs ?? !NO_INLINE;
  let code = rawCode;

  if (!noTag) {
    const { branch, hash } = options.gitInfo || getGitInfo();
    code = code.replace(/^(\/\/\s*@version\s+)(\S+)$/m, (match, prefix, ver) => {
      return `${prefix}${formatDevVersion(ver, branch, hash)}`;
    });
  }

  if (inlineLibs) {
    code = inlineLocalLibs(code, options).code;
  }

  return code;
}

function parseRequestUrl(rawUrl, hostHeader) {
  try {
    const parsedUrl = new URL(rawUrl, `http://${hostHeader}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);
    return { ok: true, parsedUrl, pathname };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderScriptCard(entry) {
  const searchTokens = [entry.name, entry.file, ...entry.reasons].join(' ').toLowerCase();
  const restoreLink = entry.restoreUrl
    ? `<a class="restore-link" href="${escapeHtml(entry.restoreUrl)}" target="_blank" rel="noopener noreferrer">Restore release &#8599;</a>`
    : '';
  const badgesHtml = entry.reasons.length > 0
    ? `<div class="badge-list">${entry.reasons.map((r) => {
        const cls = r.startsWith('lib:') ? 'badge badge-lib' : 'badge badge-modified';
        return `<span class="${cls}">${escapeHtml(r)}</span>`;
      }).join('')}</div>`
    : '';

  return `<article class="script-card${entry.changed ? ' is-changed' : ''}" data-changed="${entry.changed ? '1' : '0'}" data-search="${escapeHtml(searchTokens)}">
          <div class="script-info">
            <div class="script-title">${escapeHtml(entry.name)}</div>
            <div class="script-meta">
              <span class="version">v${escapeHtml(entry.displayVersion)}</span>
              <code>${escapeHtml(entry.file)}</code>
              ${restoreLink}
            </div>
            ${badgesHtml}
          </div>
          <a class="track-btn" href="${escapeHtml(entry.url)}">Track in Violentmonkey &rarr;</a>
        </article>`;
}

function renderDashboard(reqHost, port = currentPort, options = {}) {
  const files = options.files ?? listUserscriptFiles();
  const readScript = createMemoizedScriptReader(options.readScript);
  const { branch, hash } = options.gitInfo || getGitInfo();
  const changedOnly = options.changedOnly ?? CHANGED_ONLY;
  const noTag = options.noTag ?? NO_TAG;
  const noInline = options.noInline ?? NO_INLINE;

  let baseRef = options.baseRef;
  let changedMap = options.changedMap;
  if (!changedMap || baseRef === undefined) {
    const gitChanges = getGitChangedPaths(branch);
    if (baseRef === undefined) baseRef = gitChanges.baseRef;
    if (!changedMap) changedMap = resolveChangedScripts(gitChanges.paths, files, readScript);
  }

  const releasedFiles = options.releasedFiles !== undefined ? options.releasedFiles : getReleasedScriptFiles();
  const entries = buildScriptEntries(files, reqHost, branch, hash, changedMap, readScript, {
    noTag,
    releasedFiles,
  });
  const changedEntries = entries.filter((e) => e.changed);
  const otherEntries = entries.filter((e) => !e.changed);

  const metaItems = [
    `<span class="meta-item">Branch <code>${escapeHtml(branch)}</code></span>`,
    `<span class="meta-item">Commit <code>${escapeHtml(hash)}</code></span>`,
  ];
  if (baseRef) {
    metaItems.push(`<span class="meta-item">Diff <code>vs ${escapeHtml(baseRef)}</code></span>`);
  }
  metaItems.push(`<span class="meta-item">Port <code>${escapeHtml(port)}</code></span>`);
  if (noTag) {
    metaItems.push(`<span class="meta-item">Mode <code>--no-tag</code></span>`);
  }
  if (noInline) {
    metaItems.push(`<span class="meta-item">Mode <code>--no-inline</code></span>`);
  }

  const hintStep4 = noInline
    ? `Edit and save the userscript (or any required <code>lib/*.js</code>) locally. Relative <code>../lib/</code> requires are served from <code>/lib/</code> (<code>--no-inline</code> enabled).`
    : `Edit and save the userscript (or any required <code>lib/*.js</code>) locally. Local <code>../lib/</code> dependencies are inlined on the fly and live-reload automatically.`;

  let listMarkup = '';
  if (changedOnly) {
    if (changedEntries.length === 0) {
      listMarkup = `
        <section class="section" data-section="changed">
          <h2 class="section-heading">Changed Scripts <span class="count-pill" data-count="changed">0</span></h2>
          <div class="empty-state">
            No changed userscripts detected. <a href="/?changed=0">Show all ${entries.length} scripts &rarr;</a>
          </div>
        </section>`;
    } else {
      listMarkup = `
        <section class="section" data-section="changed">
          <h2 class="section-heading">Changed Scripts <span class="count-pill" data-count="changed">${changedEntries.length}</span></h2>
          <div class="script-list">${changedEntries.map(renderScriptCard).join('\n')}</div>
        </section>`;
    }
  } else if (changedEntries.length > 0) {
    listMarkup = `
      <section class="section" data-section="changed">
        <h2 class="section-heading">Changed Scripts <span class="count-pill" data-count="changed">${changedEntries.length}</span></h2>
        <div class="script-list">${changedEntries.map(renderScriptCard).join('\n')}</div>
      </section>
      <section class="section" data-section="other">
        <h2 class="section-heading">Other Scripts <span class="count-pill" data-count="other">${otherEntries.length}</span></h2>
        <div class="script-list">${otherEntries.map(renderScriptCard).join('\n')}</div>
      </section>`;
  } else {
    listMarkup = `
      <section class="section" data-section="other">
        <h2 class="section-heading">Available Userscripts <span class="count-pill" data-count="other">${entries.length}</span></h2>
        <div class="script-list">${entries.map(renderScriptCard).join('\n')}</div>
      </section>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>Violentmonkey Dev Server</title>
  <style>
    :root {
      color-scheme: light dark;

      --bg-page: light-dark(#f6f8fa, #0d1117);
      --bg-surface: light-dark(#ffffff, #161b22);
      --bg-subtle: light-dark(#f0f3f6, #21262d);
      --bg-inset: light-dark(#eef1f4, #0d1117);

      --text-primary: light-dark(#1f2328, #e6edf3);
      --text-secondary: light-dark(#59636e, #9198a1);
      --text-link: light-dark(#0969da, #58a6ff);

      --border-default: light-dark(#d1d9e0, #30363d);
      --border-muted: light-dark(#e1e6eb, #262c36);

      --accent-ring: light-dark(#0969da, #58a6ff);

      --cta-bg: light-dark(#1f883d, #238636);
      --cta-bg-hover: light-dark(#1a7f37, #2ea043);
      --cta-fg: #ffffff;

      --changed-border: light-dark(#d4a72c, #d29922);
      --changed-bg: light-dark(#fff8c5, #34290f);
      --changed-fg: light-dark(#7d4e00, #e3b341);
      --changed-pill-border: light-dark(#d4a72c, #9e6a03);

      --lib-bg: light-dark(#ddf4ff, #112a45);
      --lib-fg: light-dark(#0550ae, #79c0ff);
      --lib-border: light-dark(#b6e3ff, #1f6feb66);

      --shadow-card: light-dark(0 1px 2px rgba(31, 35, 40, 0.04), 0 1px 2px rgba(0, 0, 0, 0.3));
    }

    *, *::before, *::after { box-sizing: border-box; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
      background: var(--bg-page);
      color: var(--text-primary);
      margin: 0;
      padding: 28px 20px 48px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    a { color: var(--text-link); }

    a:focus-visible,
    summary:focus-visible,
    input:focus-visible {
      outline: 2px solid var(--accent-ring);
      outline-offset: 2px;
    }

    code {
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
      font-size: 0.85em;
      background: var(--bg-inset);
      border: 1px solid var(--border-muted);
      border-radius: 4px;
      padding: 1px 5px;
      color: var(--text-primary);
    }

    .container { max-width: 900px; margin: 0 auto; }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }

    .title-group h1 {
      margin: 0 0 8px;
      font-size: 22px;
      font-weight: 600;
      letter-spacing: -0.015em;
      line-height: 1.25;
    }

    .meta-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 12px;
      font-size: 13px;
      color: var(--text-secondary);
    }

    .meta-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }

    .segmented {
      display: inline-flex;
      gap: 4px;
      padding: 3px;
      background: var(--bg-subtle);
      border: 1px solid var(--border-default);
      border-radius: 8px;
      flex-shrink: 0;
    }

    .segmented a {
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 500;
      padding: 5px 11px;
      border-radius: 6px;
      text-decoration: none;
      white-space: nowrap;
      line-height: 1.3;
    }

    .segmented a:hover { color: var(--text-primary); }

    .segmented a.active {
      background: var(--bg-surface);
      color: var(--text-primary);
      border-color: var(--border-default);
      box-shadow: var(--shadow-card);
    }

    details.hint {
      background: var(--bg-surface);
      border: 1px solid var(--border-default);
      border-radius: 8px;
      margin-bottom: 16px;
      font-size: 13px;
      color: var(--text-secondary);
    }

    details.hint summary {
      cursor: pointer;
      padding: 9px 14px;
      font-weight: 500;
      color: var(--text-primary);
      list-style: none;
      display: flex;
      align-items: center;
      gap: 8px;
      user-select: none;
    }

    details.hint summary::-webkit-details-marker { display: none; }

    details.hint summary::before {
      content: "\\25B8";
      font-size: 11px;
      color: var(--text-secondary);
      transition: transform 0.15s ease;
    }

    details.hint[open] summary::before { transform: rotate(90deg); }
    details.hint[open] summary { border-bottom: 1px solid var(--border-muted); }

    .hint-body { padding: 12px 16px 14px; line-height: 1.55; }
    .hint-body ol { margin: 0; padding-left: 20px; }
    .hint-body li + li { margin-top: 4px; }

    .toolbar {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
    }

    .search-input {
      flex: 1;
      min-width: 0;
      appearance: none;
      font-family: inherit;
      font-size: 13.5px;
      color: var(--text-primary);
      background: var(--bg-surface);
      border: 1px solid var(--border-default);
      border-radius: 6px;
      padding: 7px 12px;
      line-height: 1.4;
    }

    .search-input::placeholder { color: var(--text-secondary); }

    .search-count {
      font-size: 12.5px;
      color: var(--text-secondary);
      white-space: nowrap;
    }

    .search-count:empty { display: none; }

    .section { margin-bottom: 24px; }
    .section[hidden] { display: none; }

    .section-heading {
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 600;
      color: var(--text-secondary);
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .count-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      padding: 0 6px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      background: var(--bg-subtle);
      color: var(--text-primary);
      border: 1px solid var(--border-muted);
    }

    .script-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .script-card {
      background: var(--bg-surface);
      border: 1px solid var(--border-default);
      border-radius: 8px;
      padding: 14px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      box-shadow: var(--shadow-card);
    }

    .script-card.is-changed {
      border-left: 3px solid var(--changed-border);
      padding-left: 16px;
    }

    .script-card[hidden] { display: none; }

    .script-info {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .script-title {
      font-size: 15px;
      font-weight: 600;
      color: var(--text-primary);
      line-height: 1.35;
      overflow-wrap: anywhere;
    }

    .script-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
      font-size: 12.5px;
      color: var(--text-secondary);
    }

    .script-meta .version {
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
      font-size: 12px;
      color: var(--text-primary);
    }

    .script-meta .restore-link {
      color: var(--text-secondary);
      text-decoration: none;
      border-bottom: 1px dotted var(--border-default);
      white-space: nowrap;
    }

    .script-meta .restore-link:hover {
      color: var(--text-link);
      border-bottom-color: var(--text-link);
    }

    .badge-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 2px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      white-space: nowrap;
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.3;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid transparent;
    }

    .badge-modified {
      background: var(--changed-bg);
      color: var(--changed-fg);
      border-color: var(--changed-pill-border);
    }

    .badge-lib {
      font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
      font-size: 11px;
      background: var(--lib-bg);
      color: var(--lib-fg);
      border-color: var(--lib-border);
    }

    .track-btn {
      flex-shrink: 0;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--cta-bg);
      color: var(--cta-fg);
      text-decoration: none;
      font-size: 13px;
      font-weight: 600;
      padding: 8px 14px;
      border-radius: 6px;
      border: 1px solid rgba(27, 31, 36, 0.12);
      transition: background-color 0.12s ease;
    }

    .track-btn:hover { background: var(--cta-bg-hover); }

    .empty-state {
      background: var(--bg-surface);
      border: 1px dashed var(--border-default);
      border-radius: 8px;
      padding: 24px 20px;
      text-align: center;
      font-size: 13.5px;
      color: var(--text-secondary);
    }

    .empty-state[hidden] { display: none; }

    @media (max-width: 640px) {
      body { padding: 18px 14px 36px; }

      .script-card {
        flex-direction: column;
        align-items: stretch;
        gap: 12px;
        padding: 14px;
      }

      .script-card.is-changed { padding-left: 12px; }
      .track-btn { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="header">
      <div class="title-group">
        <h1>Violentmonkey Dev Server</h1>
        <div class="meta-strip">
          ${metaItems.join('\n          ')}
        </div>
      </div>

      <nav class="segmented" aria-label="Script filter">
        <a href="/?changed=1" class="${changedOnly ? 'active' : ''}">Changed (${changedEntries.length})</a>
        <a href="/?changed=0" class="${!changedOnly ? 'active' : ''}">All (${entries.length})</a>
      </nav>
    </header>

    <details class="hint">
      <summary>How Violentmonkey live tracking works</summary>
      <div class="hint-body">
        <ol>
          <li>Click <strong>Track in Violentmonkey &rarr;</strong> on the script you want to edit.</li>
          <li>In the Violentmonkey installer tab, enable <code>Track external edits</code> and <code>Reload tab</code>.</li>
          <li>Keep the installer/editor tab open &mdash; Violentmonkey polls this server using HTTP 304 ETags.</li>
          <li>${hintStep4}</li>
        </ol>
      </div>
    </details>

    <div class="toolbar">
      <input id="search" class="search-input" type="search" placeholder="Filter scripts by name, filename, or lib&hellip;" aria-label="Filter scripts by name, filename, or lib">
      <span id="search-count" class="search-count" aria-live="polite"></span>
    </div>

    ${listMarkup}

    <div id="search-empty" class="empty-state" hidden>
      No scripts match your filter.
    </div>
  </div>

  <script>
    (function () {
      const searchInput = document.getElementById('search');
      const searchCount = document.getElementById('search-count');
      const emptyState = document.getElementById('search-empty');
      const sections = Array.from(document.querySelectorAll('.section[data-section]'));
      if (!searchInput) return;

      function applyFilter() {
        const q = searchInput.value.trim().toLowerCase();
        let totalVisible = 0;

        for (const section of sections) {
          const cards = Array.from(section.querySelectorAll('.script-card'));
          if (cards.length === 0) {
            section.hidden = Boolean(q);
            continue;
          }
          let visibleInSection = 0;
          for (const card of cards) {
            const match = !q || (card.dataset.search || '').includes(q);
            card.hidden = !match;
            if (match) visibleInSection++;
          }
          const pill = section.querySelector('[data-count]');
          if (pill) pill.textContent = String(visibleInSection);
          section.hidden = Boolean(q) && visibleInSection === 0;
          totalVisible += visibleInSection;
        }

        if (searchCount) {
          searchCount.textContent = q ? totalVisible + (totalVisible === 1 ? ' match' : ' matches') : '';
        }
        if (emptyState) {
          emptyState.hidden = !q || totalVisible > 0;
        }
      }

      searchInput.addEventListener('input', applyFilter);
    })();
  </script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const hostHeader = req.headers.host || `${HOST}:${currentPort}`;
  const parsed = parseRequestUrl(req.url, hostHeader);
  if (!parsed.ok) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const { parsedUrl, pathname } = parsed;

  if (pathname === '/favicon.ico') {
    res.writeHead(204);
    res.end();
    return;
  }

  // 1. Dashboard & JSON API
  if (pathname === '/' || pathname === '/index.html') {
    const changedParam = parsedUrl.searchParams.get('changed');
    const changedOnly = changedParam === '1' ? true : changedParam === '0' ? false : CHANGED_ONLY;
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(renderDashboard(hostHeader, currentPort, { changedOnly }));
    return;
  }

  if (pathname === '/api/scripts') {
    const files = listUserscriptFiles();
    const readScript = createMemoizedScriptReader();
    const { branch, hash } = getGitInfo();
    const { baseRef, paths } = getGitChangedPaths(branch);
    const changedMap = resolveChangedScripts(paths, files, readScript);
    const releasedFiles = getReleasedScriptFiles();
    const scripts = buildScriptEntries(files, hostHeader, branch, hash, changedMap, readScript, {
      noTag: NO_TAG,
      releasedFiles,
    });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    res.end(JSON.stringify({
      branch,
      hash,
      baseRef,
      changedCount: scripts.filter((s) => s.changed).length,
      totalCount: scripts.length,
      scripts,
    }, null, 2));
    return;
  }

  // 2. Shared Libraries (e.g. /lib/MusicBrainzAPI.js or relative @require)
  if (pathname.startsWith('/lib/')) {
    const libFileName = path.basename(pathname);
    const libFilePath = path.join(LIB_DIR, libFileName);

    if (fs.existsSync(libFilePath) && libFileName.endsWith('.js')) {
      const content = fs.readFileSync(libFilePath, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
      });
      res.end(content);
      return;
    }
  }

  // 3. Userscripts (from root or /src/)
  const requestedFilename = path.basename(pathname);
  const localFilePath = path.join(SRC_DIR, requestedFilename);

  if (!fs.existsSync(localFilePath) || !requestedFilename.endsWith('.user.js')) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`File not found: ${pathname}`);
    return;
  }

  try {
    const stat = fs.statSync(localFilePath);
    const { branch, hash } = getGitInfo();
    const isRaw = parsedUrl.searchParams.get('raw') === '1';
    const inlineLibs = !NO_INLINE && !isRaw;
    const rawContent = fs.readFileSync(localFilePath, 'utf8');
    const etag = computeScriptEtag(stat.mtimeMs, rawContent, { branch, hash, inlineLibs });

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, {
        'ETag': etag,
        'Cache-Control': 'no-cache, must-revalidate',
      });
      res.end();
      return;
    }

    const transformedContent = transformUserscript(rawContent, {
      inlineLibs,
      gitInfo: { branch, hash },
    });

    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, must-revalidate',
      'ETag': etag,
    });
    res.end(transformedContent);

    const now = new Date().toLocaleTimeString();
    console.log(`[DevServer ${now}] \x1b[32m✓\x1b[0m Served "${requestedFilename}" (branch: ${branch}, commit: ${hash})`);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end(`Internal Server Error: ${err.message}`);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    if (FIND_PORT && currentPort < MAX_FALLBACK_PORT) {
      console.warn(`\x1b[33m[DevServer]\x1b[0m Port ${currentPort} is busy. Trying port ${currentPort + 1} (--find-port enabled)...`);
      currentPort++;
      preparePort(currentPort);
      server.listen(currentPort, HOST);
      return;
    }

    const occupant = getPortOccupant(currentPort);
    console.error(`\n\x1b[31m====================================================\x1b[0m`);
    console.error(`  \x1b[1;31m[DevServer Error] Port ${currentPort} is already in use.\x1b[0m`);
    if (occupant) {
      console.error(`  Occupied by: \x1b[33m${occupant.name}\x1b[0m (PID: \x1b[36m${occupant.pid}\x1b[0m)`);
    } else {
      console.error(`  (Could not identify process; port may be lingering in TCP teardown)`);
    }
    console.error(`\x1b[31m====================================================\x1b[0m`);
    console.error(`\nResolution options:`);
    console.error(`  1. Terminate conflicting process and take over port:`);
    console.error(`       \x1b[36mnode tools/dev_server.js --kill\x1b[0m`);
    if (occupant && process.platform === 'win32') {
      console.error(`       \x1b[90m(or manually: taskkill /F /PID ${occupant.pid})\x1b[0m`);
    } else if (occupant) {
      console.error(`       \x1b[90m(or manually: kill -9 ${occupant.pid})\x1b[0m`);
    }
    console.error(`  2. Automatically select next available port:`);
    console.error(`       \x1b[36mnode tools/dev_server.js --find-port\x1b[0m`);
    console.error(`  3. Run on a specific alternative port:`);
    console.error(`       \x1b[36mnode tools/dev_server.js --port <number>\x1b[0m\n`);
    process.exit(1);
  } else {
    console.error(`\n\x1b[31m[DevServer Error]\x1b[0m ${err.message}\n`);
    process.exit(1);
  }
});

function handleGracefulShutdown(signal) {
  console.log(`\n\x1b[33m[DevServer]\x1b[0m Received ${signal}, closing server and active connections...`);
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => {
    process.exit(0);
  }, 1500).unref();
}

process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));
process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));

if (require.main === module) {
  preparePort(currentPort);

  server.listen(currentPort, HOST, () => {
    const { branch, hash } = getGitInfo();
    const displayHost = (HOST === '127.0.0.1' || HOST === '0.0.0.0') ? 'localhost' : HOST;
    const modes = [];
    if (NO_TAG) modes.push('no-tag');
    if (NO_INLINE) modes.push('no-inline');
    console.log(`\x1b[34m====================================================\x1b[0m`);
    console.log(`  \x1b[1mViolentmonkey Dev Server\x1b[0m`);
    console.log(`  Listening at: \x1b[36mhttp://${displayHost}:${currentPort}/\x1b[0m`);
    console.log(`  Git branch:   \x1b[33m${branch}\x1b[0m (${hash})`);
    if (modes.length > 0) {
      console.log(`  Modes:        \x1b[32m${modes.join(', ')}\x1b[0m`);
    }
    console.log(`\x1b[34m====================================================\x1b[0m`);
    console.log(`Open http://${displayHost}:${currentPort}/ to track any script in Violentmonkey.`);
    console.log(`Run with --help to view detailed usage information.`);
  });
}

module.exports = {
  parseCliArgs,
  parseRequestUrl,
  parseNetstatListeningPid,
  resolveBaseRef,
  extractUserscriptHeader,
  parsePorcelainPaths,
  getGitChangedPaths,
  resolveChangedScripts,
  buildScriptEntries,
  renderDashboard,
  extractLocalLibNames,
  inlineLocalLibs,
  computeScriptEtag,
  transformUserscript,
};
