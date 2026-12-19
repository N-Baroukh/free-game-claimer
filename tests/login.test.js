'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const login = require('../extension/lib/login.js');

test('verdict: a signed-in header means logged in, signed-out means login needed', () => {
  assert.equal(login.verdict(true), 'logged-in');
  assert.equal(login.verdict(false), 'needs-login');
});

test('verdict: a header that has not rendered is an error, never a guess', () => {
  assert.equal(login.verdict(null), 'error');
  assert.equal(login.verdict(undefined), 'error');
});

test('GOG user data URL is the public same-origin endpoint', () => {
  assert.equal(login.USER_DATA_URL, 'https://www.gog.com/userData.json');
});

test('interpretUserData: isLoggedIn true / false', () => {
  assert.equal(login.interpretUserData(200, JSON.stringify({ country: 'FR', isLoggedIn: true, username: 'x' })), 'logged-in');
  assert.equal(login.interpretUserData(200, JSON.stringify({ country: 'FR', isLoggedIn: false })), 'needs-login');
});

test('interpretUserData: anything that is not a clear boolean answer is an error', () => {
  assert.equal(login.interpretUserData(200, 'not json'), 'error');
  assert.equal(login.interpretUserData(200, ''), 'error');
  assert.equal(login.interpretUserData(200, '{}'), 'error');
  assert.equal(login.interpretUserData(200, JSON.stringify({ isLoggedIn: 'true' })), 'error');
  assert.equal(login.interpretUserData(200, JSON.stringify({ isLoggedIn: 1 })), 'error');
  assert.equal(login.interpretUserData(200, 'null'), 'error');
});

test('interpretUserData: a non-200 answer is an error even if the body says logged in', () => {
  assert.equal(login.interpretUserData(500, JSON.stringify({ isLoggedIn: true })), 'error');
  assert.equal(login.interpretUserData(403, JSON.stringify({ isLoggedIn: false })), 'error');
});
