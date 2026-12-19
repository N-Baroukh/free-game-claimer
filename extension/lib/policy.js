// Règles pures : quels jeux retenter, comment tenir l'historique, quoi annoncer.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  const C = typeof require === 'function' ? require('./constants.js') : FGC.constants;
  const S = C.STATUS;

  function isSettled(status) {
    return status === S.CLAIMED || status === S.OWNED;
  }

  // Faut-il (re)tenter cette offre, d'après ce que l'historique en sait ?
  function shouldAttempt(entry) {
    if (!entry) return true;
    if (isSettled(entry.status)) return false;
    if (entry.status === S.UNAVAILABLE) return false;
    if (entry.status === S.NEEDS_LOGIN || entry.status === S.DRY_RUN) return true;
    return (entry.attempts || 0) < C.MAX_ATTEMPTS;
  }

  // Nouvelle copie de l'historique avec ce résultat. L'ordre du tableau est l'ordre chronologique.
  function applyResult(history, offer, result, now) {
    const previous = history.find((e) => e.key === offer.key);
    const counts = result.status === S.ERROR || result.status === S.NEEDS_HUMAN;
    const entry = {
      key: offer.key,
      platform: offer.platform,
      title: offer.title,
      url: offer.url,
      status: result.status,
      attempts: (previous ? previous.attempts || 0 : 0) + (counts ? 1 : 0),
      at: now,
    };
    if (result.note) entry.note = result.note;

    const next = history.filter((e) => e.key !== offer.key);
    next.push(entry);
    while (next.length > C.HISTORY_CAP) {
      const settled = next.findIndex((e) => isSettled(e.status));
      next.splice(settled === -1 ? 0 : settled, 1);
    }
    return next;
  }

  const plural = (n, one, many) => (n > 1 ? many : one);

  // Le message de fin de cycle, ou null s'il n'y a rien à dire.
  function summarize(report) {
    const claimed = [], human = [], dry = [], login = [];
    for (const [platform, info] of Object.entries((report && report.platforms) || {})) {
      if (info.state === 'needs-login') login.push(platform);
      for (const r of info.results || []) {
        if (r.status === S.CLAIMED) claimed.push(r.title);
        else if (r.status === S.NEEDS_HUMAN) human.push(r.title);
        else if (r.status === S.DRY_RUN) dry.push(r.title);
      }
    }
    if (!claimed.length && !human.length && !dry.length && !login.length) return null;

    if (dry.length) {
      const n = dry.length;
      return {
        title: `Simulation : ${n} ${plural(n, 'jeu trouvé', 'jeux trouvés')}`,
        message: `Rien n'a été cliqué. Trouvé : ${dry.join(', ')}`,
      };
    }

    const parts = [];
    if (claimed.length) parts.push(`Ajouté : ${claimed.join(', ')}`);
    if (human.length) parts.push(`${human.join(', ')} : à toi de jouer (captcha ou vérification)`);
    if (login.length) parts.push(`Connexion requise : ${login.join(', ')}`);

    let title;
    if (claimed.length) {
      const n = claimed.length;
      title = `${n} ${plural(n, 'jeu ajouté', 'jeux ajoutés')}`;
    } else {
      title = human.length ? 'Action requise' : 'Connexion requise';
    }
    return { title, message: parts.join(' · ') };
  }

  FGC.policy = { isSettled, shouldAttempt, applyResult, summarize };
  if (typeof module === 'object' && module.exports) module.exports = FGC.policy;
})(globalThis);
