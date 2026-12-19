'use strict';
// Faux chrome.storage.local en mémoire, partagé par les tests.
function fakeArea(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = data[k];
      return out;
    },
    async set(obj) { Object.assign(data, obj); },
  };
}

module.exports = { fakeArea };
