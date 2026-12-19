// « Vérifier mes connexions » : ouvre la page d'accueil de chaque plateforme active, lit l'état de connexion, le note.
// Même schéma que cycle.js : dépendances injectées (stockage, onglets, horloge), voir tests/logins.test.js.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  const C = typeof require === 'function' ? require('./constants.js') : FGC.constants;
  const S = C.STATUS;
  const describe = (e) => String((e && e.message) || e);

  const loginOffer = (platform) => ({
    key: `login:${platform}`,
    platform,
    title: 'Vérification de connexion',
    url: C.LOGIN_URLS[platform],
  });

  // Le verdict d'un onglet de vérification. Un contrôle de sécurité ou une page illisible laisse l'état « indéterminé »
  // (surtout pas « déconnecté » : on ne prétend pas savoir).
  function toLogin(result, at) {
    if (result && result.status === S.LOGGED_IN) return { state: 'logged-in', at };
    if (result && result.status === S.NEEDS_LOGIN) return { state: 'logged-out', at };
    const entry = { state: 'unknown', at };
    if (result && typeof result.note === 'string' && result.note) entry.note = result.note;
    return entry;
  }

  // Ce qu'un résultat de claim prouve sur la session. Une erreur ou une simulation ne prouve rien : null.
  function fromClaimStatus(status, at) {
    if (status === S.CLAIMED || status === S.OWNED) return { state: 'logged-in', at };
    if (status === S.NEEDS_LOGIN) return { state: 'logged-out', at };
    return null;
  }

  async function run({ store, claim, now }) {
    if (!(await store.acquireLock(now()))) return { skipped: 'locked', platforms: {} };
    try {
      const settings = await store.getSettings();
      const enabled = C.PLATFORMS.filter((p) => settings.platforms[p]);
      if (!enabled.length) return { skipped: 'disabled', platforms: {} };

      const platforms = {};
      for (const p of enabled) {
        let result;
        try {
          result = await claim(loginOffer(p), { mode: 'login', timeoutMs: C.LOGIN_TIMEOUT_MS });
        } catch (e) {
          result = { status: S.ERROR, note: describe(e) };
        }
        platforms[p] = toLogin(result, now());
        await store.setLogin(p, platforms[p]);
      }
      return { platforms };
    } finally {
      await store.releaseLock();
    }
  }

  FGC.logins = { run, toLogin, fromClaimStatus };
  if (typeof module === 'object' && module.exports) module.exports = FGC.logins;
})(globalThis);
