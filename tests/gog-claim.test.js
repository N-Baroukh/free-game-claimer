'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const claim = require('../extension/lib/gog-claim.js');

test('addresses are the two giveaway endpoints of gog.com', () => {
  assert.equal(claim.STATUS_URL, 'https://www.gog.com/giveaway/status');
  assert.equal(claim.CLAIM_URL, 'https://www.gog.com/giveaway/claim');
});

test('interpretStatus: signed out, no giveaway, owned, claimable, error', () => {
  assert.equal(claim.interpretStatus(401, '{"message":"Unauthorized"}'), 'needs-login');
  assert.equal(claim.interpretStatus(403, ''), 'needs-login');
  assert.equal(claim.interpretStatus(404, ''), 'no-offer');
  assert.equal(claim.interpretStatus(200, '{"isClaimed":true}'), 'owned');
  assert.equal(claim.interpretStatus(200, '{"isClaimed":false}'), 'claimable');
  assert.equal(claim.interpretStatus(500, ''), 'error');
});

test('interpretStatus: an unreadable success body is an error, not a claim', () => {
  assert.equal(claim.interpretStatus(200, 'pas du json'), 'error');
  assert.equal(claim.interpretStatus(200, ''), 'error');
  assert.equal(claim.interpretStatus(200, '{}'), 'claimable');
});

test('interpretClaim: an empty object or body means it worked', () => {
  assert.equal(claim.interpretClaim(200, '{}'), 'claimed');
  assert.equal(claim.interpretClaim(200, ''), 'claimed');
});

test('interpretClaim: already claimed, signed out, anything else', () => {
  assert.equal(claim.interpretClaim(200, '{"message":"Already claimed"}'), 'already-owned');
  assert.equal(claim.interpretClaim(401, ''), 'needs-login');
  assert.equal(claim.interpretClaim(200, '{"message":"autre chose"}'), 'error');
  assert.equal(claim.interpretClaim(500, '{}'), 'error');
  assert.equal(claim.interpretClaim(200, 'pas du json'), 'error');
});
