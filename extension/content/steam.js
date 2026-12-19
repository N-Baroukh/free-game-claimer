// Steam : lit la fiche du jeu et, seulement si l'offre est à -100 %, envoie le formulaire de licence gratuite.
(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const page = FGC.page;
  const S = FGC.steamPage;
  const L = FGC.login;

  const AGE_WAIT_MS = 90000; // le temps de répondre à la vérification d'âge, Steam recharge alors la page

  const text = (el) => (el ? String(el.textContent).replace(/\s+/g, ' ').trim() : '');

  // L'en-tête est rendu côté serveur : #account_pulldown n'existe que connecté.
  function signedIn() {
    if (!document.querySelector('#global_actions')) return null;
    return document.querySelector('#account_pulldown') !== null;
  }

  // Mode « vérifier mes connexions » : lit l'en-tête de la page d'accueil, ne clique rien.
  async function checkLogin() {
    await page.waitFor(() => document.readyState === 'complete', { timeoutMs: 30000 });
    await page.waitFor(() => signedIn() !== null, { timeoutMs: 30000 });
    const status = L.verdict(signedIn());
    return status === 'error' ? { status, note: 'en-tête Steam illisible (page modifiée ?)' } : { status };
  }

  async function run(offer, { dryRun, mode }) {
    if (mode === 'login') return checkLogin();
    const kind = S.classifyPath(location.pathname);
    if (kind === 'login') return { status: 'needs-login', note: 'connecte-toi à Steam dans ce navigateur' };
    if (kind === 'agecheck') {
      if (dryRun) return { status: 'dry-run', note: 'Steam demande une vérification d’âge : à faire en réel' };
      const clear = page.attention('Steam demande une vérification d’âge : à toi de jouer.');
      await page.sleep(AGE_WAIT_MS); // si l'utilisateur répond, la page se recharge et un nouveau script reprend
      clear();
      return { status: 'needs-human', note: 'vérification d’âge Steam' };
    }

    await page.waitFor(() => document.readyState === 'complete', { timeoutMs: 30000 });
    if (signedIn() === false) return { status: 'needs-login', note: 'connecte-toi à Steam dans ce navigateur' };

    const found = await page.waitFor(
      () => document.querySelector('.game_area_already_owned, div.game_area_purchase_game'),
      { timeoutMs: 30000 },
    );
    if (!found) return { status: 'error', note: 'fiche Steam illisible (page modifiée ?)' };
    if (document.querySelector('.game_area_already_owned')) return { status: 'already-owned' };

    // Seule une promo à -100 % compte, et seul un forfait du jeu (lien addToCart) : les lots (bundles) sont ignorés.
    let subId = null;
    for (const block of document.querySelectorAll('div.game_area_purchase_game')) {
      if (!S.isFreeToKeep(text(block.querySelector('.discount_pct')))) continue;
      const link = block.querySelector('div.btn_addtocart a');
      subId = S.parseAddToCart(link ? link.getAttribute('href') : null);
      if (subId !== null) break;
    }
    if (subId === null) return { status: 'unavailable', note: 'aucune offre à -100 % sur la fiche' };
    if (dryRun) return { status: 'dry-run', note: `offre à -100 % trouvée (forfait ${subId}), rien envoyé` };

    // « Ajouter au compte » est un lien javascript: qu'un script de page ne peut pas exécuter :
    // on envoie nous-mêmes son formulaire, et seulement s'il s'agit d'une licence gratuite.
    const form = document.querySelector(`form[name="add_to_cart_${subId}"]`);
    if (!form) return { status: 'error', note: 'formulaire « Ajouter au compte » introuvable' };
    const action = new URL(form.getAttribute('action') || '', location.href).href;
    if (!S.isFreeLicenseAction(action)) return { status: 'error', note: 'formulaire non gratuit : refusé' };

    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (typeof value === 'string') body.append(name, value);
    const res = await fetch(action, { method: 'POST', body, credentials: 'same-origin' });
    if (res.redirected && new URL(res.url).pathname.startsWith('/login')) {
      return { status: 'needs-login', note: 'connecte-toi à Steam dans ce navigateur' };
    }

    // On ne croit pas la réponse : on relit la fiche et on cherche le marqueur « déjà dans ta bibliothèque ».
    const check = await fetch(location.pathname, { credentials: 'same-origin' });
    const html = await check.text();
    return html.includes('game_area_already_owned')
      ? { status: 'claimed' }
      : { status: 'error', note: `Steam n'a pas confirmé l'ajout (HTTP ${res.status})` };
  }

  page.start(run);
})();
