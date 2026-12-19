// Outils communs aux scripts de page. Rien ne s'exécute ici tant que le service worker n'a pas répondu
// « claim: true » : sur un onglet que tu as ouvert toi-même, ces scripts ne font strictement rien.
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});
  if (FGC.page) return;

  const send = (message) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (reply) => { void chrome.runtime.lastError; resolve(reply); });
    } catch (e) {
      resolve(undefined);
    }
  });

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Réessaie `fn` jusqu'à ce qu'elle renvoie une valeur « vraie », ou rend null au bout du délai.
  async function waitFor(fn, { timeoutMs = 15000, intervalMs = 500 } = {}) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const value = await fn();
      if (value) return value;
      if (Date.now() >= end) return null;
      await sleep(intervalMs);
    }
  }

  // Un clic complet, comme celui d'une souris : certains boutons écoutent pointerdown/mouseup.
  function click(el) {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      const Ctor = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
  }

  // Demande l'utilisateur : onglet et fenêtre au premier plan, bannière en haut de la page.
  // Renvoie une fonction qui retire la bannière.
  function attention(note) {
    const bar = document.createElement('div');
    bar.textContent = `⚠ Free Games Perso : ${note}`;
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:10px 16px;'
      + 'background:#b45309;color:#fff;font:600 14px system-ui,sans-serif;text-align:center;';
    (document.body || document.documentElement).appendChild(bar);
    document.title = `⚠ ${document.title}`;
    send({ type: 'fgc:attention', note });
    return () => {
      bar.remove();
      document.title = document.title.replace(/^⚠ /, '');
    };
  }

  let started = false;

  // Point d'entrée de chaque script de plateforme.
  async function start(runner) {
    if (started) return;
    started = true;
    const hello = await send({ type: 'fgc:hello' });
    if (!hello || hello.claim !== true) return;

    // Les messages gardent le service worker éveillé pendant les longues attentes (captcha…).
    const keepAlive = setInterval(() => send({ type: 'fgc:ping' }), 20000);
    let result;
    try {
      result = await runner(hello.offer, { dryRun: hello.dryRun === true, mode: hello.mode === 'login' ? 'login' : 'claim' });
    } catch (e) {
      result = { status: 'error', note: String((e && e.message) || e).slice(0, 200) };
    } finally {
      clearInterval(keepAlive);
    }
    await send({ type: 'fgc:result', result });
  }

  FGC.page = { sleep, waitFor, click, attention, start };
})(globalThis);
