'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const epic = require('../extension/lib/discover-epic.js');

const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'epic-free-games.json'), 'utf8'));
const NOW = new Date('2026-12-14T12:00:00Z');

const activePromo = (start = '2026-12-10T00:00:00.000Z', end = '2026-12-20T00:00:00.000Z', pct = 0) => ({
  promotionalOffers: [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: pct } }] }],
  upcomingPromotionalOffers: [],
});
const el = (o = {}) => ({
  title: 'Titre',
  productSlug: 'titre',
  offerMappings: [],
  catalogNs: { mappings: [] },
  categories: [{ path: 'games' }],
  price: { totalPrice: { discountPrice: 0, originalPrice: 2999 } },
  promotions: activePromo(),
  ...o,
});
const wrap = (...elements) => ({ data: { Catalog: { searchStore: { elements } } } });

test('apiUrl: public endpoint, country in both parameters', () => {
  assert.equal(
    epic.apiUrl('FR'),
    'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=FR&allowCountries=FR',
  );
});

test('real data: only the game that is free right now is returned (mystery game ignored)', () => {
  const offers = epic.parseOffers(real, NOW);
  assert.equal(offers.length, 1);
  assert.deepEqual(offers[0], {
    key: 'epic:p/skull-and-bones--deluxe-edition',
    platform: 'epic',
    title: 'Skull and Bones Deluxe Edition',
    url: 'https://store.epicgames.com/en-US/p/skull-and-bones--deluxe-edition?lang=en-US',
    endsAt: '2026-12-17T16:00:00.000Z',
  });
});

test('real data: the promo has originalPrice 0 and is still detected', () => {
  const sb = real.data.Catalog.searchStore.elements.find((e) => e.title.startsWith('Skull'));
  assert.equal(sb.price.totalPrice.originalPrice, 0);
  assert.equal(epic.parseOffers(real, NOW).length, 1);
});

test('real data: after the promo ended, nothing is offered', () => {
  assert.deepEqual(epic.parseOffers(real, new Date('2026-12-18T00:00:00Z')), []);
});

test('a promo that has not started yet is not offered', () => {
  const future = el({ promotions: activePromo('2026-12-20T00:00:00.000Z', '2026-12-27T00:00:00.000Z') });
  assert.deepEqual(epic.parseOffers(wrap(future), NOW), []);
});

test('a discounted but not free game is not offered', () => {
  const paid = el({ price: { totalPrice: { discountPrice: 1999, originalPrice: 2999 } } });
  assert.deepEqual(epic.parseOffers(wrap(paid), NOW), []);
  const half = el({ promotions: activePromo(undefined, undefined, 50) });
  assert.deepEqual(epic.parseOffers(wrap(half), NOW), []);
});

test('slug: a legacy "/home" suffix is dropped', () => {
  const [o] = epic.parseOffers(wrap(el({ productSlug: 'cardpocalypse/home' })), NOW);
  assert.equal(o.key, 'epic:p/cardpocalypse');
});

test('slug: page mappings win over productSlug', () => {
  const e = el({ productSlug: 'legacy', offerMappings: [{ pageSlug: 'mapped-slug' }] });
  assert.equal(epic.parseOffers(wrap(e), NOW)[0].key, 'epic:p/mapped-slug');
  const e2 = el({ productSlug: 'legacy', catalogNs: { mappings: [{ pageSlug: 'ns-slug' }] } });
  assert.equal(epic.parseOffers(wrap(e2), NOW)[0].key, 'epic:p/ns-slug');
});

test('slug: unusable slugs (array, empty, null, missing) skip the offer without throwing', () => {
  for (const bad of [[], '', '   ', null, undefined, 42, '/']) {
    assert.deepEqual(epic.parseOffers(wrap(el({ productSlug: bad })), NOW), [], 'slug ' + JSON.stringify(bad));
  }
});

test('bundles use the bundle path', () => {
  const [o] = epic.parseOffers(wrap(el({ productSlug: 'big-pack', categories: [{ path: 'bundles' }] })), NOW);
  assert.equal(o.key, 'epic:bundle/big-pack');
  assert.equal(o.url, 'https://store.epicgames.com/en-US/bundle/big-pack?lang=en-US');
});

test('malformed elements are skipped, not fatal', () => {
  const offers = epic.parseOffers(wrap(null, 'x', {}, el()), NOW);
  assert.equal(offers.length, 1);
});

test('fetchOffers: queries the country from the settings and parses the answer', async () => {
  let asked;
  const fetchImpl = async (url) => { asked = url; return { ok: true, status: 200, json: async () => real }; };
  const offers = await epic.fetchOffers({ epicCountry: 'DE' }, fetchImpl, NOW);
  assert.equal(asked, epic.apiUrl('DE'));
  assert.equal(offers.length, 1);
});

test('fetchOffers: an HTTP error means the store changed', async () => {
  const fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(epic.fetchOffers({ epicCountry: 'FR' }, fetchImpl, NOW), /epic-store-changed/);
});

test('fetchOffers: a payload without the expected list means the store changed', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ data: {} }) });
  await assert.rejects(epic.fetchOffers({ epicCountry: 'FR' }, fetchImpl, NOW), /epic-store-changed/);
});
