'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { STATUS, HISTORY_CAP, MAX_ATTEMPTS } = require('../extension/lib/constants.js');
const policy = require('../extension/lib/policy.js');

const offer = (key, title = 'Jeu ' + key) => ({
  key, platform: 'epic', title, url: 'https://store.epicgames.com/en-US/p/' + key,
});
const entry = (status, attempts = 0, key = 'epic:p/a') => ({
  key, platform: 'epic', title: 'A', url: 'u', status, attempts, at: 1,
});

test('shouldAttempt: an offer never seen is attempted', () => {
  assert.equal(policy.shouldAttempt(undefined), true);
});

test('shouldAttempt: claimed and already-owned games are never retried', () => {
  assert.equal(policy.shouldAttempt(entry(STATUS.CLAIMED)), false);
  assert.equal(policy.shouldAttempt(entry(STATUS.OWNED)), false);
});

test('shouldAttempt: an unavailable game (region gate) is not retried', () => {
  assert.equal(policy.shouldAttempt(entry(STATUS.UNAVAILABLE)), false);
});

test('shouldAttempt: a simulation never settles a game', () => {
  assert.equal(policy.shouldAttempt(entry(STATUS.DRY_RUN)), true);
});

test('shouldAttempt: errors are retried until MAX_ATTEMPTS', () => {
  assert.equal(policy.shouldAttempt(entry(STATUS.ERROR, MAX_ATTEMPTS - 1)), true);
  assert.equal(policy.shouldAttempt(entry(STATUS.ERROR, MAX_ATTEMPTS)), false);
  assert.equal(policy.shouldAttempt(entry(STATUS.NEEDS_HUMAN, MAX_ATTEMPTS)), false);
});

test('shouldAttempt: needs-login is always retried (the user will sign in)', () => {
  assert.equal(policy.shouldAttempt(entry(STATUS.NEEDS_LOGIN, 99)), true);
});

test('isSettled: only claimed and already-owned', () => {
  assert.equal(policy.isSettled(STATUS.CLAIMED), true);
  assert.equal(policy.isSettled(STATUS.OWNED), true);
  assert.equal(policy.isSettled(STATUS.ERROR), false);
  assert.equal(policy.isSettled(STATUS.DRY_RUN), false);
});

test('applyResult: inserts a new entry stamped with the time', () => {
  const next = policy.applyResult([], offer('epic:p/a'), { status: STATUS.CLAIMED }, 500);
  assert.equal(next.length, 1);
  assert.deepEqual(
    { key: next[0].key, status: next[0].status, attempts: next[0].attempts, at: next[0].at },
    { key: 'epic:p/a', status: 'claimed', attempts: 0, at: 500 },
  );
});

test('applyResult: counts attempts for error and needs-human only', () => {
  let h = policy.applyResult([], offer('epic:p/a'), { status: STATUS.ERROR, note: 'x' }, 1);
  h = policy.applyResult(h, offer('epic:p/a'), { status: STATUS.NEEDS_HUMAN }, 2);
  assert.equal(h[0].attempts, 2);
  h = policy.applyResult(h, offer('epic:p/a'), { status: STATUS.NEEDS_LOGIN }, 3);
  assert.equal(h[0].attempts, 2);
  h = policy.applyResult(h, offer('epic:p/a'), { status: STATUS.DRY_RUN }, 4);
  assert.equal(h[0].attempts, 2);
  assert.equal(h.length, 1, 'same key is updated, not duplicated');
});

test('applyResult: does not mutate its input', () => {
  const before = [entry(STATUS.ERROR, 1)];
  const snapshot = JSON.stringify(before);
  policy.applyResult(before, offer('epic:p/a'), { status: STATUS.CLAIMED }, 9);
  assert.equal(JSON.stringify(before), snapshot);
});

test('applyResult: caps the history, dropping the oldest settled entries first', () => {
  const history = [];
  for (let i = 0; i < HISTORY_CAP; i++) {
    history.push(entry(i < 3 ? STATUS.CLAIMED : STATUS.ERROR, 1, 'epic:p/k' + i));
  }
  const next = policy.applyResult(history, offer('epic:p/new'), { status: STATUS.ERROR }, 10);
  assert.equal(next.length, HISTORY_CAP);
  assert.equal(next.some((e) => e.key === 'epic:p/k0'), false, 'oldest settled entry dropped');
  assert.equal(next.some((e) => e.key === 'epic:p/k3'), true, 'unsettled entries kept');
  assert.equal(next.some((e) => e.key === 'epic:p/new'), true);
});

const report = (platforms) => ({ platforms });

test('summarize: nothing to say when nothing was claimed and nothing needs the user', () => {
  assert.equal(policy.summarize(report({ epic: { state: 'ok', results: [] } })), null);
  assert.equal(
    policy.summarize(report({ epic: { state: 'ok', results: [{ key: 'k', title: 'A', status: 'already-owned' }] } })),
    null,
  );
});

test('summarize: titles the claimed games, plural-aware', () => {
  const one = policy.summarize(report({ epic: { state: 'ok', results: [{ key: 'k', title: 'Alpha', status: 'claimed' }] } }));
  assert.match(one.title, /1 jeu ajouté/);
  assert.match(one.message, /Alpha/);
  const two = policy.summarize(report({
    epic: { state: 'ok', results: [{ key: 'a', title: 'Alpha', status: 'claimed' }] },
    steam: { state: 'ok', results: [{ key: 'b', title: 'Beta', status: 'claimed' }] },
  }));
  assert.match(two.title, /2 jeux ajoutés/);
  assert.match(two.message, /Alpha/);
  assert.match(two.message, /Beta/);
});

test('summarize: asks the user to play when a captcha or check is left to them', () => {
  const s = policy.summarize(report({ epic: { state: 'needs-human', results: [{ key: 'k', title: 'Gamma', status: 'needs-human' }] } }));
  assert.match(s.message, /Gamma/);
  assert.match(s.message, /à toi de jouer/);
});

test('summarize: says which platform needs a sign-in', () => {
  const s = policy.summarize(report({ gog: { state: 'needs-login', results: [] } }));
  assert.match(s.message, /gog/i);
  assert.match(s.message, /connexion/i);
});

test('summarize: a simulation is announced as such', () => {
  const s = policy.summarize(report({ epic: { state: 'ok', results: [{ key: 'k', title: 'Delta', status: 'dry-run' }] } }));
  assert.match(s.title, /Simulation/);
  assert.match(s.message, /Delta/);
});
