// Service worker : colle ensemble l'alarme, le cycle, les onglets de claim et le popup. Aucune logique métier ici.
importScripts(
  'lib/constants.js',
  'lib/policy.js',
  'lib/store.js',
  'lib/discover-epic.js',
  'lib/discover-steam.js',
  'lib/discover-gog.js',
  'lib/logins.js',
  'lib/cycle.js',
  'lib/claim-tab.js',
);

(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const C = FGC.constants;

  const FIRST_ALARM_DELAY_MIN = 2;
  const store = FGC.store.create(chrome.storage.local);
  const claimTab = FGC.claimTab.create({ chromeApi: chrome });
  let running = false;
  let checking = false;

  function notify({ title, message }) {
    return new Promise((resolve) => {
      chrome.notifications.create(
        { type: 'basic', iconUrl: chrome.runtime.getURL('icons/128.png'), title, message },
        () => { void chrome.runtime.lastError; resolve(); },
      );
    });
  }

  const deps = {
    store,
    discoverers: {
      epic: (settings) => FGC.discoverEpic.fetchOffers(settings),
      steam: (settings) => FGC.discoverSteam.fetchOffers(settings),
      gog: (settings) => FGC.discoverGog.fetchOffers(settings),
    },
    claim: (offer, opts) => claimTab.claim(offer, opts),
    notify,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };

  async function runCycle(reason) {
    if (running) return { skipped: 'locked', platforms: {} };
    running = true;
    try {
      return await FGC.cycle.run(deps, { reason });
    } finally {
      running = false;
    }
  }

  // « Vérifier mes connexions » : jamais en même temps qu'un cycle (verrou partagé dans lib/logins.js).
  async function checkLogins() {
    if (running || checking) return { skipped: 'locked', platforms: {} };
    checking = true;
    try {
      return await FGC.logins.run({
        store,
        claim: (offer, opts) => claimTab.claim(offer, opts),
        now: () => Date.now(),
      });
    } finally {
      checking = false;
    }
  }

  // L'alarme suit l'intervalle des réglages ; on ne la recrée que si elle a changé.
  async function ensureAlarm() {
    const settings = await store.getSettings();
    const period = settings.intervalHours * 60;
    const existing = await chrome.alarms.get(C.ALARM_NAME);
    if (!existing || existing.periodInMinutes !== period) {
      chrome.alarms.create(C.ALARM_NAME, { delayInMinutes: FIRST_ALARM_DELAY_MIN, periodInMinutes: period });
    }
  }

  async function getState() {
    const now = Date.now();
    const [settings, history, platformStates, lastRun, locked, logins] = await Promise.all([
      store.getSettings(), store.getHistory(), store.getPlatformStates(), store.getLastRun(), store.isLocked(now),
      store.getLogins(),
    ]);
    return { settings, history, platformStates, lastRun, logins, running: running || checking || locked, checkingLogins: checking };
  }

  // Ce worker vient de démarrer : un verrou encore posé date d'un worker mort (navigateur fermé, extension
  // rechargée) en plein cycle. Sans ce nettoyage il bloquerait les cycles jusqu'à LOCK_TTL_MS.
  async function releaseStaleLock() {
    if (!running) await store.releaseLock();
  }

  chrome.runtime.onInstalled.addListener(async (details) => {
    await releaseStaleLock();
    if (details && details.reason === 'install') {
      // Première installation : on commence en simulation, le temps de vérifier que les pages se lisent bien.
      await store.saveSettings({ dryRun: true });
      await notify({
        title: 'Free Games Perso installée',
        message: 'Mode simulation actif : rien n’est cliqué. Ouvre le popup pour passer en réel quand tu veux.',
      });
    }
    await ensureAlarm();
  });

  chrome.runtime.onStartup.addListener(async () => {
    await releaseStaleLock();
    await ensureAlarm();
    const [settings, lastRun] = await Promise.all([store.getSettings(), store.getLastRun()]);
    const due = !lastRun || Date.now() - lastRun.at >= settings.intervalHours * 60 * 60 * 1000;
    if (due) await runCycle('startup');
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === C.ALARM_NAME) runCycle('alarm');
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) return ensureAlarm();
  });

  chrome.tabs.onRemoved.addListener((tabId) => claimTab.onTabRemoved(tabId));

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return;
    // Le popup et les options n'ont pas d'onglet : une page web (ou un script de page) ne peut pas piloter le cycle.
    const fromExtensionPage = !sender || !sender.tab;
    if (msg.type === 'fgc:runNow') {
      if (!fromExtensionPage) return;
      runCycle('manual');
      sendResponse({ started: true });
      return;
    }
    if (msg.type === 'fgc:checkLogins') {
      if (!fromExtensionPage) return;
      checkLogins();
      sendResponse({ started: true });
      return;
    }
    if (msg.type === 'fgc:getState') {
      if (!fromExtensionPage) return;
      getState().then(sendResponse);
      return true;
    }
    const reply = claimTab.onMessage(msg, sender);
    if (reply !== undefined) sendResponse(reply);
  });
})();
