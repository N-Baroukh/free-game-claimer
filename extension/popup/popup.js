// Popup : affiche l'état renvoyé par le service worker. Tout le texte passe par textContent (jamais innerHTML).
(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const C = FGC.constants;
  const F = FGC.format;
  const store = FGC.store.create(chrome.storage.local);

  const HISTORY_SHOWN = 20;
  const $ = (id) => document.getElementById(id);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderPlatforms(state) {
    const list = $('platforms');
    list.replaceChildren();
    const logins = state.logins || {};
    for (const platform of C.PLATFORMS) {
      const enabled = state.settings.platforms[platform];
      const info = state.platformStates[platform];
      const login = logins[platform];
      const row = el('li', 'row stack');
      row.append(el('span', 'name', F.platformLabel(platform)));
      if (!enabled) {
        row.append(el('span', 'tag off', 'Désactivée'));
        list.append(row);
        continue;
      }
      // Connexion : ce que la dernière vérification (ou le dernier claim) a lu. Passage : ce qu'a donné le dernier cycle.
      const loginTag = el('span', `tag ${login ? login.state : 'unknown'}`, F.loginLabel(login));
      if (login && login.note) loginTag.title = login.note;
      row.append(loginTag);
      if (info) row.append(el('span', `tag${info.state !== 'ok' ? ` ${info.state}` : ''}`, F.stateLabel(info.state)));
      const details = [];
      if (login) details.push(`connexion vérifiée ${F.ago(login.at, Date.now())}`);
      if (info) details.push(`dernier passage ${F.ago(info.at, Date.now())}`);
      if (details.length) {
        const text = details.join(' · ');
        row.append(el('span', 'muted', text.charAt(0).toUpperCase() + text.slice(1)));
      }
      list.append(row);
    }
  }

  function renderHistory(state) {
    const list = $('history');
    list.replaceChildren();
    const entries = F.recentHistory(state.history, HISTORY_SHOWN);
    $('history-empty').hidden = entries.length > 0;
    for (const entry of entries) {
      const row = el('li', 'row stack');
      row.append(el('span', 'name', entry.title || entry.key));
      row.append(el('span', `tag ${entry.status}`, F.statusLabel(entry.status)));
      row.append(el('span', 'muted', `${F.platformLabel(entry.platform)} · ${F.ago(entry.at, Date.now())}`));
      if (entry.note) row.title = entry.note;
      list.append(row);
    }
  }

  function render(state) {
    $('dry-banner').hidden = !state.settings.dryRun;
    renderPlatforms(state);
    renderHistory(state);
    const run = $('run-now');
    run.disabled = state.running;
    run.textContent = state.running && !state.checkingLogins ? 'Vérification en cours…' : 'Vérifier maintenant';
    const logins = $('check-logins');
    logins.disabled = state.running;
    logins.textContent = state.checkingLogins ? 'Vérification des connexions…' : 'Vérifier mes connexions';
    const last = state.lastRun;
    $('last-run').textContent = last ? `Dernière vérification : ${F.ago(last.at, Date.now())}` : 'Pas encore de vérification.';
  }

  function load() {
    chrome.runtime.sendMessage({ type: 'fgc:getState' }, (state) => {
      void chrome.runtime.lastError;
      if (state) render(state);
    });
  }

  $('run-now').addEventListener('click', () => {
    $('run-now').disabled = true;
    chrome.runtime.sendMessage({ type: 'fgc:runNow' }, () => {
      void chrome.runtime.lastError;
      setTimeout(load, 500);
    });
  });
  $('check-logins').addEventListener('click', () => {
    $('check-logins').disabled = true;
    chrome.runtime.sendMessage({ type: 'fgc:checkLogins' }, () => {
      void chrome.runtime.lastError;
      setTimeout(load, 500);
    });
  });
  $('go-live').addEventListener('click', async () => {
    await store.saveSettings({ dryRun: false });
    load();
  });
  $('options').addEventListener('click', () => chrome.runtime.openOptionsPage());

  load();
  setInterval(load, 3000); // suit un cycle en cours sans rouvrir le popup
})();
