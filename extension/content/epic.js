// Epic : lit la fiche du jeu, clique « Get », puis valide le checkout. Seul le bouton « Get » (jeu gratuit) déclenche un clic.
(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const page = FGC.page;
  const E = FGC.epicPage;
  const L = FGC.login;

  const BUY = '[data-testid="purchase-cta-button"], button[class*="_sidebarBuyButton_"]';
  const GATE = 'section[data-testid="content-gate"]';
  const CHALLENGE = '.cf_challenge_container, #challenge-form, #challenge-running';

  const SETTLE_MS = 45000;          // la fiche est lente à s'afficher dans un onglet d'arrière-plan
  const CHECKOUT_MS = 60000;        // durée du checkout après « Get » (prolongée à chaque clic)
  const USER_WAIT_MS = 10 * 60000;  // temps laissé à l'utilisateur pour un captcha / une vérification

  // Repères posés avant un clic ou un rechargement, pour conclure correctement après.
  const CLICKED = 'fgc.epic.clicked';
  const RELOADED = 'fgc.epic.reloaded';
  const mark = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* stockage bloqué : tant pis */ } },
    clear() { try { sessionStorage.removeItem(CLICKED); sessionStorage.removeItem(RELOADED); } catch (e) { /* idem */ } },
  };

  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  function snapshot() {
    const nav = document.querySelector('egs-navigation'); // son attribut isloggedin n'apparaît qu'une fois la page prête
    const attr = nav ? nav.getAttribute('isloggedin') : null;
    const gate = document.querySelector(GATE);
    const buy = document.querySelector(BUY);
    return {
      title: document.title,
      hasChallenge: document.querySelector(CHALLENGE) !== null,
      gateText: gate ? clean(`${gate.getAttribute('aria-label') || ''} ${gate.textContent}`) : null,
      gateLoading: document.querySelector('[data-testid="content-gate-loading"]') !== null,
      buyLabel: buy ? clean(buy.textContent) : null,
      signedIn: attr === null ? null : attr === 'true',
    };
  }

  // null tant que la page hésite (chargement, bouton pas encore là).
  function settledState() {
    const state = E.classify(snapshot());
    return state === 'loading' || state === 'unknown' ? null : state;
  }

  function frameDocs() {
    const docs = [];
    for (const f of document.querySelectorAll('iframe')) {
      try {
        if (f.contentDocument) docs.push(f.contentDocument);
      } catch (e) { /* iframe d'une autre origine */ }
    }
    return docs;
  }

  // Le checkout vit dans une fenêtre de dialogue et/ou une iframe de même origine.
  function checkoutRoots() {
    return [...document.querySelectorAll('[role="dialog"]'), ...frameDocs()];
  }

  const enabledButtons = (roots) => roots.flatMap((r) => [...r.querySelectorAll('button')]).filter((b) => !b.disabled);

  function captchaVisible() {
    return [document, ...frameDocs()].some((d) => [...d.querySelectorAll('iframe')].some((f) => {
      if (!E.isCaptchaSrc(f.src)) return false;
      const rect = f.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && f.ownerDocument.defaultView.getComputedStyle(f).visibility !== 'hidden';
    }));
  }

  function deviceNotSupportedContinue() {
    const dialogs = [...document.querySelectorAll('[role="dialog"]'), ...frameDocs().flatMap((d) => [...d.querySelectorAll('[role="dialog"]')])];
    for (const dialog of dialogs) {
      if (!E.isDeviceNotSupported(dialog.textContent)) continue;
      const button = [...dialog.querySelectorAll('button')].find((b) => !b.disabled && clean(b.textContent).toLowerCase() === 'continue');
      if (button) return button;
    }
    return null;
  }

  // Après « Get » : valide les fenêtres une à une. Renvoie 'done', 'unverified' (on a validé mais la fiche
  // n'a pas basculé sur « In Library ») ou 'timeout' (aucune fenêtre reconnue).
  async function completePurchase() {
    const clicked = new Set();
    let deadline = Date.now() + CHECKOUT_MS;
    let clearCaptcha = null;
    let validated = false;

    while (Date.now() < deadline) {
      if (E.classify(snapshot()) === 'owned') return 'done';

      if (captchaVisible()) { // on ne clique rien tant qu'un captcha attend la personne
        if (!clearCaptcha) {
          clearCaptcha = page.attention('Epic demande un captcha : à toi de jouer.');
          deadline = Date.now() + USER_WAIT_MS;
        }
        await page.sleep(1000);
        continue;
      }
      if (clearCaptcha) { // passé : Epic peut redemander l'étape interrompue
        clearCaptcha();
        clearCaptcha = null;
        clicked.clear();
        deadline = Date.now() + CHECKOUT_MS;
        await page.sleep(3000);
        continue;
      }

      const device = deviceNotSupportedContinue();
      if (device) {
        page.click(device);
        await page.sleep(700);
        continue;
      }

      const buttons = enabledButtons(checkoutRoots());
      const label = E.chooseConfirmLabel(buttons.map((b) => clean(b.textContent)), clicked);
      if (label) {
        clicked.add(label);
        validated = true;
        page.click(buttons.find((b) => clean(b.textContent).toLowerCase() === label));
        deadline = Math.max(deadline, Date.now() + 30000);
        await page.sleep(1000);
        continue;
      }
      await page.sleep(400);
    }
    if (clearCaptcha) clearCaptcha();
    return validated ? 'unverified' : 'timeout';
  }

  // Mode « vérifier mes connexions » : lit l'en-tête de la page d'accueil, ne clique rien.
  async function checkLogin() {
    await page.waitFor(() => document.readyState === 'complete', { timeoutMs: 30000 });
    await page.waitFor(() => snapshot().signedIn !== null || E.classify(snapshot()) === 'securityCheck', { timeoutMs: 30000 });
    if (E.classify(snapshot()) === 'securityCheck') return { status: 'needs-human', note: 'Epic affiche une vérification de sécurité' };
    const status = L.verdict(snapshot().signedIn);
    return status === 'error' ? { status, note: 'état de connexion Epic illisible (page modifiée ?)' } : { status };
  }

  async function run(offer, { dryRun, mode }) {
    if (mode === 'login') return checkLogin();
    await page.waitFor(() => document.readyState === 'complete', { timeoutMs: 30000 });
    await page.waitFor(() => snapshot().signedIn !== null, { timeoutMs: 20000 });

    let state = await page.waitFor(settledState, { timeoutMs: SETTLE_MS });
    if (state === null) return { status: 'error', note: `page Epic non prête (${E.classify(snapshot())})` };

    if (state === 'gate' || state === 'securityCheck') { // seul l'utilisateur peut passer ça
      // En simulation : on le signale sans voler le focus ni consommer d'essai avant le passage en réel.
      if (dryRun) return { status: 'dry-run', note: 'Epic demande une vérification (âge, sécurité) : à faire en réel' };
      const clear = page.attention(state === 'gate'
        ? 'Epic demande une vérification (date de naissance…) : à toi de jouer.'
        : 'Epic affiche une vérification de sécurité : à toi de jouer.');
      state = await page.waitFor(() => {
        const s = settledState();
        return s && s !== 'gate' && s !== 'securityCheck' ? s : null;
      }, { timeoutMs: USER_WAIT_MS, intervalMs: 1000 });
      clear();
      if (state === null) return { status: 'needs-human', note: 'vérification Epic non passée à temps' };
    }

    switch (state) {
      case 'signedOut':
        return { status: 'needs-login', note: 'connecte-toi à Epic dans ce navigateur' };
      case 'unavailable':
        return { status: 'unavailable', note: 'jeu indisponible dans ta région ou sur ta plateforme' };
      case 'owned': {
        const mine = mark.get(CLICKED) === offer.key; // on a cliqué « Get » avant un rechargement
        mark.clear();
        return mine ? { status: 'claimed' } : { status: 'already-owned' };
      }
      case 'get': {
        if (dryRun) return { status: 'dry-run', note: 'bouton « Get » trouvé, rien cliqué' };
        if (mark.get(RELOADED) === offer.key) {
          mark.clear();
          return { status: 'error', note: 'commande non terminée après rechargement' };
        }
        mark.set(CLICKED, offer.key);
        page.click(document.querySelector(BUY));
        const outcome = await completePurchase();
        if (outcome === 'done') {
          mark.clear();
          return { status: 'claimed' };
        }
        if (outcome === 'unverified') { // on recharge la fiche pour voir si « In Library » apparaît
          mark.set(RELOADED, offer.key);
          location.reload();
          await page.sleep(30000);
          return { status: 'error', note: 'rechargement sans effet' };
        }
        mark.clear();
        return { status: 'error', note: 'checkout non terminé : aucune fenêtre reconnue après « Get »' };
      }
      default:
        return { status: 'error', note: `bouton « ${snapshot().buyLabel} » au lieu de « Get » : le jeu n'est peut-être plus gratuit` };
    }
  }

  page.start(run);
})();
