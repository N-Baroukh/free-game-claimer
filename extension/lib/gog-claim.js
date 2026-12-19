// GOG : lecture des deux réponses de gog.com/giveaway (chargé aussi dans la page, donc sans dépendance).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const STATUS_URL = 'https://www.gog.com/giveaway/status';
  const CLAIM_URL = 'https://www.gog.com/giveaway/claim';

  const isSignedOut = (status) => status === 401 || status === 403;
  const isOk = (status) => status >= 200 && status < 300;

  function parseJson(body) {
    try {
      const v = JSON.parse(body);
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
    } catch (e) {
      return undefined;
    }
  }

  // GET /giveaway/status : 401 = pas connecté, 404 = aucun giveaway en cours.
  function interpretStatus(httpStatus, body) {
    if (isSignedOut(httpStatus)) return 'needs-login';
    if (httpStatus === 404) return 'no-offer';
    if (!isOk(httpStatus)) return 'error';
    const json = parseJson(body);
    if (!json) return 'error';
    return json.isClaimed === true ? 'owned' : 'claimable';
  }

  // GET /giveaway/claim : un objet vide veut dire « ajouté ».
  function interpretClaim(httpStatus, body) {
    if (isSignedOut(httpStatus)) return 'needs-login';
    if (!isOk(httpStatus)) return 'error';
    if (String(body).trim() === '') return 'claimed';
    const json = parseJson(body);
    if (!json) return 'error';
    if (Object.keys(json).length === 0) return 'claimed';
    if (/already\s+claimed/i.test(String(json.message))) return 'already-owned';
    return 'error';
  }

  FGC.gogClaim = { STATUS_URL, CLAIM_URL, interpretStatus, interpretClaim };
  if (typeof module === 'object' && module.exports) module.exports = FGC.gogClaim;
})(globalThis);
