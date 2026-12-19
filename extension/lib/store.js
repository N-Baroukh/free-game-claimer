// Accès au stockage (chrome.storage.local ou un faux en mémoire pour les tests).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  const C = typeof require === 'function' ? require('./constants.js') : FGC.constants;

  const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  // Ramène n'importe quoi à des réglages valides : on ne garde que les clés connues.
  function sanitizeSettings(raw) {
    const d = C.DEFAULT_SETTINGS;
    const out = { ...d, platforms: { ...d.platforms } };
    if (!isPlainObject(raw)) return out;
    if (isPlainObject(raw.platforms)) {
      for (const p of C.PLATFORMS) {
        if (typeof raw.platforms[p] === 'boolean') out.platforms[p] = raw.platforms[p];
      }
    }
    if (Number.isFinite(raw.intervalHours)) {
      out.intervalHours = Math.min(24, Math.max(1, Math.round(raw.intervalHours)));
    }
    if (typeof raw.epicCountry === 'string' && /^[A-Za-z]{2}$/.test(raw.epicCountry)) {
      out.epicCountry = raw.epicCountry.toUpperCase();
    }
    if (typeof raw.notifications === 'boolean') out.notifications = raw.notifications;
    if (typeof raw.dryRun === 'boolean') out.dryRun = raw.dryRun;
    return out;
  }

  function create(area) {
    async function read(key, fallback) {
      const got = await area.get(key);
      return got && got[key] !== undefined ? got[key] : fallback;
    }
    const write = (key, value) => area.set({ [key]: value });

    async function getSettings() {
      return sanitizeSettings(await read('settings', null));
    }

    async function saveSettings(patch) {
      const current = await getSettings();
      const merged = sanitizeSettings({
        ...current,
        ...patch,
        platforms: { ...current.platforms, ...((patch && patch.platforms) || {}) },
      });
      await write('settings', merged);
      return merged;
    }

    async function getHistory() {
      const h = await read('history', []);
      return Array.isArray(h) ? h : [];
    }

    async function getPlatformStates() {
      const s = await read('platformStates', {});
      return isPlainObject(s) ? s : {};
    }

    async function setPlatformState(platform, state) {
      const states = await getPlatformStates();
      states[platform] = state;
      await write('platformStates', states);
    }

    // Dernier état de connexion connu par plateforme : { state: 'logged-in' | 'logged-out' | 'unknown', at, note? }.
    async function getLogins() {
      const l = await read('logins', {});
      return isPlainObject(l) ? l : {};
    }

    async function setLogin(platform, entry) {
      const logins = await getLogins();
      logins[platform] = entry;
      await write('logins', logins);
    }

    // Un verrou plus vieux que LOCK_TTL_MS est un reste d'un worker redémarré en plein cycle.
    async function isLocked(now) {
      const lock = await read('lock', null);
      return isPlainObject(lock) && typeof lock.at === 'number' && now - lock.at < C.LOCK_TTL_MS;
    }

    async function acquireLock(now) {
      if (await isLocked(now)) return false;
      await write('lock', { at: now });
      return true;
    }

    return {
      getSettings,
      saveSettings,
      getHistory,
      saveHistory: (h) => write('history', h),
      getPlatformStates,
      setPlatformState,
      getLogins,
      setLogin,
      getLastRun: () => read('lastRun', null),
      setLastRun: (r) => write('lastRun', r),
      isLocked,
      acquireLock,
      releaseLock: () => write('lock', null),
    };
  }

  FGC.store = { create, sanitizeSettings };
  if (typeof module === 'object' && module.exports) module.exports = FGC.store;
})(globalThis);
