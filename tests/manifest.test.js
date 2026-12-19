'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EXT = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
const exists = (rel) => fs.existsSync(path.join(EXT, rel));

const ALLOWED_HOSTS = [
  'https://store-site-backend-static.ak.epicgames.com/*',
  'https://store.epicgames.com/*',
  'https://store.steampowered.com/*',
  'https://www.gog.com/*',
];

test('manifest: Manifest V3 with a name and a version', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name && manifest.version);
});

test('manifest: permissions are exactly alarms, storage, notifications', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['alarms', 'notifications', 'storage']);
  assert.equal(manifest.optional_permissions, undefined, 'no permission can be requested later');
});

test('manifest: hosts are exactly the four store hosts', () => {
  assert.deepEqual([...manifest.host_permissions].sort(), [...ALLOWED_HOSTS].sort());
  assert.equal(manifest.optional_host_permissions, undefined);
});

test('manifest: nothing that lets the web talk to the extension or loosens its sandbox', () => {
  for (const key of ['externally_connectable', 'web_accessible_resources', 'content_security_policy', 'update_url']) {
    assert.equal(manifest[key], undefined, `${key} must not be set`);
  }
  assert.ok(!JSON.stringify(manifest).includes('<all_urls>'));
  assert.ok(!/\*:\/\/\*\/\*/.test(JSON.stringify(manifest)));
});

test('manifest: content scripts only run on store pages, never in subframes', () => {
  assert.ok(manifest.content_scripts.length > 0);
  for (const cs of manifest.content_scripts) {
    assert.equal(cs.all_frames, false);
    assert.equal(cs.run_at, 'document_idle');
    for (const match of cs.matches) {
      const origin = match.replace(/\/[^/]*$/, '/*');
      assert.ok(ALLOWED_HOSTS.includes(origin), `unexpected match pattern ${match}`);
    }
    assert.equal(cs.js[0], 'content/common.js', 'common.js loads first');
  }
});

test('manifest: every file it references exists', () => {
  const refs = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon || {}),
    ...manifest.content_scripts.flatMap((cs) => cs.js),
  ];
  for (const ref of refs) assert.ok(exists(ref), `missing file: ${ref}`);
});

test('manifest: the service worker is a classic script (importScripts), not a module', () => {
  assert.equal(manifest.background.type, undefined);
});

test('background.js: every importScripts file exists and is a lib file', () => {
  const source = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
  const call = /importScripts\(([\s\S]*?)\)/.exec(source);
  assert.ok(call, 'importScripts call not found');
  const files = [...call[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(files.length >= 8);
  for (const f of files) {
    assert.match(f, /^lib\/[a-z-]+\.js$/);
    assert.ok(exists(f), `missing file: ${f}`);
  }
});

test('popup and options pages: every script and stylesheet they load exists, none is remote or inline', () => {
  for (const page of [manifest.action.default_popup, manifest.options_ui.page]) {
    const html = fs.readFileSync(path.join(EXT, page), 'utf8');
    const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
    const links = [...html.matchAll(/<link[^>]*\shref="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(srcs.length > 0, `${page} loads no script`);
    for (const ref of [...srcs, ...links]) {
      assert.ok(!/^[a-z]+:/i.test(ref) && !ref.startsWith('//'), `${page}: remote reference ${ref}`);
      assert.ok(fs.existsSync(path.join(EXT, path.dirname(page), ref)), `${page}: missing ${ref}`);
    }
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html), `${page}: inline script (blocked by MV3 CSP)`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${page}: inline event handler`);
  }
});

test('page-context libs do not depend on constants.js (it is not loaded in content scripts)', () => {
  for (const lib of ['steam-page.js', 'gog-claim.js', 'epic-page.js', 'login.js']) {
    const source = fs.readFileSync(path.join(EXT, 'lib', lib), 'utf8');
    assert.ok(!/constants/.test(source), `${lib} mentions constants`);
  }
});

test('every content script loads lib/login.js after common.js and before its platform script', () => {
  for (const cs of manifest.content_scripts) {
    const at = cs.js.indexOf('lib/login.js');
    assert.ok(at > cs.js.indexOf('content/common.js'), `${cs.matches[0]}: login.js missing or too early`);
    assert.ok(at < cs.js.findIndex((f) => /^content\/(epic|steam|gog)\.js$/.test(f)), `${cs.matches[0]}: login.js after the platform script`);
  }
});
