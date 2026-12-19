// Epic : liste des jeux offerts en ce moment, via l'endpoint public (aucune connexion nécessaire).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const API = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions';
  const PRODUCT_BASE = 'https://store.epicgames.com/en-US';

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  function apiUrl(country) {
    return `${API}?locale=en-US&country=${country}&allowCountries=${country}`;
  }

  // Un slug utilisable est une chaîne non vide ; "jeu/home" (ancien format) devient "jeu".
  function cleanSlug(raw) {
    if (typeof raw !== 'string') return '';
    return raw.trim().replace(/^\/+|\/+$/g, '').split('/')[0];
  }

  function resolveSlug(el) {
    const candidates = [
      ...((el.catalogNs && el.catalogNs.mappings) || []).map((m) => m && m.pageSlug),
      ...(Array.isArray(el.offerMappings) ? el.offerMappings : []).map((m) => m && m.pageSlug),
      el.productSlug,
    ];
    for (const c of candidates) {
      const slug = cleanSlug(c);
      if (slug) return slug;
    }
    return '';
  }

  // Date de fin de la promo à 100 % en cours, ou null. On exige aussi un prix final de 0 :
  // le prix d'origine, lui, vaut 0 dans les données réelles, donc on ne le regarde pas.
  function activePromoEnd(el, now) {
    const total = el.price && el.price.totalPrice;
    if (!isObject(total) || total.discountPrice !== 0) return null;
    const groups = (el.promotions && el.promotions.promotionalOffers) || [];
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const p of (group && group.promotionalOffers) || []) {
        const free = p && p.discountSetting && p.discountSetting.discountPercentage === 0;
        const start = Date.parse(p && p.startDate);
        const end = Date.parse(p && p.endDate);
        if (free && start <= now.getTime() && now.getTime() < end) return p.endDate;
      }
    }
    return null;
  }

  function parseOffers(json, now) {
    const elements = json && json.data && json.data.Catalog && json.data.Catalog.searchStore
      && json.data.Catalog.searchStore.elements;
    if (!Array.isArray(elements)) return [];
    const offers = [];
    for (const el of elements) {
      if (!isObject(el)) continue;
      const endsAt = activePromoEnd(el, now);
      const slug = resolveSlug(el);
      if (!endsAt || !slug) continue;
      const isBundle = Array.isArray(el.categories) && el.categories.some((c) => c && c.path === 'bundles');
      const kind = isBundle ? 'bundle' : 'p';
      offers.push({
        key: `epic:${kind}/${slug}`,
        platform: 'epic',
        title: typeof el.title === 'string' && el.title ? el.title : slug,
        url: `${PRODUCT_BASE}/${kind}/${slug}?lang=en-US`,
        endsAt,
      });
    }
    return offers;
  }

  async function fetchOffers(settings, fetchImpl = (...a) => fetch(...a), now = new Date()) {
    const res = await fetchImpl(apiUrl(settings.epicCountry));
    if (!res.ok) throw new Error(`epic-store-changed: HTTP ${res.status}`);
    let json;
    try {
      json = await res.json();
    } catch (e) {
      throw new Error('epic-store-changed: réponse illisible');
    }
    const elements = json && json.data && json.data.Catalog && json.data.Catalog.searchStore
      && json.data.Catalog.searchStore.elements;
    if (!Array.isArray(elements)) throw new Error('epic-store-changed: liste des offres absente');
    return parseOffers(json, now);
  }

  FGC.discoverEpic = { apiUrl, parseOffers, fetchOffers };
  if (typeof module === 'object' && module.exports) module.exports = FGC.discoverEpic;
})(globalThis);
