// Steam : décisions pures du script de page (chargé aussi dans la page, donc sans dépendance).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const STORE_ORIGIN = 'https://store.steampowered.com';

  // Seule une promo à -100 % est « gratuite à garder ».
  function isFreeToKeep(discountText) {
    return /^-\s*100\s*%$/.test(String(discountText == null ? '' : discountText).trim());
  }

  // « Ajouter au compte » est un lien javascript:addToCart(<id du forfait>).
  function parseAddToCart(href) {
    const m = /^javascript:\s*addToCart\(\s*(\d+)\s*\)\s*;?\s*$/i.exec(String(href == null ? '' : href));
    return m ? Number(m[1]) : null;
  }

  // Garde-fou « zéro dépense » : un forfait payant envoie son formulaire au panier, pas à /freelicense/.
  function isFreeLicenseAction(action) {
    let url;
    try {
      url = new URL(String(action == null ? '' : action));
    } catch (e) {
      return false;
    }
    return url.origin === STORE_ORIGIN && url.pathname.startsWith('/freelicense/');
  }

  function classifyPath(pathname) {
    if (/^\/agecheck\//.test(pathname)) return 'agecheck';
    if (/^\/login(\/|$)/.test(pathname)) return 'login';
    if (/^\/app\/\d+/.test(pathname)) return 'app';
    return 'other';
  }

  FGC.steamPage = { isFreeToKeep, parseAddToCart, isFreeLicenseAction, classifyPath };
  if (typeof module === 'object' && module.exports) module.exports = FGC.steamPage;
})(globalThis);
