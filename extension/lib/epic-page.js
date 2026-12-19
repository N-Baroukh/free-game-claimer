// Epic : décisions pures du script de page (chargé aussi dans la page, donc sans dépendance).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const REGION_GATE = /unavailable in your (platform or )?region/i;
  // Ordre de priorité : le consentement UE « I accept » vient après la confirmation mais bloque tout.
  const CONFIRM_LABELS = ['i accept', 'add to library', 'place order'];

  // Ce que montre la fiche d'un jeu, d'après un instantané lu dans la page :
  // { title, hasChallenge, gateText, gateLoading, buyLabel, signedIn }.
  // Seul le bouton « Get » mène à un claim : « Buy Now » & co ne sont JAMAIS « get » (zéro dépense).
  function classify(s) {
    if (/^just a moment/i.test(s.title || '') || s.hasChallenge) return 'securityCheck';
    if (s.signedIn === false) return 'signedOut';
    if (s.gateText) return REGION_GATE.test(s.gateText) ? 'unavailable' : 'gate';
    if (s.gateLoading) return 'loading';
    if (s.buyLabel === null || s.buyLabel === undefined) return 'unknown';
    const label = String(s.buyLabel).trim().toLowerCase();
    if (label === 'get') return 'get';
    if (label === 'in library') return 'owned';
    if (/^loading/.test(label)) return 'loading';
    return 'other';
  }

  // Parmi les boutons visibles du checkout, lequel cliquer ? Chaque label une seule fois :
  // recliquer pendant la transition annule la commande.
  function chooseConfirmLabel(labels, clicked) {
    const present = new Set(labels.map((l) => String(l).trim().toLowerCase()));
    return CONFIRM_LABELS.find((l) => present.has(l) && !clicked.has(l)) || null;
  }

  function isDeviceNotSupported(text) {
    return /not\s+(supported|compatible)/i.test(String(text || ''));
  }

  function isCaptchaSrc(src) {
    return /captcha/i.test(String(src || ''));
  }

  FGC.epicPage = { classify, chooseConfirmLabel, isDeviceNotSupported, isCaptchaSrc };
  if (typeof module === 'object' && module.exports) module.exports = FGC.epicPage;
})(globalThis);
