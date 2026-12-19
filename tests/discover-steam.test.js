'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const steam = require('../extension/lib/discover-steam.js');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const html = (body) => ({ ok: true, status: 200, text: async () => body });

test('SEARCH_URL: games only, free, on promotion', () => {
  assert.equal(
    steam.SEARCH_URL,
    'https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1',
  );
});

test('real empty page: no rows gives no offers, without throwing', () => {
  assert.deepEqual(steam.parseSearch(fixture('steam-search-empty.html')), []);
});

test('rows: only the unowned app row is offered, with a decoded title', () => {
  const offers = steam.parseSearch(fixture('steam-search-rows.html'));
  assert.deepEqual(offers, [{
    key: 'steam:app/111111',
    platform: 'steam',
    title: 'Cool & Free Game: "Edition"',
    url: 'https://store.steampowered.com/app/111111/',
  }]);
});

test('rows: owned games, bundles and packages are skipped', () => {
  const keys = steam.parseSearch(fixture('steam-search-rows.html')).map((o) => o.key);
  assert.equal(keys.includes('steam:app/222222'), false, 'owned');
  assert.equal(keys.some((k) => k.includes('333333') || k.includes('444444')), false, 'bundle/package');
});

test('rows: a paid game that Steam returns anyway (-80 %, real row) is not offered as free', () => {
  // Réel, 2026-12-17 : la recherche maxprice=free&specials=1 renvoyait Train Simulator Classic à 5,99 €.
  assert.deepEqual(steam.parseSearch(fixture('steam-search-paid-row.html')), []);
});

test('rows: a paid row next to a free one only leaves the free one', () => {
  const both = fixture('steam-search-rows.html') + fixture('steam-search-paid-row.html');
  assert.deepEqual(steam.parseSearch(both).map((o) => o.key), ['steam:app/111111']);
});

test('rows: garbage input gives no offers', () => {
  assert.deepEqual(steam.parseSearch(''), []);
  assert.deepEqual(steam.parseSearch('<a class="search_result_row"'), []);
  assert.deepEqual(steam.parseSearch(null), []);
});

test('fetchOffers: asks with the session cookies and parses the page', async () => {
  let asked;
  const fetchImpl = async (url, opts) => { asked = { url, opts }; return html(fixture('steam-search-rows.html')); };
  const offers = await steam.fetchOffers({}, fetchImpl);
  assert.equal(asked.url, steam.SEARCH_URL);
  assert.equal(asked.opts.credentials, 'include');
  assert.equal(offers.length, 1);
});

test('fetchOffers: an empty but intact page is not an error', async () => {
  const offers = await steam.fetchOffers({}, async () => html(fixture('steam-search-empty.html')));
  assert.deepEqual(offers, []);
});

test('fetchOffers: a page without the result container means the store changed', async () => {
  await assert.rejects(steam.fetchOffers({}, async () => html('<html>rien</html>')), /steam-store-changed/);
});

test('fetchOffers: an HTTP error means the store changed', async () => {
  await assert.rejects(
    steam.fetchOffers({}, async () => ({ ok: false, status: 503, text: async () => '' })),
    /steam-store-changed/,
  );
});
