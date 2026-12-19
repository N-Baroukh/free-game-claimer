// Steam : jeux « gratuits à garder » trouvés dans la recherche du store (page HTML, sans API officielle).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const SEARCH_URL =
    'https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1';

  // Le service worker n'a pas de DOM : on lit le HTML avec des expressions régulières.
  // Une balise ouvrante <a ...> en respectant les guillemets (un attribut peut contenir « > »).
  const OPEN_TAG = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function decode(text) {
    return text
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENTITIES ? ENTITIES[n.toLowerCase()] : m))
      .trim();
  }

  function attr(attrs, name) {
    const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
    return m ? m[1] : null;
  }

  // La recherche renvoie parfois un jeu payant (relevé réel : Train Simulator Classic à -80 %, 5,99 €, alors que
  // le filtre demandait « gratuit »). On écarte une ligne seulement si elle affiche elle-même un prix non nul ou
  // une remise différente de 100 % ; sans indication lisible on la garde, car le claim revérifie le -100 % sur la fiche.
  function showsPaidPrice(block) {
    const prices = [...block.matchAll(/\bdata-price-final="(\d+)"/g)].map((m) => Number(m[1]));
    const discounts = [...block.matchAll(/\bdata-discount="(\d+)"/g)].map((m) => Number(m[1]));
    return prices.some((p) => p > 0) || discounts.some((d) => d !== 100);
  }

  function parseSearch(html) {
    if (typeof html !== 'string') return [];
    const offers = [];
    const seen = new Set();
    OPEN_TAG.lastIndex = 0;
    let m;
    while ((m = OPEN_TAG.exec(html))) {
      const attrs = m[1];
      const cls = attr(attrs, 'class');
      if (!cls || !/\bsearch_result_row\b/.test(cls)) continue;
      if (cls.split(/\s+/).includes('ds_owned')) continue;
      if (attr(attrs, 'data-ds-bundleid') !== null || attr(attrs, 'data-ds-packageid') !== null) continue;

      const href = attr(attrs, 'href') || '';
      const app = /\/app\/(\d+)/.exec(href);
      if (!app) continue;

      const end = html.indexOf('</a>', OPEN_TAG.lastIndex);
      const block = html.slice(OPEN_TAG.lastIndex, end === -1 ? undefined : end);
      if (showsPaidPrice(block)) continue;
      const title = /<span class="title">([\s\S]*?)<\/span>/.exec(block);
      const key = `steam:app/${app[1]}`;
      if (!title || seen.has(key)) continue;
      seen.add(key);
      offers.push({
        key,
        platform: 'steam',
        title: decode(title[1]),
        url: `https://store.steampowered.com/app/${app[1]}/`,
      });
    }
    return offers;
  }

  async function fetchOffers(settings, fetchImpl = (...a) => fetch(...a)) {
    const res = await fetchImpl(SEARCH_URL, { credentials: 'include' });
    if (!res.ok) throw new Error(`steam-store-changed: HTTP ${res.status}`);
    const html = await res.text();
    // Le conteneur est présent même quand rien n'est gratuit : son absence veut dire que la page a changé.
    if (!html.includes('search_result_container')) throw new Error('steam-store-changed: conteneur de résultats absent');
    return parseSearch(html);
  }

  FGC.discoverSteam = { SEARCH_URL, parseSearch, fetchOffers };
  if (typeof module === 'object' && module.exports) module.exports = FGC.discoverSteam;
})(globalThis);
