# Free Games Claimer (perso) — design

Date : 2026-12-14 · Statut : approuvé et implémenté (voir « Écarts et choix du constructeur » en fin de document)

## Intention
Une extension de navigateur personnelle, lisible de bout en bout, qui récupère automatiquement les jeux
temporairement gratuits d'**Epic Games**, **GOG** et **Steam**, sur les comptes déjà connectés dans le
navigateur. Elle remplace une extension open source existante : l'utilisateur ne veut pas faire confiance
au code de quelqu'un d'autre pour une extension qui tourne dans ses sessions connectées.

## Objectifs
- **Automatique** : vérification toutes les 6 h (réglable), au démarrage du navigateur, et à la demande.
- Trois plateformes, chacune activable séparément.
- Notification claire dès qu'il y a quelque chose à dire : « 2 jeux ajoutés », ou « Epic : captcha, à toi de jouer ». Un passage sans nouveauté reste silencieux.
- Historique dans le popup ; ne retente jamais un jeu déjà réclamé ou déjà possédé.
- Code court et lisible : JavaScript pur, zéro dépendance, aucune étape de build.

## Non-objectifs
- Autres boutiques (Prime Gaming, Ubisoft, itch.io…). La structure « un fichier par plateforme » permettra d'en ajouter.
- Firefox / Safari. Version 1 = Chromium (Opera, Chrome, Edge, Brave). L'utilisateur est sur Opera : c'est le navigateur cible, non testé en direct à ce jour.
- Publication sur le Chrome Web Store, mises à jour automatiques.
- Résoudre un captcha ou contourner un 2FA.

## Anti-objectifs (un échec même si « ça marche »)
- **Dépenser de l'argent.** Avant chaque clic, la page doit confirmer que le prix final est 0. Sinon : aucun clic.
- Envoyer quoi que ce soit ailleurs que sur epicgames / gog / steam. Pas de télémétrie, pas de code distant, pas d'`eval`.
- Échouer en silence. Non connecté, captcha, page modifiée : tout est visible dans le popup et en notification.
- Cliquer pendant ta navigation normale. Les scripts de page n'agissent que dans les onglets ouverts par l'extension.

## Contraintes
- Manifest V3, Chromium, JS vanilla (scripts classiques, voir « Écarts »).
- Permissions minimales : `alarms`, `storage`, `notifications` + les domaines des trois plateformes.
  Pas de `tabs`, pas de `cookies`, pas de `<all_urls>`.
- Utilise la session existante du navigateur : aucun mot de passe lu ni stocké.
- Les sites n'ont pas d'API officielle pour ça : c'est fragile par nature, donc sélecteurs isolés par plateforme.

## Référence étudiée
L'extension que tu as en tête est sans doute *Free Game Claimer* de spin311
([dépôt GitHub](https://github.com/spin311/epic-free-games-claim), licence GPL-3.0). J'ai lu ses scripts Epic, Steam et GOG pour
comprendre les flux. **Je ne copie aucun code.** Je reprends des faits (adresses, étapes, noms de boutons), que je
revérifie sur les vraies pages, et j'écris tout moi-même. Ton extension n'a donc aucun lien de licence avec la sienne.

Ce que ça m'a apporté : la façon de claim sur GOG et Steam (ci-dessus), la liste des fenêtres du checkout Epic, et les cas
qui font échouer un claim (captcha, Cloudflare, région, vérification d'âge, onglet fermé avant la réponse de Steam).

Ce qui la distingue de ce que tu veux (observé, sans jugement) :
- Environ 12 000 lignes de TypeScript/React, 3 dépendances npm au runtime et une étape de build, contre environ 1 450 lignes
  de JS lisible ici (1 600 avec le popup et les options), plus autant de tests.
- Plusieurs plateformes de plus (IndieGala, Prime Gaming, Microsoft, Legacy Games…), des permissions plus larges (`tabs`,
  `scripting`, réécriture d'en-têtes réseau pour Amazon) et des pages de l'auteur ouvertes (accueil, nouveautés, don).
  À la désinstallation, une page de son site s'ouvre avec la version, le navigateur, la langue et la date d'installation
  dans l'adresse.
- Dans ce que j'ai lu, je n'ai rien vu qui envoie tes données ailleurs que chez les boutiques. Je n'ai pas audité les
  12 000 lignes pour autant.
- Surtout : le code qui tourne chez toi est celui du Chrome Web Store, pas forcément celui de GitHub, et il se met à jour
  sans te demander. Une extension chargée en local depuis ton dossier ne change que quand tu le décides. C'est le vrai gain de confiance.

## Approches considérées
- **A. Onglets pilotés par un script de page (retenue).** Fait ce que ferait l'utilisateur, captchas visibles,
  réparation facile, code lisible. Plus lent, sensible aux changements de HTML.
- B. Appels directs aux API internes d'achat depuis le service worker. Rapide mais API non documentées,
  jetons anti-bot et captchas difficiles, plus de risque de blocage de compte, moins auditable.
- C. Script externe (Node/Playwright). Oblige à stocker identifiants ou cookies dans un fichier, donc contraire
  au but, et n'est plus une extension.

Le choix de A est mon appel sur la méthode. L'utilisateur a choisi le mode « automatique » et donné le résultat voulu, pas la méthode.

## Décisions
**Cycle.** Alarme (6 h) / démarrage / bouton → découverte par plateforme → file d'attente → un onglet
inactif à la fois, délai max selon la plateforme (Epic 12 min, Steam et GOG 2 min) → le script de page renvoie un résultat → l'onglet est fermé → historique
+ une notification groupée.

**Onglets marqués.** Le script de page demande au service worker « suis-je un onglet de claim ? ».
Sans réponse oui, il ne fait rien.

**Découverte et claim, par plateforme** (vérifié en direct le 2026-12-14, sauf mention) :
- **Epic.** Découverte : endpoint public `freeGamesPromotions`, offres en promotion active à prix final 0
  (*Skull and Bones Deluxe* y est aujourd'hui). Les « jeux mystère » sans lien sont ignorés. Claim : onglet
  `store.epicgames.com/en-US/p/<slug>?lang=en-US` (forcé en anglais pour reconnaître les boutons par leur texte),
  clic sur « Get », puis une boucle valide les fenêtres successives (« Device not supported » → Continue,
  « Add to library » / « Place Order », « I accept » pour les comptes UE), y compris dans l'iframe du checkout, jusqu'à
  « In Library ». Captcha, vérification Cloudflare ou date de naissance demandée : l'onglet passe au premier plan avec
  une bannière, le script attend l'utilisateur jusqu'à 10 min, puis abandonne (`needs-human`).
- **Steam.** Découverte : recherche du store `maxprice=free&specials=1&category1=998` (jeux uniquement), lignes pas
  encore possédées. Elle renvoie 0 jeu aujourd'hui : rien à réclamer sur Steam en ce moment. Claim : sur la fiche,
  seule une offre « -100 % » compte. Le bouton « Ajouter au compte » est un lien `javascript:addToCart(<id>)` qu'un
  script de page ne peut pas déclencher : le script lit le formulaire `add_to_cart_<id>` et l'envoie lui-même à Steam.
  **Il refuse si l'adresse du formulaire n'est pas `/freelicense/`** (un forfait payant remplirait le panier) : c'est le
  garde-fou « zéro dépense » au niveau du code. L'onglet reste ouvert jusqu'à la réponse de Steam. Vérification
  d'âge : `needs-human` (on ne saisit pas de fausse date de naissance).
- **GOG.** Pas de clic à faire. L'accueil public embarque ses données en JSON (`gogcom-store-state`, section
  `GIVEAWAY_SECTION`) ; l'état du compte se lit sur `GET /giveaway/status` et le claim est `GET /giveaway/claim`
  (réponse `{}` = réussi). Ces appels partent d'un onglet gog.com, pour que ta session soit jointe. Vérifié : les deux
  adresses existent (401 sans connexion). Aucun giveaway n'est annoncé aujourd'hui, donc ce flux n'est pas testable en réel.

**Résultats possibles par jeu :** `claimed`, `already-owned`, `unavailable` (région, plus gratuit, plus d'offre),
`needs-login`, `needs-human` (captcha, vérification d'âge), `error`, et `dry-run` (simulation : trouvé, rien cliqué). Un `needs-human` est notifié avec le lien, retenté au
passage suivant, jamais contourné.

**Interface.** Popup : état par plateforme, dernière vérification, 20 derniers jeux, bouton « Vérifier
maintenant ». Options : plateformes actives, intervalle, pays Epic, notifications, **mode simulation**
(trouve et signale, ne clique pas). Le popup affiche un bandeau tant que la simulation est active, avec un bouton « Passer en réel ».
Il affiche aussi, par plateforme, l'état de connexion (« Connecté », « Non connecté », « Indéterminée ») et un bouton
« Vérifier mes connexions ».

**Fichiers.** `extension/manifest.json`, `background.js` (colle uniquement), `lib/` (toute la logique : cycle, politique de
réessai, découverte par plateforme, onglets de claim), `content/{common,epic,gog,steam}.js`, `popup/`, `options/`,
`icons/`. Tests Node dans `tests/`.

## Laissé au constructeur
- Relever sur les vraies pages les sélecteurs et le flux exact : checkout Epic (iframe, « Je suis d'accord »),
  « Ajouter au compte » de Steam, bouton du giveaway GOG. Epic possède aussi une URL de checkout directe par offre :
  à utiliser si elle est plus fiable que la fiche du jeu.
- Icônes (générées, pas de dépendance).
- Textes des messages.

## Vérification prévue
- Tests unitaires Node sur les parseurs, avec de vraies réponses enregistrées (JSON Epic, HTML Steam).
- Contrôle de syntaxe et de validité du manifeste.
- **Limite connue :** je ne peux pas me connecter à tes comptes. Les clics réels seront validés par toi, d'abord en
  mode simulation, puis en réel. Aujourd'hui seul Epic a un jeu à réclamer (*Skull and Bones Deluxe*) : c'est le test
  réel possible. Steam et GOG n'ont rien d'offert en ce moment, leurs flux seront validés au prochain giveaway.

## Écarts et choix du constructeur
Ce qui a changé ou a été décidé pendant la construction, et pourquoi.

- **Scripts classiques, pas de modules ES.** Chaque fichier de `lib/` s'écrit pour fonctionner à la fois sous Node (tests,
  `require`) et dans le navigateur (`importScripts`, balises `<script>`), sans étape de build. Coût : une courte enveloppe
  en tête de chaque fichier.
- **Premier lancement en simulation.** À l'installation, `dryRun` est forcé à vrai et une notification l'annonce : tu vois
  ce que l'extension lirait avant qu'elle ne clique quoi que ce soit. Une mise à jour ne le réactive jamais.
- **Données Epic réelles.** Une promo active a `originalPrice: 0` (pas de filtre sur le prix d'origine) et le jeu mystère a
  `productSlug: []`. Le claim passe par la fiche du jeu, pas par l'URL de checkout directe.
- **Simulation sans effet de bord.** Une page qui demande une vérification (âge, Cloudflare, captcha) renvoie `dry-run` avec
  une note : pas de prise de focus, pas d'essai consommé.
- **Verrou de cycle.** Périmé après 30 min, et levé au démarrage du navigateur et au rechargement de l'extension (le worker
  précédent est alors forcément mort), pour qu'un cycle interrompu ne bloque pas le suivant.
- **Steam : lots ignorés.** Une fiche mêle forfaits du jeu et lots (bundles) dans les mêmes blocs ; seul un forfait avec un
  lien `addToCart` à -100 % est réclamé.
- **Popup : « Passer en réel »** écrit les réglages directement (même validation que le service worker) au lieu d'ajouter un
  message que le web pourrait atteindre. `fgc:runNow` et `fgc:getState` ne sont acceptés que des pages de l'extension.

## Ce qui n'a pas pu être vérifié
- Le clic de réclamation lui-même, sur un vrai compte connecté (Epic, Steam, GOG).
- Le chemin `bundle/` d'Epic pour les lots gratuits (supposé, jamais vu en réel).
- Steam et GOG : aucune offre en cours le 2026-12-14, donc flux testés sur pages enregistrées et sur des fixtures
  synthétiques bâties sur le vrai balisage, pas de bout en bout.

## Vérification des connexions (ajout du 2026-12-14)
Constat : sans offre en cours, aucun onglet de claim n'est ouvert, donc la connexion n'était jamais lue et le popup disait
« OK » à tort pour Steam et GOG. Le bouton « Vérifier mes connexions » comble ce trou.
- **Flux.** `fgc:checkLogins` (pages de l'extension seulement) → `lib/logins.js` ouvre, un par un, la page d'accueil de chaque
  plateforme active dans un onglet inactif, avec le même protocole que les claims mais en mode `login`. Le script de page lit
  la session et répond `logged-in`, `needs-login`, `needs-human` ou `error`. Aucun clic, aucun achat, aucun historique touché.
- **Lecture.** Epic : attribut `isloggedin` de `egs-navigation`. Steam : `#account_pulldown` dans `#global_actions`. GOG :
  `GET /userData.json`, champ booléen `isLoggedIn` (vérifié en direct : 200 + `false` hors connexion).
- **Pas de devinette.** Une page non rendue ou une vérification de sécurité donne « Indéterminée », jamais « Non connecté ».
- **Chaque mode n'accepte que ses verdicts** : un claim ne peut pas répondre « connecté », une vérification ne peut pas
  répondre « ajouté ». Les statuts hors mode deviennent une erreur.
- **Pas de chevauchement** avec un cycle : même verrou de stockage.
- **Un claim met l'état à jour** : réussi ou « déjà possédé » = connecté ; « connexion requise » = non connecté ; erreur ou
  simulation = on garde la dernière valeur connue.
- **Non vérifié en réel** : la lecture « connecté » elle-même (je ne suis connecté à aucune plateforme). Seule la lecture
  « non connecté » a été vue sur les vraies pages.
