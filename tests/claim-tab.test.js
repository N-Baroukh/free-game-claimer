'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const claimTab = require('../extension/lib/claim-tab.js');

const OFFER = { key: 'epic:p/a', platform: 'epic', title: 'Alpha', url: 'https://store.epicgames.com/en-US/p/a?lang=en-US' };
const tick = () => new Promise((r) => setImmediate(r));

function fakeChrome({ createFails = false } = {}) {
  const calls = { create: [], remove: [], update: [], windowsUpdate: [] };
  let nextId = 10;
  const api = {
    tabs: {
      create: async (p) => {
        if (createFails) throw new Error('pas de fenêtre');
        calls.create.push(p);
        return { id: nextId++, windowId: 7 };
      },
      remove: async (id) => { calls.remove.push(id); },
      update: async (id, p) => { calls.update.push([id, p]); },
    },
    windows: { update: async (id, p) => { calls.windowsUpdate.push([id, p]); } },
  };
  return { api, calls };
}

function fakeTimers() {
  const timers = [];
  return {
    timers,
    set: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; },
    clear: (h) => { timers[h].cleared = true; },
    fire: (i = 0) => { if (!timers[i].cleared) timers[i].fn(); },
  };
}

function setup(opts) {
  const chrome = fakeChrome(opts);
  const timers = fakeTimers();
  const ct = claimTab.create({ chromeApi: chrome.api, setTimeoutImpl: timers.set, clearTimeoutImpl: timers.clear });
  return { ...chrome, timers, ct };
}

const from = (tabId, windowId = 7) => ({ tab: { id: tabId, windowId } });

test('claim opens an inactive tab on the offer and arms the timeout', async () => {
  const t = setup();
  t.ct.claim(OFFER, { dryRun: false, timeoutMs: 5000 });
  await tick();
  assert.deepEqual(t.calls.create, [{ url: OFFER.url, active: false }]);
  assert.equal(t.timers.timers[0].ms, 5000);
});

test('hello: only the tab the extension opened is told to claim', async () => {
  const t = setup();
  t.ct.claim(OFFER, { dryRun: true, timeoutMs: 5000 });
  await tick();
  assert.deepEqual(t.ct.onMessage({ type: 'fgc:hello' }, from(999)), { claim: false });
  assert.deepEqual(t.ct.onMessage({ type: 'fgc:hello' }, {}), { claim: false });
  assert.deepEqual(t.ct.onMessage({ type: 'fgc:hello' }, from(10)), { claim: true, offer: OFFER, dryRun: true, mode: 'claim' });
});

test('hello: a login check tells the page to only read the session, anything else falls back to claim', async () => {
  const t = setup();
  t.ct.claim(OFFER, { mode: 'login', timeoutMs: 5000 });
  t.ct.claim(OFFER, { mode: 'nonsense', timeoutMs: 5000 });
  await tick();
  assert.equal(t.ct.onMessage({ type: 'fgc:hello' }, from(10)).mode, 'login');
  assert.equal(t.ct.onMessage({ type: 'fgc:hello' }, from(11)).mode, 'claim');
});

test('result: the logged-in verdict of a login check is accepted as is', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { mode: 'login', timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'logged-in' } }, from(10));
  assert.deepEqual(await p, { status: 'logged-in' });
});

test('result: resolves the claim, closes the tab, cancels the timeout', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'claimed', note: 'ok' } }, from(10));
  assert.deepEqual(await p, { status: 'claimed', note: 'ok' });
  assert.deepEqual(t.calls.remove, [10]);
  assert.equal(t.timers.timers[0].cleared, true);
});

test('timeout: a tab that never answers resolves as an error and is closed', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.timers.fire(0);
  const result = await p;
  assert.equal(result.status, 'error');
  assert.match(result.note, /délai/);
  assert.deepEqual(t.calls.remove, [10]);
});

test('the user closing the tab resolves as needs-human, without closing it again', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onTabRemoved(10);
  const result = await p;
  assert.equal(result.status, 'needs-human');
  assert.match(result.note, /fermé/);
  assert.deepEqual(t.calls.remove, []);
});

test('a late or foreign result is ignored without throwing', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'claimed' } }, from(555)); // autre onglet
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'claimed' } }, from(10));
  await p;
  assert.doesNotThrow(() => t.ct.onMessage({ type: 'fgc:result', result: { status: 'error' } }, from(10)));
  assert.doesNotThrow(() => t.ct.onTabRemoved(10));
});

test('an invalid result status is turned into an error', async () => {
  const t = setup();
  const p = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'hacked' } }, from(10));
  assert.equal((await p).status, 'error');
});

test('attention: brings the tab and its window forward', async () => {
  const t = setup();
  t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:attention', note: 'captcha' }, from(10, 7));
  assert.deepEqual(t.calls.update, [[10, { active: true }]]);
  assert.deepEqual(t.calls.windowsUpdate, [[7, { focused: true, drawAttention: true }]]);
});

test('attention from a tab the extension did not open does nothing', async () => {
  const t = setup();
  t.ct.onMessage({ type: 'fgc:attention' }, from(42));
  assert.deepEqual(t.calls.update, []);
});

test('ping is acknowledged; unknown messages are not handled', () => {
  const t = setup();
  assert.deepEqual(t.ct.onMessage({ type: 'fgc:ping' }, from(1)), { ok: true });
  assert.equal(t.ct.onMessage({ type: 'autre' }, from(1)), undefined);
});

test('if the tab cannot be opened, the claim resolves as an error', async () => {
  const t = setup({ createFails: true });
  const result = await t.ct.claim(OFFER, { timeoutMs: 5000 });
  assert.equal(result.status, 'error');
  assert.match(result.note, /pas de fenêtre/);
});

test('two claims one after the other do not interfere', async () => {
  const t = setup();
  const first = t.ct.claim(OFFER, { timeoutMs: 5000 });
  await tick();
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'claimed' } }, from(10));
  await first;
  const second = t.ct.claim({ ...OFFER, key: 'epic:p/b' }, { timeoutMs: 5000 });
  await tick();
  assert.deepEqual(t.ct.onMessage({ type: 'fgc:hello' }, from(10)), { claim: false });
  assert.equal(t.ct.onMessage({ type: 'fgc:hello' }, from(11)).offer.key, 'epic:p/b');
  t.ct.onMessage({ type: 'fgc:result', result: { status: 'already-owned' } }, from(11));
  assert.equal((await second).status, 'already-owned');
});

test('claim without an explicit timeout still arms a real one, never an immediate 0 ms', async () => {
  const t = setup();
  t.ct.claim(OFFER, { dryRun: false });
  await tick();
  assert.ok(t.timers.timers[0].ms >= 60 * 1000, `timeout was ${t.timers.timers[0].ms} ms`);
});

test('result: each mode only accepts its own verdicts', async () => {
  const claim = setup();
  const pc = claim.ct.claim(OFFER, { mode: 'claim', timeoutMs: 5000 });
  await tick();
  claim.ct.onMessage({ type: 'fgc:result', result: { status: 'logged-in' } }, from(10));
  assert.equal((await pc).status, 'error');

  const login = setup();
  const pl = login.ct.claim(OFFER, { mode: 'login', timeoutMs: 5000 });
  await tick();
  login.ct.onMessage({ type: 'fgc:result', result: { status: 'claimed' } }, from(10));
  assert.equal((await pl).status, 'error');

  const ok = setup();
  const po = ok.ct.claim(OFFER, { mode: 'login', timeoutMs: 5000 });
  await tick();
  ok.ct.onMessage({ type: 'fgc:result', result: { status: 'needs-login', note: 'x' } }, from(10));
  assert.deepEqual(await po, { status: 'needs-login', note: 'x' });
});
