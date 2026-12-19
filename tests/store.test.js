'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SETTINGS, LOCK_TTL_MS } = require('../extension/lib/constants.js');
const store = require('../extension/lib/store.js');

function fakeArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = data[k];
      return out;
    },
    async set(obj) { Object.assign(data, obj); },
  };
}

test('getSettings: empty storage gives the defaults', async () => {
  const s = store.create(fakeArea());
  assert.deepEqual(await s.getSettings(), DEFAULT_SETTINGS);
});

test('getSettings: corrupted storage falls back to the defaults', async () => {
  const s = store.create(fakeArea({ settings: 42 }));
  assert.deepEqual(await s.getSettings(), DEFAULT_SETTINGS);
});

test('getSettings: out-of-range values are brought back to valid ones', async () => {
  const s = store.create(fakeArea({ settings: { intervalHours: 9999, epicCountry: 'france', notifications: 'yes' } }));
  const got = await s.getSettings();
  assert.equal(got.intervalHours, 24);
  assert.equal(got.epicCountry, DEFAULT_SETTINGS.epicCountry);
  assert.equal(got.notifications, DEFAULT_SETTINGS.notifications);
});

test('saveSettings: merges platforms without erasing the others', async () => {
  const s = store.create(fakeArea());
  const saved = await s.saveSettings({ platforms: { gog: false } });
  assert.deepEqual(saved.platforms, { epic: true, steam: true, gog: false });
  assert.deepEqual((await s.getSettings()).platforms, { epic: true, steam: true, gog: false });
});

test('saveSettings: normalises the country to upper case', async () => {
  const s = store.create(fakeArea());
  assert.equal((await s.saveSettings({ epicCountry: 'de' })).epicCountry, 'DE');
});

test('history: empty by default, round-trips, and ignores corrupted data', async () => {
  const area = fakeArea();
  const s = store.create(area);
  assert.deepEqual(await s.getHistory(), []);
  await s.saveHistory([{ key: 'k' }]);
  assert.deepEqual(await s.getHistory(), [{ key: 'k' }]);
  area.data.history = 'oops';
  assert.deepEqual(await s.getHistory(), []);
});

test('platform states and last run round-trip', async () => {
  const s = store.create(fakeArea());
  assert.deepEqual(await s.getPlatformStates(), {});
  await s.setPlatformState('epic', { state: 'needs-login', note: 'x', at: 5 });
  await s.setPlatformState('gog', { state: 'ok', at: 6 });
  assert.deepEqual(await s.getPlatformStates(), {
    epic: { state: 'needs-login', note: 'x', at: 5 },
    gog: { state: 'ok', at: 6 },
  });
  assert.equal(await s.getLastRun(), null);
  await s.setLastRun({ at: 7, reason: 'alarm' });
  assert.deepEqual(await s.getLastRun(), { at: 7, reason: 'alarm' });
});

test('lock: second acquire fails, a stale lock is taken over, release frees it', async () => {
  const s = store.create(fakeArea());
  assert.equal(await s.acquireLock(1000), true);
  assert.equal(await s.acquireLock(2000), false);
  assert.equal(await s.acquireLock(1000 + LOCK_TTL_MS + 1), true);
  await s.releaseLock();
  assert.equal(await s.acquireLock(1000 + LOCK_TTL_MS + 2), true);
});

test('isLocked: true while a fresh lock is held, false when free or stale', async () => {
  const s = store.create(fakeArea());
  assert.equal(await s.isLocked(1000), false);
  await s.acquireLock(1000);
  assert.equal(await s.isLocked(2000), true);
  assert.equal(await s.isLocked(1000 + LOCK_TTL_MS + 1), false);
  await s.releaseLock();
  assert.equal(await s.isLocked(2000), false);
});

test('logins: empty by default, stored per platform, other platforms untouched', async () => {
  const s = store.create(fakeArea());
  assert.deepEqual(await s.getLogins(), {});
  await s.setLogin('epic', { state: 'logged-in', at: 5 });
  await s.setLogin('gog', { state: 'logged-out', at: 6 });
  await s.setLogin('epic', { state: 'logged-out', at: 7 });
  assert.deepEqual(await s.getLogins(), {
    epic: { state: 'logged-out', at: 7 },
    gog: { state: 'logged-out', at: 6 },
  });
});

test('logins: a corrupted stored value reads as empty', async () => {
  const s = store.create(fakeArea({ logins: 'nope' }));
  assert.deepEqual(await s.getLogins(), {});
});
