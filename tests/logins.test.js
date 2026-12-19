'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeArea } = require('./helpers.js');
const C = require('../extension/lib/constants.js');
const store = require('../extension/lib/store.js');
const logins = require('../extension/lib/logins.js');

const NOW = 2_000_000_000;

function setup({ settings, answers = {}, throws = {}, lock } = {}) {
  const area = fakeArea({
    ...(settings ? { settings } : {}),
    ...(lock ? { lock } : {}),
  });
  const s = store.create(area);
  const calls = [];
  const deps = {
    store: s,
    now: () => NOW,
    claim: async (offer, opts) => {
      calls.push({ offer, opts });
      if (throws[offer.platform]) throw new Error(throws[offer.platform]);
      return answers[offer.platform] || { status: 'logged-in' };
    },
  };
  return { area, store: s, calls, deps };
}

test('constants: one login URL per platform on its own store host, and a real timeout', () => {
  assert.deepEqual(Object.keys(C.LOGIN_URLS).sort(), ['epic', 'gog', 'steam']);
  assert.match(C.LOGIN_URLS.epic, /^https:\/\/store\.epicgames\.com\//);
  assert.match(C.LOGIN_URLS.steam, /^https:\/\/store\.steampowered\.com\//);
  assert.match(C.LOGIN_URLS.gog, /^https:\/\/www\.gog\.com\//);
  assert.ok(C.LOGIN_TIMEOUT_MS >= 30 * 1000);
  assert.equal(C.STATUS.LOGGED_IN, 'logged-in');
});

test('run: one login tab per enabled platform, in order, in login mode', async () => {
  const t = setup();
  await logins.run(t.deps);
  assert.deepEqual(t.calls.map((c) => c.offer.platform), ['epic', 'steam', 'gog']);
  for (const c of t.calls) {
    assert.equal(c.opts.mode, 'login');
    assert.equal(c.opts.timeoutMs, C.LOGIN_TIMEOUT_MS);
    assert.equal(c.offer.url, C.LOGIN_URLS[c.offer.platform]);
    assert.match(c.offer.key, /^login:/);
  }
});

test('run: disabled platforms are not opened', async () => {
  const t = setup({ settings: { platforms: { epic: false, steam: true, gog: false } } });
  const report = await logins.run(t.deps);
  assert.deepEqual(t.calls.map((c) => c.offer.platform), ['steam']);
  assert.deepEqual(Object.keys(report.platforms), ['steam']);
});

test('run: with every platform disabled nothing is opened', async () => {
  const t = setup({ settings: { platforms: { epic: false, steam: false, gog: false } } });
  const report = await logins.run(t.deps);
  assert.equal(report.skipped, 'disabled');
  assert.equal(t.calls.length, 0);
});

test('run: verdicts are recorded per platform', async () => {
  const t = setup({
    answers: {
      epic: { status: 'logged-in' },
      steam: { status: 'needs-login' },
      gog: { status: 'error', note: 'page illisible' },
    },
  });
  const report = await logins.run(t.deps);
  assert.deepEqual(await t.store.getLogins(), {
    epic: { state: 'logged-in', at: NOW },
    steam: { state: 'logged-out', at: NOW },
    gog: { state: 'unknown', at: NOW, note: 'page illisible' },
  });
  assert.equal(report.platforms.steam.state, 'logged-out');
});

test('run: a security check (needs-human) leaves the login state unknown, not logged out', async () => {
  const t = setup({ answers: { epic: { status: 'needs-human', note: 'Cloudflare' } } });
  await logins.run(t.deps);
  assert.equal((await t.store.getLogins()).epic.state, 'unknown');
});

test('run: a tab that fails to answer does not stop the other platforms', async () => {
  const t = setup({ throws: { epic: 'onglet impossible' } });
  await logins.run(t.deps);
  const saved = await t.store.getLogins();
  assert.equal(saved.epic.state, 'unknown');
  assert.match(saved.epic.note, /onglet impossible/);
  assert.equal(saved.steam.state, 'logged-in');
  assert.equal(saved.gog.state, 'logged-in');
});

test('run: a login check never touches the game history', async () => {
  const t = setup();
  await logins.run(t.deps);
  assert.deepEqual(await t.store.getHistory(), []);
  assert.equal(await t.store.getLastRun(), null);
});

test('run: refuses to overlap with a running cycle, and releases its own lock', async () => {
  const busy = setup({ lock: { at: NOW } });
  assert.equal((await logins.run(busy.deps)).skipped, 'locked');
  assert.equal(busy.calls.length, 0);

  const t = setup();
  await logins.run(t.deps);
  assert.equal(await t.store.isLocked(NOW), false);
});

test('fromClaimStatus: a claim result that proves the session is recorded, the rest is not', () => {
  assert.deepEqual(logins.fromClaimStatus('claimed', NOW), { state: 'logged-in', at: NOW });
  assert.deepEqual(logins.fromClaimStatus('already-owned', NOW), { state: 'logged-in', at: NOW });
  assert.deepEqual(logins.fromClaimStatus('needs-login', NOW), { state: 'logged-out', at: NOW });
  for (const status of ['error', 'needs-human', 'unavailable', 'dry-run']) {
    assert.equal(logins.fromClaimStatus(status, NOW), null, status);
  }
});
