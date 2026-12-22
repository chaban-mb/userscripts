const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseCliArgs,
  parseRequestUrl,
  parseNetstatListeningPid,
  resolveBaseRef,
  extractUserscriptHeader,
  parsePorcelainPaths,
  resolveChangedScripts,
  buildScriptEntries,
  renderDashboard,
  extractLocalLibNames,
  inlineLocalLibs,
  computeScriptEtag,
  transformUserscript,
} = require('../tools/dev_server.js');

test('parsePorcelainPaths unquotes paths and handles renames', () => {
  const out = [
    ' M "src/MusicBrainz Guess Case Improver.user.js"',
    '?? lib/MusicBrainzAPI.js',
    'R  src/Old.user.js -> "src/New Name.user.js"',
  ].join('\n');
  assert.deepEqual(parsePorcelainPaths(out), [
    'src/MusicBrainz Guess Case Improver.user.js',
    'lib/MusicBrainzAPI.js',
    'src/New Name.user.js',
  ]);
});

test('resolveBaseRef maps dev->main, topic->dev, main->null', () => {
  assert.equal(resolveBaseRef('dev'), 'main');
  assert.equal(resolveBaseRef('feat/something'), 'dev');
  assert.equal(resolveBaseRef('main'), null);
});

test('parseCliArgs supports = syntax, short flags, and rejects invalid ports', () => {
  const a = parseCliArgs(['--port', '3000', '--root=/tmp/repo', '--no-tag']);
  assert.equal(a.error, null);
  assert.equal(a.port, 3000);
  assert.equal(a.root, '/tmp/repo');
  assert.equal(a.noTag, true);

  const b = parseCliArgs(['--port=4040', '--no-inline', '--changed']);
  assert.equal(b.error, null);
  assert.equal(b.port, 4040);
  assert.equal(b.noInline, true);
  assert.equal(b.changedOnly, true);

  const c = parseCliArgs(['-p', '5050']);
  assert.equal(c.error, null);
  assert.equal(c.port, 5050);

  assert.ok(parseCliArgs(['--port', 'abc']).error);
  assert.ok(parseCliArgs(['--port', '99999']).error);
  assert.ok(parseCliArgs(['-p', '-h']).error);
  assert.ok(parseCliArgs(['--port=']).error);
});

test('parseRequestUrl decodes valid paths and rejects malformed percent-encoding without throwing', () => {
  const good = parseRequestUrl('/A%20B.user.js?raw=1', 'localhost:8080');
  assert.equal(good.ok, true);
  assert.equal(good.pathname, '/A B.user.js');
  assert.equal(good.parsedUrl.searchParams.get('raw'), '1');

  const bad = parseRequestUrl('/%E0%A4%A', 'localhost:8080');
  assert.equal(bad.ok, false);
});

test('parseNetstatListeningPid matches only LISTENING on exact local port', () => {
  const netstat = [
    '  TCP    0.0.0.0:80801          0.0.0.0:0              LISTENING       1111',
    '  TCP    127.0.0.1:51234        10.0.0.1:8080          ESTABLISHED     2222',
    '  TCP    127.0.0.1:8080         127.0.0.1:54321        TIME_WAIT       0',
    '  TCP    127.0.0.1:8080         0.0.0.0:0              LISTENING       3333',
  ].join('\r\n');
  assert.equal(parseNetstatListeningPid(netstat, 8080), 3333);
  assert.equal(parseNetstatListeningPid(netstat, 9999), null);
});

test('extractUserscriptHeader extracts only the metadata block', () => {
  const script = [
    '// ==UserScript==',
    '// @name Demo',
    '// @require ../lib/Helper.js',
    '// ==/UserScript==',
    '// @require ../lib/FakeInBody.js',
  ].join('\n');
  const header = extractUserscriptHeader(script);
  assert.match(header, /Helper\.js/);
  assert.doesNotMatch(header, /FakeInBody\.js/);
});

test('resolveChangedScripts scopes @require matching to header and first-party repo URLs', () => {
  const files = ['A.user.js', 'B.user.js', 'C.user.js', 'D.user.js', 'E.user.js', 'F.user.js'];
  const contents = {
    'A.user.js': '// ==UserScript==\n// @name A\n// ==/UserScript==',
    'B.user.js': '// ==UserScript==\n// @name B\n// @require ../lib/Helper.js\n// ==/UserScript==',
    'C.user.js': '// ==UserScript==\n// @name C\n// @require https://raw.githubusercontent.com/chaban-mb/userscripts/main/lib/Helper.js?v=1\n// ==/UserScript==',
    'D.user.js': '// ==UserScript==\n// @name D\n// ==/UserScript==',
    'E.user.js': '// ==UserScript==\n// @name E\n// ==/UserScript==\n// @require ../lib/Helper.js\n',
    'F.user.js': '// ==UserScript==\n// @name F\n// @require https://raw.githubusercontent.com/murdos/musicbrainz-userscripts/master/lib/Helper.js\n// ==/UserScript==',
  };
  const map = resolveChangedScripts(
    ['src/A.user.js', 'lib/Helper.js'],
    files,
    (f) => contents[f]
  );
  assert.deepEqual(map.get('A.user.js'), ['modified']);
  assert.deepEqual(map.get('B.user.js'), ['lib:Helper.js']);
  assert.deepEqual(map.get('C.user.js'), ['lib:Helper.js']);
  assert.equal(map.has('D.user.js'), false);
  assert.equal(map.has('E.user.js'), false);
  assert.equal(map.has('F.user.js'), false);
});

test('buildScriptEntries attaches changed flags, dist restoreUrl, omits separateUrl, and handles unreleased/noTag', () => {
  const changedMap = new Map([['A.user.js', ['modified']]]);
  const readScript = () => '// ==UserScript==\n// @name Script A\n// @version 1.2.3\n// ==/UserScript==';

  const entries = buildScriptEntries(
    ['A.user.js'],
    'localhost:8080',
    'dev',
    'abc1234',
    changedMap,
    readScript
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].changed, true);
  assert.deepEqual(entries[0].reasons, ['modified']);
  assert.equal(entries[0].url, 'http://localhost:8080/A.user.js');
  assert.equal(entries[0].separateUrl, undefined);
  assert.equal(entries[0].restoreUrl, 'https://raw.githubusercontent.com/chaban-mb/userscripts/dist/src/A.user.js');
  assert.equal(entries[0].displayVersion, '1.2.3-dev.abc1234');

  const unreleased = buildScriptEntries(
    ['A.user.js'],
    'localhost:8080',
    'dev',
    'abc1234',
    changedMap,
    readScript,
    { releasedFiles: new Set(), noTag: true }
  );
  assert.equal(unreleased[0].restoreUrl, null);
  assert.equal(unreleased[0].displayVersion, '1.2.3');
});

test('renderDashboard with changedOnly and zero changed scripts shows empty state and show-all link', () => {
  const html = renderDashboard('localhost:8080', 8080, {
    changedOnly: true,
    changedMap: new Map(),
    baseRef: 'main',
    gitInfo: { branch: 'dev', hash: 'abc1234' },
  });
  assert.match(html, /No changed userscripts/i);
  assert.match(html, /href="\/\?changed=0"/);
});

test('renderDashboard escapes HTML special characters in script metadata', () => {
  const html = renderDashboard('localhost:8080', 8080, {
    changedOnly: false,
    changedMap: new Map([['A.user.js', ['modified']]]),
    files: ['A.user.js'],
    readScript: () => '// ==UserScript==\n// @name Foo & <Bar>\n// @version 1.0.0\n// ==/UserScript==',
    baseRef: 'main',
    gitInfo: { branch: 'dev', hash: 'abc1234' },
  });
  assert.match(html, /Foo &amp; &lt;Bar&gt;/);
  assert.doesNotMatch(html, /<Bar>/);
});

test('renderDashboard renders approved UI structure without separate tracking and reflects CLI flags', () => {
  const scripts = {
    'Released.user.js': '// ==UserScript==\n// @name Released Script\n// @version 1.0.0\n// ==/UserScript==',
    'Unreleased.user.js': '// ==UserScript==\n// @name Unreleased Script\n// @version 2.0.0\n// ==/UserScript==',
  };
  const html = renderDashboard('localhost:8080', 8080, {
    changedOnly: false,
    files: ['Released.user.js', 'Unreleased.user.js'],
    readScript: (f) => scripts[f],
    changedMap: new Map([['Unreleased.user.js', ['modified', 'lib:Alpha.js']]]),
    releasedFiles: new Set(['Released.user.js']),
    baseRef: 'main',
    gitInfo: { branch: 'dev', hash: 'abc1234' },
  });

  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /<details class="hint">/);
  assert.match(html, /id="search"/);
  assert.match(html, /Diff <code>vs main<\/code>/);

  assert.doesNotMatch(html, /IN-PLACE TRACKING/);
  assert.doesNotMatch(html, /Track as separate/);
  assert.doesNotMatch(html, /\?separate=1/);

  assert.match(html, /<div class="badge-list">/);
  assert.match(html, /class="badge badge-modified">modified<\/span>/);
  assert.match(html, /class="badge badge-lib">lib:Alpha\.js<\/span>/);
  assert.match(html, /class="script-title">Unreleased Script<\/div>/);

  // Restore link present only for released script, pointing at dist with rel=noopener noreferrer
  assert.match(html, /href="https:\/\/raw\.githubusercontent\.com\/chaban-mb\/userscripts\/dist\/src\/Released\.user\.js" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /dist\/src\/Unreleased\.user\.js/);

  // Reflects noTag and noInline flags
  const flaggedHtml = renderDashboard('localhost:8080', 8080, {
    changedOnly: false,
    files: ['Released.user.js'],
    readScript: (f) => scripts[f],
    changedMap: new Map(),
    releasedFiles: new Set(['Released.user.js']),
    baseRef: null,
    gitInfo: { branch: 'main', hash: 'abc1234' },
    noTag: true,
    noInline: true,
  });
  assert.match(flaggedHtml, /class="version">v1\.0\.0<\/span>/);
  assert.doesNotMatch(flaggedHtml, /v1\.0\.0-dev/);
  assert.match(flaggedHtml, /--no-inline/);
  assert.match(flaggedHtml, /\/lib\//);
  assert.doesNotMatch(flaggedHtml, /Diff <code>/);
});

test('inlineLocalLibs and transformUserscript inline relative ../lib/ requires inside closure while preserving remote @requires and @name', () => {
  const raw = [
    '// ==UserScript==',
    '// @name        Demo Script',
    '// @version     1.2.3',
    '// @require     ../lib/Alpha.js',
    '// @require     https://cdn.example.com/vendor.js',
    '// @updateURL   https://github.com/chaban-mb/userscripts/raw/main/src/Demo%20Script.user.js',
    '// @downloadURL https://github.com/chaban-mb/userscripts/raw/main/src/Demo%20Script.user.js',
    '// ==/UserScript==',
    '',
    '(function () {',
    "    'use strict';",
    '    console.info(Alpha);',
    '})();',
  ].join('\n');

  const libs = {
    'Alpha.js': '// ==UserScript==\n// @name Alpha\n// ==/UserScript==\nconst Alpha = 42;\n',
  };

  assert.deepEqual(extractLocalLibNames(raw), ['Alpha.js']);

  const transformed = transformUserscript(raw, {
    inlineLibs: true,
    gitInfo: { branch: 'feat', hash: 'abc1234' },
    readLib: (name) => libs[name] ?? null,
  });

  assert.match(transformed, /@name\s+Demo Script$/m);
  assert.match(transformed, /@version\s+1\.2\.3-dev\.feat\.abc1234/);
  assert.doesNotMatch(transformed, /\.\.\/lib\/Alpha\.js/);
  assert.match(transformed, /@require\s+https:\/\/cdn\.example\.com\/vendor\.js/);
  assert.match(transformed, /@updateURL\s+https:\/\/github\.com\/chaban-mb\/userscripts\/raw\/main\/src\/Demo%20Script\.user\.js/);
  assert.match(transformed, /const Alpha = 42;/);
  assert.doesNotMatch(transformed, /@name Alpha/);

  const strictPos = transformed.indexOf("'use strict';");
  const libPos = transformed.indexOf('const Alpha = 42;');
  const endClosurePos = transformed.lastIndexOf('})();');
  assert.ok(strictPos < libPos && libPos < endClosurePos);

  const rawMode = transformUserscript(raw, {
    inlineLibs: false,
    gitInfo: { branch: 'feat', hash: 'abc1234' },
  });
  assert.match(rawMode, /@require\s+\.\.\/lib\/Alpha\.js/);
  assert.doesNotMatch(rawMode, /const Alpha = 42;/);
});

test('computeScriptEtag changes when a required lib file mtime changes', () => {
  const raw = '// ==UserScript==\n// @name A\n// @require ../lib/Alpha.js\n// ==/UserScript==';
  const etag1 = computeScriptEtag(1000, raw, {
    branch: 'dev',
    hash: 'abc1234',
    inlineLibs: true,
    getLibMtimeMs: () => 2000,
  });
  const etag2 = computeScriptEtag(1000, raw, {
    branch: 'dev',
    hash: 'abc1234',
    inlineLibs: true,
    getLibMtimeMs: () => 3000,
  });
  assert.notEqual(etag1, etag2);
});
