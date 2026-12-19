// Valeurs partagées par le service worker, le popup et les options.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const STATUS = Object.freeze({
    CLAIMED: 'claimed',
    OWNED: 'already-owned',
    NEEDS_LOGIN: 'needs-login',
    NEEDS_HUMAN: 'needs-human',
    UNAVAILABLE: 'unavailable',
    ERROR: 'error',
    DRY_RUN: 'dry-run',
    LOGGED_IN: 'logged-in', // verdict d'une vérification de connexion, jamais d'un claim
  });

  FGC.constants = Object.freeze({
    PLATFORMS: Object.freeze(['epic', 'steam', 'gog']),
    STATUS,
    DEFAULT_SETTINGS: Object.freeze({
      platforms: Object.freeze({ epic: true, steam: true, gog: true }),
      intervalHours: 6,
      epicCountry: 'FR',
      notifications: true,
      dryRun: false,
    }),
    MAX_ATTEMPTS: 4,
    HISTORY_CAP: 200,
    LOCK_TTL_MS: 30 * 60 * 1000,
    PAUSE_BETWEEN_CLAIMS_MS: 5000,
    TAB_TIMEOUT_MS: Object.freeze({ epic: 12 * 60 * 1000, steam: 2 * 60 * 1000, gog: 2 * 60 * 1000 }),
    // Pages d'accueil ouvertes (en arrière-plan) pour lire l'état de connexion : aucun clic, aucun achat possible.
    LOGIN_URLS: Object.freeze({
      epic: 'https://store.epicgames.com/en-US/?lang=en-US',
      steam: 'https://store.steampowered.com/?l=english',
      gog: 'https://www.gog.com/en/',
    }),
    LOGIN_TIMEOUT_MS: 90 * 1000,
    ALARM_NAME: 'fgc-cycle',
  });

  if (typeof module === 'object' && module.exports) module.exports = FGC.constants;
})(globalThis);
