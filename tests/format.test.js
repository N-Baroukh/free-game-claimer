'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../extension/lib/format.js');

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const MIN = 60 * 1000;
const H = 60 * MIN;
const D = 24 * H;

test('ago: never, just now, minutes, hours, days', () => {
  assert.equal(F.ago(null, NOW), 'jamais');
  assert.equal(F.ago(undefined, NOW), 'jamais');
  assert.equal(F.ago(NOW - 20 * 1000, NOW), 'à l’instant');
  assert.equal(F.ago(NOW - 5 * MIN, NOW), 'il y a 5 min');
  assert.equal(F.ago(NOW - 3 * H, NOW), 'il y a 3 h');
  assert.equal(F.ago(NOW - 2 * D, NOW), 'il y a 2 j');
});

test('ago: a timestamp slightly in the future (clock drift) reads as just now', () => {
  assert.equal(F.ago(NOW + 30 * 1000, NOW), 'à l’instant');
});

test('statusLabel: every result status has a French label, unknown ones are shown as is', () => {
  assert.equal(F.statusLabel('claimed'), 'Ajouté');
  assert.equal(F.statusLabel('already-owned'), 'Déjà possédé');
  assert.equal(F.statusLabel('needs-login'), 'Connexion requise');
  assert.equal(F.statusLabel('needs-human'), 'À toi de jouer');
  assert.equal(F.statusLabel('unavailable'), 'Indisponible');
  assert.equal(F.statusLabel('error'), 'Erreur');
  assert.equal(F.statusLabel('dry-run'), 'Simulation');
  assert.equal(F.statusLabel('???'), '???');
});

test('stateLabel: platform state, with a default for a platform never checked', () => {
  assert.equal(F.stateLabel('ok'), 'OK');
  assert.equal(F.stateLabel('needs-login'), 'Connexion requise');
  assert.equal(F.stateLabel('needs-human'), 'Action requise');
  assert.equal(F.stateLabel('error'), 'Erreur');
  assert.equal(F.stateLabel(undefined), 'Pas encore vérifié');
});

test('platformLabel: display names', () => {
  assert.equal(F.platformLabel('epic'), 'Epic Games');
  assert.equal(F.platformLabel('steam'), 'Steam');
  assert.equal(F.platformLabel('gog'), 'GOG');
  assert.equal(F.platformLabel('other'), 'other');
});

test('recentHistory: newest first, capped, entries without a date last', () => {
  const history = [
    { key: 'a', at: NOW - 3 * H },
    { key: 'b', at: NOW - 1 * H },
    { key: 'c' },
    { key: 'd', at: NOW - 2 * H },
  ];
  assert.deepEqual(F.recentHistory(history, 3).map((e) => e.key), ['b', 'd', 'a']);
  assert.deepEqual(F.recentHistory(history, 10).map((e) => e.key), ['b', 'd', 'a', 'c']);
  assert.deepEqual(F.recentHistory(null, 5), []);
});

test('loginLabel: what the popup says about a platform session', () => {
  assert.equal(F.loginLabel({ state: 'logged-in', at: NOW }), 'Connecté');
  assert.equal(F.loginLabel({ state: 'logged-out', at: NOW }), 'Non connecté');
  assert.equal(F.loginLabel({ state: 'unknown', at: NOW }), 'Indéterminée');
  assert.equal(F.loginLabel(undefined), 'Pas encore vérifiée');
  assert.equal(F.loginLabel({ state: 'bogus' }), 'Pas encore vérifiée');
});

test('statusLabel: the login-check status has a label too', () => {
  assert.equal(F.statusLabel('logged-in'), 'Connecté');
});
