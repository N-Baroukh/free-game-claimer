'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gog = require('../extension/lib/discover-gog.js');

const load = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
const wrap = (state) =>
  `<html><body><script id="gogcom-store-state" type="application/json">${JSON.stringify(state)}</script></body></html>`;
const NOW = new Date('2026-12-14T12:00:00Z');
const sectionKey = (state) => Object.keys(state).find((k) => k.includes('giveaway-synthetic-1'));

test('HOME_URL is the public English homepage', () => {
  assert.equal(gog.HOME_URL, 'https://www.gog.com/en/');
});

test('real homepage state with no giveaway running gives null', () => {
  assert.equal(gog.parseGiveaway(wrap(load('gog-state-nogiveaway.json')), NOW), null);
});

test('a running giveaway becomes an offer', () => {
  assert.deepEqual(gog.parseGiveaway(wrap(load('gog-state-giveaway.json')), NOW), {
    key: 'gog:giveaway/cool_gog_game',
    platform: 'gog',
    title: 'Cool GOG Game',
    url: 'https://www.gog.com/en/game/cool_gog_game',
    endsAt: '2099-01-01T00:00:00.000Z',
  });
});

test('a giveaway whose end date has passed gives null', () => {
  const state = load('gog-state-giveaway.json');
  state[sectionKey(state)].body.properties.endDate = '2020-01-01T00:00:00Z';
  assert.equal(gog.parseGiveaway(wrap(state), NOW), null);
});

test('a giveaway section without a product (between giveaways) gives null', () => {
  const state = load('gog-state-giveaway.json');
  delete state[sectionKey(state)].body.properties.product;
  assert.equal(gog.parseGiveaway(wrap(state), NOW), null);
});

test('a product without title gets a readable title from its slug', () => {
  const state = load('gog-state-giveaway.json');
  delete state[sectionKey(state)].body.properties.product.title;
  assert.equal(gog.parseGiveaway(wrap(state), NOW).title, 'Cool Gog Game');
});

test('a page without the store state means the store changed', () => {
  assert.throws(() => gog.parseGiveaway('<html>rien</html>', NOW), /gog-store-changed/);
});

test('a store state without the page sections means the store changed', () => {
  assert.throws(() => gog.parseGiveaway(wrap({}), NOW), /gog-store-changed/);
  assert.throws(() => gog.parseGiveaway('<script id="gogcom-store-state" type="application/json">{pas du json</script>', NOW), /gog-store-changed/);
});

test('a giveaway section listed without its data means the store changed', () => {
  const state = load('gog-state-giveaway.json');
  delete state[sectionKey(state)];
  assert.throws(() => gog.parseGiveaway(wrap(state), NOW), /gog-store-changed/);
});

test('fetchOffers: returns the offer, or an empty list when there is none', async () => {
  const withOffer = async () => ({ ok: true, status: 200, text: async () => wrap(load('gog-state-giveaway.json')) });
  const without = async () => ({ ok: true, status: 200, text: async () => wrap(load('gog-state-nogiveaway.json')) });
  assert.equal((await gog.fetchOffers({}, withOffer, NOW)).length, 1);
  assert.deepEqual(await gog.fetchOffers({}, without, NOW), []);
});

test('fetchOffers: an HTTP error means the store changed', async () => {
  const fail = async () => ({ ok: false, status: 502, text: async () => '' });
  await assert.rejects(gog.fetchOffers({}, fail, NOW), /gog-store-changed/);
});
