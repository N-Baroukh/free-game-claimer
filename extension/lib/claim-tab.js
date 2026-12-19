// Ouvre un onglet par offre, attend le verdict du script de page, puis le referme.
// Seuls les onglets ouverts ici sont « de claim » : c'est ce qui empêche les scripts de page d'agir pendant
// ta navigation normale (voir `fgc:hello`).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  const C = typeof require === 'function' ? require('./constants.js') : FGC.constants;
  const S = C.STATUS;
  // Chaque mode n'accepte que ses propres verdicts : un claim ne peut pas répondre « connecté », ni l'inverse.
  const ALLOWED = {
    claim: new Set([S.CLAIMED, S.OWNED, S.NEEDS_LOGIN, S.NEEDS_HUMAN, S.UNAVAILABLE, S.ERROR, S.DRY_RUN]),
    login: new Set([S.LOGGED_IN, S.NEEDS_LOGIN, S.NEEDS_HUMAN, S.ERROR]),
  };
  const DEFAULT_TIMEOUT_MS = 2 * 60 * 1000; // sans durée explicite, jamais un délai de 0 ms

  function create({
    chromeApi,
    setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
    clearTimeoutImpl = (h) => clearTimeout(h),
  }) {
    const pending = new Map(); // tabId -> { offer, dryRun, mode, resolve, timer }

    // On ne fait pas confiance à la forme de ce que renvoie une page.
    function normalize(result, mode) {
      if (!result || !ALLOWED[mode].has(result.status)) {
        return { status: S.ERROR, note: 'résultat invalide reçu de la page' };
      }
      const out = { status: result.status };
      if (typeof result.note === 'string' && result.note) out.note = result.note.slice(0, 300);
      return out;
    }

    function finish(tabId, result, { closeTab = true } = {}) {
      const entry = pending.get(tabId);
      if (!entry) return false;
      pending.delete(tabId);
      clearTimeoutImpl(entry.timer);
      if (closeTab) Promise.resolve(chromeApi.tabs.remove(tabId)).catch(() => {});
      entry.resolve(result);
      return true;
    }

    async function claim(offer, { dryRun = false, timeoutMs = DEFAULT_TIMEOUT_MS, mode: requested } = {}) {
      const mode = requested === 'login' ? 'login' : 'claim';
      let tab;
      try {
        tab = await chromeApi.tabs.create({ url: offer.url, active: false });
      } catch (e) {
        return { status: S.ERROR, note: `onglet impossible à ouvrir : ${(e && e.message) || e}` };
      }
      return new Promise((resolve) => {
        const timer = setTimeoutImpl(
          () => finish(tab.id, { status: S.ERROR, note: 'délai dépassé : la page n’a pas répondu' }),
          timeoutMs,
        );
        pending.set(tab.id, { offer, dryRun, mode, resolve, timer });
      });
    }

    function onMessage(msg, sender) {
      const tabId = sender && sender.tab ? sender.tab.id : undefined;
      const entry = tabId === undefined ? undefined : pending.get(tabId);
      switch (msg && msg.type) {
        case 'fgc:hello':
          return entry ? { claim: true, offer: entry.offer, dryRun: entry.dryRun, mode: entry.mode } : { claim: false };
        case 'fgc:result':
          if (entry) finish(tabId, normalize(msg.result, entry.mode));
          return { ok: Boolean(entry) };
        case 'fgc:attention':
          if (entry) {
            Promise.resolve(chromeApi.tabs.update(tabId, { active: true })).catch(() => {});
            Promise.resolve(chromeApi.windows.update(sender.tab.windowId, { focused: true, drawAttention: true })).catch(() => {});
          }
          return { ok: Boolean(entry) };
        case 'fgc:ping':
          return { ok: true };
        default:
          return undefined;
      }
    }

    // Si l'utilisateur ferme l'onglet avant la fin, on le sait par l'événement de fermeture.
    function onTabRemoved(tabId) {
      finish(tabId, { status: S.NEEDS_HUMAN, note: 'onglet fermé avant la fin' }, { closeTab: false });
    }

    return { claim, onMessage, onTabRemoved };
  }

  FGC.claimTab = { create };
  if (typeof module === 'object' && module.exports) module.exports = FGC.claimTab;
})(globalThis);
