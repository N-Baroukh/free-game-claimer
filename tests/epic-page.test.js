'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('../extension/lib/epic-page.js');

const snap = (o = {}) => ({ title: 'Skull and Bones | Epic Games Store', hasChallenge: false, gateText: null, buyLabel: null, signedIn: null, ...o });

test('classify: the free "Get" button is the only way to a claim', () => {
  assert.equal(page.classify(snap({ buyLabel: 'Get' })), 'get');
  assert.equal(page.classify(snap({ buyLabel: ' GET ' })), 'get');
});

test('classify: zero-spend guard, a paid or unknown button is never "get"', () => {
  assert.equal(page.classify(snap({ buyLabel: 'Buy Now' })), 'other');
  assert.equal(page.classify(snap({ buyLabel: 'Get Now' })), 'other');
  assert.equal(page.classify(snap({ buyLabel: 'Pre-Purchase' })), 'other');
  assert.equal(page.classify(snap({ buyLabel: 'Unavailable' })), 'other');
});

test('classify: already in the library, still loading, nothing found', () => {
  assert.equal(page.classify(snap({ buyLabel: 'In Library' })), 'owned');
  assert.equal(page.classify(snap({ buyLabel: 'Loading' })), 'loading');
  assert.equal(page.classify(snap({ buyLabel: 'Loading...' })), 'loading');
  assert.equal(page.classify(snap()), 'unknown');
});

test('classify: Cloudflare check wins over everything', () => {
  assert.equal(page.classify(snap({ title: 'Just a moment...', buyLabel: 'Get' })), 'securityCheck');
  assert.equal(page.classify(snap({ hasChallenge: true, buyLabel: 'Get', signedIn: false })), 'securityCheck');
});

test('classify: signed out means no claim, even if the button says Get', () => {
  assert.equal(page.classify(snap({ buyLabel: 'Get', signedIn: false })), 'signedOut');
  assert.equal(page.classify(snap({ signedIn: false })), 'signedOut');
  assert.equal(page.classify(snap({ buyLabel: 'Get', signedIn: true })), 'get');
});

test('classify: content gates are the user\'s, a region gate is final', () => {
  assert.equal(page.classify(snap({ gateText: 'Enter your date of birth to continue' })), 'gate');
  assert.equal(
    page.classify(snap({ gateText: 'This content is currently unavailable in your platform or region.' })),
    'unavailable',
  );
  assert.equal(page.classify(snap({ gateText: 'Unavailable in your region' })), 'unavailable');
});

test('chooseConfirmLabel: priority order, each label only once', () => {
  assert.equal(page.chooseConfirmLabel(['Place Order', 'I accept'], new Set()), 'i accept');
  assert.equal(page.chooseConfirmLabel(['Place Order', 'I accept'], new Set(['i accept'])), 'place order');
  assert.equal(page.chooseConfirmLabel(['Add to Library'], new Set()), 'add to library');
  assert.equal(page.chooseConfirmLabel(['Add to Library'], new Set(['add to library'])), null);
});

test('chooseConfirmLabel: unknown buttons are never chosen', () => {
  assert.equal(page.chooseConfirmLabel(['Buy Now', 'Cancel', 'Add to Cart'], new Set()), null);
  assert.equal(page.chooseConfirmLabel([], new Set()), null);
});

test('isDeviceNotSupported: recognises the platform-restriction modal', () => {
  assert.equal(page.isDeviceNotSupported('Device not supported'), true);
  assert.equal(page.isDeviceNotSupported('This game is not compatible with your device'), true);
  assert.equal(page.isDeviceNotSupported('Thank you for your purchase'), false);
  assert.equal(page.isDeviceNotSupported(''), false);
});

test('isCaptchaSrc: recognises captcha frames', () => {
  assert.equal(page.isCaptchaSrc('https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html'), true);
  assert.equal(page.isCaptchaSrc('https://www.google.com/recaptcha/api2/anchor'), true);
  assert.equal(page.isCaptchaSrc('https://store.epicgames.com/purchase?x=1'), false);
  assert.equal(page.isCaptchaSrc(''), false);
});

test('classify: a content gate that is still loading means wait, not act', () => {
  assert.equal(page.classify(snap({ gateLoading: true })), 'loading');
  assert.equal(page.classify(snap({ gateLoading: true, buyLabel: 'Get' })), 'loading');
});
