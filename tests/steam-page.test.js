'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const page = require('../extension/lib/steam-page.js');

test('isFreeToKeep: only a 100 % discount counts', () => {
  assert.equal(page.isFreeToKeep('-100%'), true);
  assert.equal(page.isFreeToKeep(' -100 % '), true);
  assert.equal(page.isFreeToKeep('-50%'), false);
  assert.equal(page.isFreeToKeep('-99%'), false);
  assert.equal(page.isFreeToKeep('-100%x'), false);
  assert.equal(page.isFreeToKeep(''), false);
  assert.equal(page.isFreeToKeep(undefined), false);
});

test('parseAddToCart: reads the package id from the javascript: link', () => {
  assert.equal(page.parseAddToCart('javascript:addToCart(1234567)'), 1234567);
  assert.equal(page.parseAddToCart('javascript: addToCart( 42 );'), 42);
  assert.equal(page.parseAddToCart('javascript:addToCart(abc)'), null);
  assert.equal(page.parseAddToCart('javascript:evil(1)'), null);
  assert.equal(page.parseAddToCart('https://store.steampowered.com/'), null);
  assert.equal(page.parseAddToCart(null), null);
});

test('isFreeLicenseAction: the zero-spend guard accepts only Steam free licences', () => {
  assert.equal(page.isFreeLicenseAction('https://store.steampowered.com/freelicense/addfreelicense/1234567'), true);
  // a paid package fills the cart instead
  assert.equal(page.isFreeLicenseAction('https://store.steampowered.com/cart/addtocart'), false);
  assert.equal(page.isFreeLicenseAction('https://store.steampowered.com/checkout/'), false);
  // look-alikes and relative addresses
  assert.equal(page.isFreeLicenseAction('https://evil.example/freelicense/x'), false);
  assert.equal(page.isFreeLicenseAction('https://store.steampowered.com.evil.example/freelicense/x'), false);
  assert.equal(page.isFreeLicenseAction('/freelicense/addfreelicense/1'), false);
  assert.equal(page.isFreeLicenseAction(''), false);
  assert.equal(page.isFreeLicenseAction(null), false);
});

test('classifyPath: recognises the pages the claim must treat differently', () => {
  assert.equal(page.classifyPath('/agecheck/app/123/'), 'agecheck');
  assert.equal(page.classifyPath('/login/'), 'login');
  assert.equal(page.classifyPath('/login/home/?redir=x'), 'login');
  assert.equal(page.classifyPath('/app/123/Some_Game/'), 'app');
  assert.equal(page.classifyPath('/'), 'other');
});
