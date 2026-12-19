'use strict';
// Garde-fous de confiance : l'extension ne parle qu'aux trois magasins, n'exécute aucun code dynamique
// et n'écrit aucun HTML construit à partir de données externes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EXT = path.join(__dirname, '..', 'extension');

const FORBIDDEN = [
  ['eval', /\beval\s*\(/],
  ['new Function', /\bnew\s+Function\b/],
  ['setTimeout with a string', /\bset(Timeout|Interval)\s*\(\s*['"`]/],
  ['XMLHttpRequest', /\bXMLHttpRequest\b/],
  ['sendBeacon', /\bsendBeacon\b/],
  ['WebSocket', /\bWebSocket\b/],
  ['EventSource', /\bEventSource\b/],
  ['dynamic import()', /\bimport\s*\(/],
  ['document.write', /\bdocument\.write\b/],
  ['innerHTML / outerHTML', /\b(inner|outer)HTML\b/],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
  ['chrome.cookies', /\bchrome\.cookies\b/],
  ['chrome.scripting', /\bchrome\.scripting\b/],
  ['chrome.webRequest', /\bchrome\.(webRequest|declarativeNetRequest)\b/],
  ['chrome.history / bookmarks', /\bchrome\.(history|bookmarks|downloads|identity)\b/],
  ['remote <script src>', /<script[^>]+src=["'](https?:)?\/\//i],
];

const ALLOWED_HOST = /(^|\.)(epicgames\.com|steampowered\.com|gog\.com)$/;

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[\s;{}()])\/\/.*$/gm, '$1');
}

function findViolations(source) {
  const code = stripComments(source);
  const found = FORBIDDEN.filter(([, re]) => re.test(code)).map(([name]) => name);
  for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!ALLOWED_HOST.test(m[1].toLowerCase())) found.push(`host ${m[1]}`);
  }
  return found;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

const files = walk(EXT).filter((f) => /\.(js|html|css)$/.test(f));

test('scanner self-check: each forbidden construct is detected', () => {
  const samples = {
    eval: 'const x = eval("1")',
    'new Function': 'const f = new Function("return 1")',
    'setTimeout with a string': 'setTimeout("alert(1)", 10)',
    XMLHttpRequest: 'new XMLHttpRequest()',
    sendBeacon: 'navigator.sendBeacon(url, data)',
    WebSocket: 'new WebSocket(url)',
    'dynamic import()': 'const m = await import(url)',
    'document.write': 'document.write("x")',
    'innerHTML / outerHTML': 'el.innerHTML = title',
    insertAdjacentHTML: 'el.insertAdjacentHTML("beforeend", s)',
    'chrome.cookies': 'chrome.cookies.getAll({})',
    'chrome.scripting': 'chrome.scripting.executeScript({})',
    'remote <script src>': '<script src="https://cdn.example.com/x.js"></script>',
  };
  for (const [name, code] of Object.entries(samples)) {
    assert.ok(findViolations(code).includes(name), `${name} not detected`);
  }
});

test('scanner self-check: foreign hosts are detected, store hosts and comments are not', () => {
  assert.deepEqual(findViolations('fetch("https://evil.example.com/x")'), ['host evil.example.com']);
  assert.deepEqual(findViolations('fetch("https://notgog.com/x")'), ['host notgog.com']);
  assert.deepEqual(findViolations('fetch("https://gog.com.evil.io/x")'), ['host gog.com.evil.io']);
  assert.deepEqual(findViolations('fetch("https://www.gog.com/giveaway/status")'), []);
  assert.deepEqual(findViolations('fetch("https://store.steampowered.com/x")'), []);
  assert.deepEqual(findViolations('const u = "https://store-site-backend-static.ak.epicgames.com/x"'), []);
  assert.deepEqual(findViolations('// jamais eval( ni innerHTML, voir https://example.com\nconst a = 1;'), []);
  assert.deepEqual(findViolations('/* new Function */ const a = "https://www.gog.com/x";'), []);
});

test('scanner self-check: a // inside a URL is not mistaken for a comment', () => {
  assert.deepEqual(findViolations('const u = "https://evil.example.com/a"; eval("x")'), ['eval', 'host evil.example.com']);
});

test('extension has files to scan', () => {
  assert.ok(files.length >= 20, `only ${files.length} files found`);
});

for (const file of files) {
  const rel = path.relative(EXT, file).split(path.sep).join('/');
  test(`trust: ${rel} has no dynamic code, no remote script, only store hosts`, () => {
    assert.deepEqual(findViolations(fs.readFileSync(file, 'utf8')), []);
  });
}

test('trust: importScripts only loads local lib files', () => {
  const source = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
  const call = /importScripts\(([\s\S]*?)\)/.exec(source)[1];
  for (const arg of call.split(',').map((s) => s.trim()).filter(Boolean)) {
    assert.match(arg, /^'lib\/[a-z-]+\.js'$/);
  }
});

test('trust: content scripts act only when the service worker confirms the tab is its own', () => {
  const common = fs.readFileSync(path.join(EXT, 'content', 'common.js'), 'utf8');
  assert.match(common, /hello\.claim\s*!==\s*true/);
  for (const f of ['epic.js', 'steam.js', 'gog.js']) {
    const source = fs.readFileSync(path.join(EXT, 'content', f), 'utf8');
    assert.match(source, /page\.start\(run\)/, `${f} must start through page.start`);
    assert.ok(!/\bFGC\.page\.start\b/.test(source) || /page\.start\(run\)/.test(source));
  }
});

test('trust: Steam only submits a form that targets /freelicense/', () => {
  const steam = fs.readFileSync(path.join(EXT, 'content', 'steam.js'), 'utf8');
  const guard = steam.indexOf('isFreeLicenseAction(action)');
  const post = steam.indexOf("method: 'POST'");
  assert.ok(guard > -1 && post > -1, 'guard or POST missing');
  assert.ok(guard < post, 'the zero-spend guard must come before the POST');
});

test('trust: Epic never treats anything but "Get" as claimable', () => {
  const epic = require('../extension/lib/epic-page.js');
  for (const label of ['Buy Now', 'Get Now', 'Pre-Purchase', 'Add to Cart', 'Purchase', 'Pre-order', '$9.99']) {
    assert.notEqual(epic.classify({ title: 'x', hasChallenge: false, gateText: null, buyLabel: label, signedIn: true }), 'get', label);
  }
});

test('trust: in login mode a content script returns before anything that clicks or posts', () => {
  const actions = [/page\.click\(/, /method: 'POST'/, /CLAIM_URL/, /completePurchase\(/];
  for (const f of ['epic.js', 'steam.js', 'gog.js']) {
    const source = fs.readFileSync(path.join(EXT, 'content', f), 'utf8');
    const run = source.slice(source.indexOf('async function run('));
    const login = run.indexOf("if (mode === 'login') return");
    assert.ok(login > -1, `${f}: run() must start with the login-mode return`);
    for (const action of actions) {
      const m = action.exec(run);
      if (m) assert.ok(login < m.index, `${f}: ${action} comes before the login-mode return`);
    }
  }
});

test('trust: the login-check functions themselves never click, post or claim', () => {
  const actions = [/click\(/, /POST/, /CLAIM_URL/, /completePurchase/, /\.submit\(/];
  for (const f of ['epic.js', 'steam.js', 'gog.js']) {
    const source = fs.readFileSync(path.join(EXT, 'content', f), 'utf8');
    const m = /async function checkLogin\(\) \{[\s\S]*?\n  \}\n/.exec(source);
    assert.ok(m, `${f}: checkLogin() not found`);
    for (const action of actions) assert.ok(!action.test(m[0]), `${f}: checkLogin() contains ${action}`);
  }
});
