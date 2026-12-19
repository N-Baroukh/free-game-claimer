// Un cycle : pour chaque plateforme active, lister les offres, réclamer les nouvelles, noter le résultat.
// Toutes les dépendances sont injectées (stockage, découverte, claim, notification, horloge) : voir tests/cycle.test.js.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  const C = typeof require === 'function' ? require('./constants.js') : FGC.constants;
  const policy = typeof require === 'function' ? require('./policy.js') : FGC.policy;
  const logins = typeof require === 'function' ? require('./logins.js') : FGC.logins;
  const S = C.STATUS;

  // Du plus grave au moins grave : l'état d'une plateforme est celui de son pire résultat.
  const RANK = { ok: 0, error: 1, 'needs-human': 2, 'needs-login': 3 };
  const describe = (e) => String((e && e.message) || e);

  async function run(deps, opts = {}) {
    const { store, discoverers, claim, notify, now, sleep } = deps;
    const startedAt = now();
    if (!(await store.acquireLock(startedAt))) return { skipped: 'locked', platforms: {} };

    try {
      const settings = await store.getSettings();
      const enabled = C.PLATFORMS.filter((p) => settings.platforms[p]);
      if (!enabled.length) return { skipped: 'disabled', platforms: {} };

      let history = await store.getHistory();
      const platforms = {};

      for (const p of enabled) {
        const info = { state: 'ok', results: [] };
        platforms[p] = info;
        const worsen = (state) => { if (RANK[state] > RANK[info.state]) info.state = state; };

        let offers = [];
        try {
          offers = await discoverers[p](settings);
        } catch (e) {
          info.state = 'error';
          info.note = describe(e);
        }

        let attempted = false;
        for (const offer of offers) {
          if (!policy.shouldAttempt(history.find((e) => e.key === offer.key))) continue;
          if (attempted) await sleep(C.PAUSE_BETWEEN_CLAIMS_MS);
          attempted = true;

          let result;
          try {
            result = await claim(offer, { dryRun: settings.dryRun, timeoutMs: C.TAB_TIMEOUT_MS[p] });
          } catch (e) {
            result = { status: S.ERROR, note: describe(e) };
          }

          history = policy.applyResult(history, offer, result, now());
          await store.saveHistory(history);
          // Un claim réussi (ou « déjà possédé ») prouve la session ; « connexion requise » la contredit.
          const login = logins.fromClaimStatus(result.status, now());
          if (login) await store.setLogin(p, login);
          info.results.push({ key: offer.key, title: offer.title, status: result.status });
          if (result.note && !info.note) info.note = result.note;

          if (result.status === S.NEEDS_LOGIN) { worsen('needs-login'); break; }
          if (result.status === S.NEEDS_HUMAN) worsen('needs-human');
          if (result.status === S.ERROR) worsen('error');
        }

        const saved = { state: info.state, at: now() };
        if (info.note) saved.note = info.note;
        await store.setPlatformState(p, saved);
      }

      await store.setLastRun({ at: startedAt, reason: opts.reason || 'manual' });

      const report = { platforms };
      const message = policy.summarize(report);
      if (message && settings.notifications) {
        try {
          await notify(message);
        } catch (e) {
          // Une notification perdue ne doit pas faire échouer le cycle.
        }
      }
      return report;
    } finally {
      await store.releaseLock();
    }
  }

  FGC.cycle = { run };
  if (typeof module === 'object' && module.exports) module.exports = FGC.cycle;
})(globalThis);
