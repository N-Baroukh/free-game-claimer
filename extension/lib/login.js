// Décisions de la vérification de connexion, côté page (chargé aussi dans la page : aucune dépendance).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  // Endpoint public de GOG : { isLoggedIn: true|false, ... }, vérifié en direct (déconnecté : 200 + isLoggedIn false).
  const USER_DATA_URL = 'https://www.gog.com/userData.json';

  // `signedIn` : true / false / null (l'en-tête de la page n'est pas encore rendu).
  function verdict(signedIn) {
    if (signedIn === true) return 'logged-in';
    if (signedIn === false) return 'needs-login';
    return 'error'; // on ne devine jamais un état de connexion
  }

  // Seule une réponse 200 avec un vrai booléen compte.
  function interpretUserData(httpStatus, body) {
    if (httpStatus !== 200) return 'error';
    let data;
    try {
      data = JSON.parse(body);
    } catch (e) {
      return 'error';
    }
    if (!data || typeof data.isLoggedIn !== 'boolean') return 'error';
    return verdict(data.isLoggedIn);
  }

  FGC.login = { USER_DATA_URL, verdict, interpretUserData };
  if (typeof module === 'object' && module.exports) module.exports = FGC.login;
})(globalThis);
