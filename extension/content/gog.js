// GOG : pas de bouton à cliquer. Les deux adresses du giveaway sont appelées depuis une page gog.com,
// pour que ta session soit jointe à la requête.
(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const page = FGC.page;
  const G = FGC.gogClaim;
  const L = FGC.login;

  async function get(url) {
    const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
    return { status: res.status, body: await res.text() };
  }

  const LOGIN = { status: 'needs-login', note: 'connecte-toi à GOG dans ce navigateur' };

  // Mode « vérifier mes connexions » : une simple lecture de userData.json, rien n'est réclamé.
  async function checkLogin() {
    const res = await get(L.USER_DATA_URL);
    const status = L.interpretUserData(res.status, res.body);
    return status === 'error' ? { status, note: `réponse GOG inattendue (HTTP ${res.status})` } : { status };
  }

  async function run(offer, { dryRun, mode }) {
    if (mode === 'login') return checkLogin();
    const status = await get(G.STATUS_URL);
    switch (G.interpretStatus(status.status, status.body)) {
      case 'needs-login': return LOGIN;
      case 'no-offer': return { status: 'unavailable', note: 'aucun giveaway en cours' };
      case 'owned': return { status: 'already-owned' };
      case 'error': return { status: 'error', note: `statut GOG illisible (HTTP ${status.status})` };
      default: break; // claimable
    }
    if (dryRun) return { status: 'dry-run', note: 'giveaway disponible sur ton compte, rien envoyé' };

    const claim = await get(G.CLAIM_URL);
    const outcome = G.interpretClaim(claim.status, claim.body);
    if (outcome === 'needs-login') return LOGIN;
    if (outcome === 'error') return { status: 'error', note: `réponse GOG inattendue (HTTP ${claim.status})` };

    // On ne croit pas la réponse : le statut du compte doit maintenant dire « déjà réclamé ».
    const after = await get(G.STATUS_URL);
    if (G.interpretStatus(after.status, after.body) !== 'owned') {
      return { status: 'error', note: 'GOG n’a pas confirmé l’ajout' };
    }
    return { status: outcome === 'already-owned' ? 'already-owned' : 'claimed' };
  }

  page.start(run);
})();
