// GOG : le giveaway en cours est lu dans les données que l'accueil public embarque en JSON.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const HOME_URL = 'https://www.gog.com/en/';
  const STATE_TAG = /<script id="gogcom-store-state" type="application\/json">([\s\S]*?)<\/script>/;
  const GIVEAWAY_SECTION = 'GIVEAWAY_SECTION';

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const changed = (why) => new Error(`gog-store-changed: ${why}`);
  // « /v1/pages/2f?countryCode=FR… » → « /v1/pages/2f »
  const keyPath = (key) => key.split('?')[0];

  function titleFromSlug(slug) {
    return slug.split(/[_-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  function findPageSections(state) {
    for (const [key, entry] of Object.entries(state)) {
      if (!/\/v1\/pages\/[^/]+$/.test(keyPath(key))) continue;
      const sections = isObject(entry) && isObject(entry.body) ? entry.body.sections : null;
      if (Array.isArray(sections)) return sections.filter(isObject);
    }
    return null;
  }

  // L'offre en cours, ou null s'il n'y en a pas. Lève « gog-store-changed » quand la page n'a plus
  // la forme attendue : lire ça comme « pas de giveaway » cacherait une panne.
  function parseGiveaway(html, now) {
    const tag = STATE_TAG.exec(String(html));
    if (!tag) throw changed("pas de données d'accueil");
    let state;
    try {
      state = JSON.parse(tag[1]);
    } catch (e) {
      throw changed('données illisibles');
    }
    if (!isObject(state)) throw changed('données inattendues');
    const sections = findPageSections(state);
    if (!sections) throw changed('liste des sections absente');

    const section = sections.find((s) => s.sectionType === GIVEAWAY_SECTION);
    if (!section) return null;
    const id = str(section.sectionId);
    const key = id && Object.keys(state).find((k) => keyPath(k).endsWith(`/sections/${id}`));
    const entry = key ? state[key] : null;
    const props = isObject(entry) && isObject(entry.body) ? entry.body.properties : null;
    if (!isObject(props)) throw changed('section du giveaway sans données');

    if (!isObject(props.product)) return null; // entre deux giveaways
    const end = Date.parse(str(props.endDate));
    if (!Number.isNaN(end) && end <= now.getTime()) return null;

    const slug = str(props.product.slug);
    if (!slug) throw changed('produit du giveaway sans identifiant');
    const offer = {
      key: `gog:giveaway/${slug}`,
      platform: 'gog',
      title: str(props.product.title) || titleFromSlug(slug),
      url: `https://www.gog.com/en/game/${slug}`,
    };
    if (!Number.isNaN(end)) offer.endsAt = new Date(end).toISOString();
    return offer;
  }

  async function fetchOffers(settings, fetchImpl = (...a) => fetch(...a), now = new Date()) {
    const res = await fetchImpl(HOME_URL);
    if (!res.ok) throw changed(`HTTP ${res.status}`);
    const offer = parseGiveaway(await res.text(), now);
    return offer ? [offer] : [];
  }

  FGC.discoverGog = { HOME_URL, parseGiveaway, fetchOffers };
  if (typeof module === 'object' && module.exports) module.exports = FGC.discoverGog;
})(globalThis);
