'use strict';
// Charge background.js tel qu'un navigateur le ferait (script classique, importScripts, aucun `require`
// ni `module`) avec un faux chrome. Prouve que les fichiers de lib/ se branchent bien sur FGC.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fakeArea } = require('./helpers.js');

const EXT = path.join(__dirname, '..', 'extension');

function loadBackground({ alarm } = {}) {
  const listeners = { alarm: [], message: [], installed: [], startup: [], tabRemoved: [], storageChanged: [] };
  const created = { alarms: [], tabs: [], notifications: [] };
  const area = fakeArea();
  const add = (list) => ({ addListener: (f) => list.push(f) });
  const chrome = {
    runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}`,
      onMessage: add(listeners.message), onInstalled: add(listeners.installed), onStartup: add(listeners.startup) },
    alarms: {
      create: (name, info) => { created.alarms.push([name, info]); },
      get: async () => alarm,
      onAlarm: add(listeners.alarm),
    },
    storage: { local: area, onChanged: add(listeners.storageChanged) },
    tabs: {
      create: async (p) => { created.tabs.push(p); return { id: 1, windowId: 1 }; },
      remove: async () => {}, update: async () => {},
      onRemoved: add(listeners.tabRemoved),
    },
    windows: { update: async () => {} },
    notifications: { create: (opts, cb) => { created.notifications.push(opts); if (cb) cb('id'); } },
  };
  const ctx = vm.createContext({
    chrome, console, setTimeout, clearTimeout, URL,
    fetch: async () => { throw new Error('pas de réseau dans ce test'); },
  });
  ctx.importScripts = (...files) => {
    for (const f of files) vm.runInContext(fs.readFileSync(path.join(EXT, f), 'utf8'), ctx, { filename: f });
  };
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  const send = (msg, sender = {}) => new Promise((resolve) => {
    // Les objets créés dans le contexte vm ont un autre prototype : on compare des copies JSON.
    const reply = (value) => resolve(value === undefined ? value : JSON.parse(JSON.stringify(value)));
    const keepOpen = listeners.message[0](msg, sender, reply);
    if (!keepOpen) setImmediate(() => resolve('(aucune réponse)'));
  });
  return { chrome, listeners, created, area, send, ctx };
}

test('loads without error and registers every listener it needs', () => {
  const b = loadBackground();
  for (const name of ['alarm', 'message', 'installed', 'startup', 'tabRemoved', 'storageChanged']) {
    assert.equal(b.listeners[name].length, 1, name);
  }
});

test('fgc:getState from the popup returns the default settings', async () => {
  const b = loadBackground();
  const state = await b.send({ type: 'fgc:getState' });
  assert.equal(state.settings.intervalHours, 6);
  assert.deepEqual(state.history, []);
  assert.equal(state.running, false);
});

test('popup-only messages are refused when they come from a web page tab', async () => {
  const b = loadBackground();
  assert.equal(await b.send({ type: 'fgc:getState' }, { tab: { id: 3 } }), '(aucune réponse)');
  assert.equal(await b.send({ type: 'fgc:runNow' }, { tab: { id: 3 } }), '(aucune réponse)');
});

test('fgc:hello from a tab the extension did not open is told not to claim', async () => {
  const b = loadBackground();
  assert.deepEqual(await b.send({ type: 'fgc:hello' }, { tab: { id: 77, windowId: 1 } }), { claim: false });
});

test('first install: starts in simulation and creates the 6 h alarm', async () => {
  const b = loadBackground();
  await b.listeners.installed[0]({ reason: 'install' });
  assert.equal((await b.area.get('settings')).settings.dryRun, true);
  const [name, info] = b.created.alarms[0];
  assert.equal(name, 'fgc-cycle');
  assert.equal(info.periodInMinutes, 360);
  assert.ok(info.delayInMinutes >= 1);
  assert.equal(b.created.notifications.length, 1);
  assert.match(b.created.notifications[0].message, /simulation/i);
});

test('an update does not switch simulation back on', async () => {
  const b = loadBackground();
  await b.area.set({ settings: { dryRun: false } });
  await b.listeners.installed[0]({ reason: 'update' });
  assert.equal((await b.area.get('settings')).settings.dryRun, false);
  assert.equal(b.created.notifications.length, 0);
});

test('the alarm is not recreated when it already has the right period', async () => {
  const b = loadBackground({ alarm: { name: 'fgc-cycle', periodInMinutes: 360 } });
  await b.listeners.startup[0]();
  assert.deepEqual(b.created.alarms, []);
});

test('changing the interval recreates the alarm with the new period', async () => {
  const b = loadBackground({ alarm: { name: 'fgc-cycle', periodInMinutes: 360 } });
  await b.area.set({ settings: { intervalHours: 2 } });
  await b.listeners.storageChanged[0]({ settings: {} }, 'local');
  assert.equal(b.created.alarms[0][1].periodInMinutes, 120);
});

test('fgc:runNow starts a cycle without waiting for it', async () => {
  const b = loadBackground();
  assert.deepEqual(await b.send({ type: 'fgc:runNow' }), { started: true });
});

test('browser start: a lock left by the previous session does not block the startup cycle', async () => {
  const b = loadBackground();
  await b.area.set({ lock: { at: Date.now() } }); // le navigateur a été fermé en plein cycle
  await b.listeners.startup[0]();
  assert.ok((await b.area.get('lastRun')).lastRun, 'the startup cycle must have run');
});

test('extension reload or update: a lock left by the old worker is released', async () => {
  const b = loadBackground();
  await b.area.set({ lock: { at: Date.now() } });
  await b.listeners.installed[0]({ reason: 'update' });
  assert.equal((await b.area.get('lock')).lock, null);
});

const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error('délai du test dépassé');
    await new Promise((r) => setImmediate(r));
  }
};

test('fgc:checkLogins opens one login tab per platform and records each verdict, without touching the history', async () => {
  const b = loadBackground();
  assert.deepEqual(await b.send({ type: 'fgc:checkLogins' }), { started: true });
  const verdicts = ['logged-in', 'needs-login', 'logged-in'];
  for (let i = 0; i < verdicts.length; i++) {
    await until(() => b.created.tabs.length === i + 1);
    const tab = { tab: { id: 1, windowId: 1 } };
    const hello = await b.send({ type: 'fgc:hello' }, tab);
    assert.equal(hello.claim, true);
    assert.equal(hello.mode, 'login');
    await b.send({ type: 'fgc:result', result: { status: verdicts[i] } }, tab);
  }
  await until(async () => ((await b.area.get('logins')).logins || {}).gog);
  assert.deepEqual(b.created.tabs.map((t) => t.url), [
    'https://store.epicgames.com/en-US/?lang=en-US',
    'https://store.steampowered.com/?l=english',
    'https://www.gog.com/en/',
  ]);
  assert.ok(b.created.tabs.every((t) => t.active === false));
  const saved = (await b.area.get('logins')).logins;
  assert.deepEqual([saved.epic.state, saved.steam.state, saved.gog.state], ['logged-in', 'logged-out', 'logged-in']);
  assert.equal((await b.area.get('history')).history, undefined);
  const state = await b.send({ type: 'fgc:getState' });
  assert.equal(state.checkingLogins, false);
  assert.equal(state.logins.steam.state, 'logged-out');
});

test('fgc:checkLogins is refused when it comes from a web page tab', async () => {
  const b = loadBackground();
  assert.equal(await b.send({ type: 'fgc:checkLogins' }, { tab: { id: 5, windowId: 1 } }), '(aucune réponse)');
  assert.equal(b.created.tabs.length, 0);
});

test('fgc:getState reports no login information before any check', async () => {
  const b = loadBackground();
  const state = await b.send({ type: 'fgc:getState' });
  assert.deepEqual(state.logins, {});
  assert.equal(state.checkingLogins, false);
});
