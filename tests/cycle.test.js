'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeArea } = require('./helpers.js');
const { PAUSE_BETWEEN_CLAIMS_MS, LOCK_TTL_MS, TAB_TIMEOUT_MS } = require('../extension/lib/constants.js');
const store = require('../extension/lib/store.js');
const cycle = require('../extension/lib/cycle.js');

const NOW = 1_000_000_000;
const offer = (platform, id, title = `Jeu ${id}`) => ({
  key: `${platform}:${id}`, platform, title, url: `https://example.test/${platform}/${id}`,
});

// Un cycle avec des dépendances factices ; `o` règle les offres, les réglages et le comportement de claim.
function setup(o = {}) {
  const area = fakeArea({
    ...(o.settings ? { settings: o.settings } : {}),
    ...(o.history ? { history: o.history } : {}),
    ...(o.lock ? { lock: o.lock } : {}),
  });
  const s = store.create(area);
  const calls = { discover: [], claim: [], notify: [], sleep: [] };
  const offersOf = (p) => (o.offers && o.offers[p]) || [];
  const discoverers = {};
  for (const p of ['epic', 'steam', 'gog']) {
    discoverers[p] = async () => {
      calls.discover.push(p);
      if (o.discoverFails && o.discoverFails[p]) throw new Error(o.discoverFails[p]);
      return offersOf(p);
    };
  }
  const deps = {
    store: s,
    discoverers,
    claim: async (off, opts) => {
      calls.claim.push({ key: off.key, ...opts });
      if (o.claimThrows) throw new Error('boum');
      return (o.claimResult || (() => ({ status: 'claimed' })))(off, opts);
    },
    notify: async (n) => { calls.notify.push(n); },
    now: () => NOW,
    sleep: async (ms) => { calls.sleep.push(ms); },
  };
  return { area, store: s, calls, deps };
}

test('a new offer is claimed, recorded, and announced once', async () => {
  const t = setup({ offers: { epic: [offer('epic', 'a', 'Alpha')] } });
  const report = await cycle.run(t.deps, { reason: 'alarm' });
  assert.deepEqual(t.calls.claim.map((c) => c.key), ['epic:a']);
  assert.equal(t.calls.claim[0].dryRun, false);
  assert.equal(t.calls.claim[0].timeoutMs, TAB_TIMEOUT_MS.epic);
  assert.equal((await t.store.getHistory())[0].status, 'claimed');
  assert.equal(report.platforms.epic.state, 'ok');
  assert.equal(t.calls.notify.length, 1);
  assert.match(t.calls.notify[0].title, /1 jeu ajouté/);
  assert.deepEqual(await t.store.getLastRun(), { at: NOW, reason: 'alarm' });
});

test('a game already claimed is never claimed again', async () => {
  const history = [{ key: 'epic:a', platform: 'epic', title: 'Alpha', url: 'u', status: 'claimed', attempts: 0, at: 1 }];
  const t = setup({ history, offers: { epic: [offer('epic', 'a')] } });
  await cycle.run(t.deps, {});
  assert.equal(t.calls.claim.length, 0);
  assert.equal(t.calls.notify.length, 0);
});

test('needs-login stops that platform only', async () => {
  const t = setup({
    offers: { epic: [offer('epic', 'a'), offer('epic', 'b')], steam: [offer('steam', 's')] },
    claimResult: (off) => (off.platform === 'epic' ? { status: 'needs-login' } : { status: 'claimed' }),
  });
  const report = await cycle.run(t.deps, {});
  assert.deepEqual(t.calls.claim.map((c) => c.key), ['epic:a', 'steam:s']);
  assert.equal(report.platforms.epic.state, 'needs-login');
  assert.equal(report.platforms.steam.state, 'ok');
  assert.equal((await t.store.getPlatformStates()).epic.state, 'needs-login');
});

test('needs-human leaves the other games of that platform to be tried', async () => {
  const t = setup({
    offers: { epic: [offer('epic', 'a'), offer('epic', 'b')] },
    claimResult: (off) => (off.key === 'epic:a' ? { status: 'needs-human', note: 'captcha' } : { status: 'claimed' }),
  });
  const report = await cycle.run(t.deps, {});
  assert.deepEqual(t.calls.claim.map((c) => c.key), ['epic:a', 'epic:b']);
  assert.equal(report.platforms.epic.state, 'needs-human');
  assert.match(t.calls.notify[0].message, /à toi de jouer/);
});

test('a platform that fails to list its offers does not stop the others', async () => {
  const t = setup({
    offers: { steam: [offer('steam', 's')], gog: [offer('gog', 'g')] },
    discoverFails: { epic: 'epic-store-changed: HTTP 500' },
  });
  const report = await cycle.run(t.deps, {});
  assert.equal(report.platforms.epic.state, 'error');
  assert.match(report.platforms.epic.note, /epic-store-changed/);
  assert.deepEqual(t.calls.claim.map((c) => c.key), ['steam:s', 'gog:g']);
  assert.match((await t.store.getPlatformStates()).epic.note, /epic-store-changed/);
});

test('simulation: the claim is told not to click, nothing is settled, the next cycle tries again', async () => {
  const t = setup({
    settings: { dryRun: true },
    offers: { epic: [offer('epic', 'a')] },
    claimResult: () => ({ status: 'dry-run', note: 'bouton Get trouvé' }),
  });
  await cycle.run(t.deps, {});
  assert.equal(t.calls.claim[0].dryRun, true);
  assert.equal((await t.store.getHistory())[0].status, 'dry-run');
  assert.match(t.calls.notify[0].title, /Simulation/);
  await cycle.run(t.deps, {});
  assert.equal(t.calls.claim.length, 2);
});

test('a fresh lock skips the whole cycle', async () => {
  const t = setup({ lock: { at: NOW - 1000 }, offers: { epic: [offer('epic', 'a')] } });
  const report = await cycle.run(t.deps, {});
  assert.equal(report.skipped, 'locked');
  assert.deepEqual(t.calls.discover, []);
  assert.deepEqual(t.calls.claim, []);
});

test('a stale lock (worker restarted mid-cycle) is taken over', async () => {
  const t = setup({ lock: { at: NOW - LOCK_TTL_MS - 1 }, offers: { epic: [offer('epic', 'a')] } });
  const report = await cycle.run(t.deps, {});
  assert.equal(report.skipped, undefined);
  assert.equal(t.calls.claim.length, 1);
});

test('the lock is released even when the claim throws, and the game is recorded as an error', async () => {
  const t = setup({ claimThrows: true, offers: { epic: [offer('epic', 'a')] } });
  const report = await cycle.run(t.deps, {});
  assert.equal(report.platforms.epic.results[0].status, 'error');
  assert.equal((await t.store.getHistory())[0].status, 'error');
  assert.match((await t.store.getHistory())[0].note, /boum/);
  assert.equal(await t.store.acquireLock(NOW), true);
});

test('a disabled platform is not even listed', async () => {
  const t = setup({
    settings: { platforms: { gog: false } },
    offers: { epic: [offer('epic', 'a')], gog: [offer('gog', 'g')] },
  });
  await cycle.run(t.deps, {});
  assert.deepEqual(t.calls.discover, ['epic', 'steam']);
});

test('every platform disabled: nothing runs and the lock is released', async () => {
  const t = setup({ settings: { platforms: { epic: false, steam: false, gog: false } } });
  const report = await cycle.run(t.deps, {});
  assert.equal(report.skipped, 'disabled');
  assert.deepEqual(t.calls.discover, []);
  assert.equal(await t.store.acquireLock(NOW), true);
});

test('a pause separates two claims of the same platform, not the last one nor two platforms', async () => {
  const two = setup({ offers: { epic: [offer('epic', 'a'), offer('epic', 'b')] } });
  await cycle.run(two.deps, {});
  assert.deepEqual(two.calls.sleep, [PAUSE_BETWEEN_CLAIMS_MS]);

  const split = setup({ offers: { epic: [offer('epic', 'a')], steam: [offer('steam', 's')] } });
  await cycle.run(split.deps, {});
  assert.deepEqual(split.calls.sleep, []);
});

test('notifications switched off: nothing is announced', async () => {
  const t = setup({ settings: { notifications: false }, offers: { epic: [offer('epic', 'a')] } });
  await cycle.run(t.deps, {});
  assert.equal(t.calls.notify.length, 0);
});

test('a notification that fails does not fail the cycle', async () => {
  const t = setup({ offers: { epic: [offer('epic', 'a')] } });
  t.deps.notify = async () => { throw new Error('pas de notifs'); };
  const report = await cycle.run(t.deps, {});
  assert.equal(report.platforms.epic.state, 'ok');
});

test('claim results that prove the session are remembered as logged in, needs-login as logged out', async () => {
  const t = setup({ offers: { epic: [offer('epic', 'a')], steam: [offer('steam', 's')], gog: [offer('gog', 'g')] },
    claimResult: (off) => ({ status: { epic: 'claimed', steam: 'needs-login', gog: 'already-owned' }[off.platform] }) });
  await cycle.run(t.deps, {});
  assert.deepEqual(await t.store.getLogins(), {
    epic: { state: 'logged-in', at: NOW },
    steam: { state: 'logged-out', at: NOW },
    gog: { state: 'logged-in', at: NOW },
  });
});

test('an error or a simulation result says nothing about the session and keeps the last known login', async () => {
  const t = setup({ offers: { epic: [offer('epic', 'a')], steam: [offer('steam', 's')] },
    claimResult: (off) => ({ status: off.platform === 'epic' ? 'error' : 'dry-run' }) });
  await t.store.setLogin('epic', { state: 'logged-in', at: 1 });
  await cycle.run(t.deps, {});
  assert.deepEqual(await t.store.getLogins(), { epic: { state: 'logged-in', at: 1 } });
});
