# Free Games Claimer (perso) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une extension Chromium (MV3) personnelle qui réclame automatiquement les jeux gratuits d'Epic, Steam et GOG dans la session déjà connectée du navigateur.

**Architecture:** Un service worker déclenche un cycle (alarme, démarrage, bouton). Le cycle découvre les offres de chaque plateforme (fetch public ou page), puis ouvre un onglet inactif par offre. Un script de page, qui n'agit que dans les onglets ouverts par l'extension, fait le claim et renvoie un résultat. Toute la logique est dans de petits fichiers JS « classiques » (pas de build) qui s'attachent à `globalThis.FGC` et s'exportent en CommonJS sous Node, ce qui permet de les tester avec `node --test`.

**Tech Stack:** JavaScript pur, Manifest V3, Node 24 (`node --test`) pour les tests, Python (stdlib) pour générer les icônes. Zéro dépendance.

**Spec:** `docs/design.md`. Ce dépôt n'est pas un dépôt git : il n'y a pas d'étapes de commit, chaque tâche finit par `node --test tests/` au vert.

## Global Constraints
- Manifest V3, Chromium (Chrome, Edge, Brave). JS vanilla, aucun `npm install`, aucune étape de build.
- Permissions exactes : `alarms`, `storage`, `notifications`. Hôtes exacts : `https://store-site-backend-static.ak.epicgames.com/*`, `https://store.epicgames.com/*`, `https://store.steampowered.com/*`, `https://www.gog.com/*`. Ni `tabs`, ni `scripting`, ni `cookies`, ni `<all_urls>`.
- Aucun appel réseau hors epicgames.com, steampowered.com, gog.com. Pas de télémétrie, pas de code distant, pas d'`eval`/`new Function`.
- Zéro dépense : aucun clic si le prix final n'est pas 0 ; Steam refuse tout formulaire dont l'adresse n'est pas `/freelicense/`.
- Les scripts de page n'agissent que dans un onglet que le service worker a ouvert (réponse `claim:true` à `fgc:hello`).
- Captcha, Cloudflare, date de naissance, vérification d'âge Steam : jamais contourné, statut `needs-human`.
- Cycle : toutes les 6 h par défaut (réglable), au démarrage du navigateur et à la demande. Les jeux déjà `claimed`/`already-owned` ne sont jamais retentés.
- Statuts de résultat : `claimed`, `already-owned`, `needs-login`, `needs-human`, `unavailable`, `error`, plus `dry-run` (mode simulation, ne clique pas, ne règle jamais un jeu).
- Epic : pages forcées en anglais (`?lang=en-US`), boutons reconnus par leur texte. Attente utilisateur max 10 min.
- Les chemins sont relatifs à la racine du projet ; l'extension chargeable est `extension/`, les tests sont dans `tests/` (hors de `extension/`).

## Review Focus
1. Offre Epic sans slug exploitable (le « jeu mystère » réel a `productSlug: []`, un tableau) : ignorée sans exception. → Task 2
2. Données Epic réelles où une promo active a `originalPrice: 0` : doit être détectée ; une offre seulement « à venir » ou expirée, non. → Task 2
3. Steam : ligne `ds_owned` ignorée ; formulaire d'un forfait payant (action panier) refusé ; `-50 %` n'est pas gratuit. → Task 3
4. Onglet de claim qui ne répond jamais, ou que l'utilisateur ferme : le claim se résout en `error`/`needs-human` et le cycle continue. → Task 6
5. Cycles qui se chevauchent (alarme pendant un cycle), verrou périmé après un redémarrage du worker, échec réseau d'une plateforme qui ne doit pas bloquer les autres. → Task 5

## Structure des fichiers
```
extension/
  manifest.json            background.js (entrée du worker, importScripts)
  lib/constants.js         lib/policy.js        lib/store.js
  lib/discover-epic.js     lib/discover-steam.js lib/discover-gog.js
  lib/steam-page.js        lib/gog-claim.js     lib/epic-page.js
  lib/cycle.js             lib/claim-tab.js
  content/common.js        content/epic.js      content/steam.js   content/gog.js
  popup/popup.{html,css,js}   options/options.{html,css,js}   icons/*.png
tests/  fixtures/ + un *.test.js par module      tools/make-icons.py      README.md
```
Chaque fichier de `lib/` suit le même modèle : `(function (root) { const FGC = (root.FGC = root.FGC || {}); FGC.<nom> = {...}; if (typeof module === 'object' && module.exports) module.exports = FGC.<nom>; })(globalThis);` et, s'il dépend d'un autre module, `typeof require === 'function' ? require('./x.js') : FGC.x`.

---

### Task 1: Constantes, politique de retry, stockage

**Files:** Create `extension/lib/constants.js`, `extension/lib/policy.js`, `extension/lib/store.js`; Test `tests/policy.test.js`, `tests/store.test.js`

**Interfaces:**
- Produces `FGC.constants`: `PLATFORMS`, `STATUS` (clés `CLAIMED, OWNED, NEEDS_LOGIN, NEEDS_HUMAN, UNAVAILABLE, ERROR, DRY_RUN`), `DEFAULT_SETTINGS = { platforms:{epic:true,steam:true,gog:true}, intervalHours:6, epicCountry:'FR', notifications:true, dryRun:false }`, `MAX_ATTEMPTS=4`, `HISTORY_CAP=200`, `LOCK_TTL_MS=30*60*1000`, `PAUSE_BETWEEN_CLAIMS_MS=5000`, `TAB_TIMEOUT_MS={epic:12*60*1000,steam:120000,gog:120000}`, `ALARM_NAME='fgc-cycle'`.
- Produces `FGC.policy`: `isSettled(status): boolean`, `shouldAttempt(entry: HistoryEntry|undefined): boolean`, `applyResult(history: HistoryEntry[], offer: Offer, result: Result, now: number): HistoryEntry[]` (immutable), `summarize(report): {title:string, message:string}|null`.
- Produces `FGC.store.create(area)` → `{ getSettings(), saveSettings(patch), getHistory(), saveHistory(h), getPlatformStates(), setPlatformState(p, state), getLastRun(), setLastRun(r), acquireLock(now): Promise<boolean>, releaseLock() }`. `area` a `get(keys)`/`set(obj)` async (chrome.storage.local ou faux en mémoire).
- Types : `Offer = {key, platform, title, url, endsAt?}` ; `Result = {status, note?}` ; `HistoryEntry = {key, platform, title, url, status, note?, attempts, at}`.

- [ ] **Step 1: Tests `policy.test.js`.** `shouldAttempt(undefined)===true` ; entrée `claimed` ou `already-owned` → `false` ; `unavailable` → `false` ; `dry-run` → `true` ; `error` avec `attempts:3` → `true`, avec `attempts:4` → `false` ; `needs-login` → toujours `true`. `applyResult` : upsert par `key`, `attempts` +1 pour `error`/`needs-human`, inchangé pour `needs-login` et `dry-run`, remise à son état d'origine (pas de mutation de l'argument), tronque à `HISTORY_CAP` en retirant d'abord les plus anciennes entrées réglées. `summarize` : `null` s'il n'y a ni `claimed` ni `needs-*` ; sinon titre `« N jeu(x) ajouté(s) »` et message listant les titres, avec la mention `« à toi de jouer »` pour `needs-human`.
- [ ] **Step 2: Tests `store.test.js`** avec un faux `area` en mémoire. `getSettings()` sur stockage vide → `DEFAULT_SETTINGS` ; sur valeur corrompue (`settings: 42`) → défauts ; `saveSettings({platforms:{gog:false}})` fusionne en profondeur sans effacer `epic`/`steam`. `acquireLock(1000)` → `true`, second `acquireLock(2000)` → `false`, `acquireLock(1000+LOCK_TTL_MS+1)` → `true` (verrou périmé), après `releaseLock()` → `true`.
- [ ] **Step 3: Lancer `node --test tests/` → les deux fichiers échouent (modules absents).**
- [ ] **Step 4: Implémenter les trois modules** selon les interfaces ci-dessus (fusion profonde limitée aux clés connues de `DEFAULT_SETTINGS`).
- [ ] **Step 5: `node --test tests/` → tout passe.**

### Task 2: Découverte Epic

**Files:** Create `extension/lib/discover-epic.js`, `tests/fixtures/epic-free-games.json` (copie de la vraie réponse du 2026-12-14, déjà téléchargée dans `$TEMP/epic.json`), `tests/discover-epic.test.js`

**Interfaces:**
- Consumes: `FGC.constants`.
- Produces `FGC.discoverEpic`: `apiUrl(country: string): string` (`https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=<C>&allowCountries=<C>`), `parseOffers(json: object, now: Date): Offer[]`, `fetchOffers(settings, fetchImpl = fetch, now = new Date()): Promise<Offer[]>` (lève `Error('epic-store-changed…')` si HTTP non-OK ou JSON sans `data.Catalog.searchStore.elements`).

- [ ] **Step 1: Tests.** Avec la fixture et `now = 2026-12-14T12:00Z` : exactement 1 offre, `title:'Skull and Bones Deluxe Edition'`, `key:'epic:p/skull-and-bones--deluxe-edition'`, `url:'https://store.epicgames.com/en-US/p/skull-and-bones--deluxe-edition?lang=en-US'`, `endsAt:'2026-12-17T16:00:00.000Z'` (le jeu mystère, sans slug et seulement « à venir », est ignoré). Avec `now = 2026-12-18T00:00Z` → `[]` (expiré). Cas construits : `productSlug:'cardpocalypse/home'` → slug `cardpocalypse` ; slug pris dans `offerMappings[].pageSlug` avant `productSlug` ; `categories` contenant `{path:'bundles'}` → chemin `bundle/` ; `productSlug` tableau ou vide → offre ignorée sans exception ; `discountPrice:1999` avec promo active → ignorée ; `fetchOffers` avec un faux `fetch` répondant 500 → rejette `/epic-store-changed/`.
- [ ] **Step 2: Lancer → échec. Step 3: Implémenter** : une offre est active si `price.totalPrice.discountPrice === 0` ET un groupe de `promotions.promotionalOffers[].promotionalOffers[]` a `discountSetting.discountPercentage === 0` avec `startDate <= now < endDate` (ne pas exiger `originalPrice > 0` : la donnée réelle l'a à 0). Slug : premiers `pageSlug` de chaîne non vide parmi `catalogNs.mappings`, `offerMappings`, puis `productSlug` (chaîne uniquement, découpée au premier `/`).
- [ ] **Step 4: `node --test tests/` → vert.**

### Task 3: Découverte Steam et garde-fous de page

**Files:** Create `extension/lib/discover-steam.js`, `extension/lib/steam-page.js`, `tests/fixtures/steam-search-empty.html` (réponse réelle du jour, 0 ligne), `tests/fixtures/steam-search-rows.html` (synthétique : une ligne libre, une ligne `ds_owned`, une ligne bundle), `tests/discover-steam.test.js`, `tests/steam-page.test.js`

**Interfaces:**
- Produces `FGC.discoverSteam`: `SEARCH_URL = 'https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1'`, `parseSearch(html: string): Offer[]`, `fetchOffers(settings, fetchImpl = fetch): Promise<Offer[]>` (appelle avec `credentials:'include'` ; lève `Error('steam-store-changed…')` si HTTP non-OK ou si `search_result_container` est absent ; 0 ligne = `[]`).
- Produces `FGC.steamPage`: `isFreeToKeep(discountText: string): boolean`, `parseAddToCart(href: string): number|null`, `isFreeLicenseAction(action: string): boolean`, `classifyPath(pathname: string): 'agecheck'|'login'|'app'|'other'`.

- [ ] **Step 1: Tests.** `parseSearch(emptyFixture)` → `[]` sans exception ; `parseSearch(rowsFixture)` → seulement la ligne libre : `key:'steam:app/<id>'`, `url:'https://store.steampowered.com/app/<id>/'`, titre décodé (`&amp;` → `&`). `isFreeToKeep('-100%')` et `' -100 % '` → `true` ; `'-50%'`, `''`, `'-100%x'` → `false`. `parseAddToCart('javascript:addToCart(1234567)')` → `1234567` ; `'javascript:addToCart(abc)'`, `'https://x'` → `null`. `isFreeLicenseAction('https://store.steampowered.com/freelicense/addfreelicense/1234567')` → `true` ; `'https://store.steampowered.com/cart/addtocart'`, `'https://evil.example/freelicense/x'`, `'/freelicense/x'` relatif → `false`. `classifyPath('/agecheck/app/123/')` → `'agecheck'` ; `'/login/'` → `'login'` ; `'/app/123/x/'` → `'app'`.
- [ ] **Step 2: Lancer → échec. Step 3: Implémenter.** `parseSearch` par expressions régulières (le service worker n'a pas de DOM) sur les balises `<a … class="…search_result_row…">` ; ignorer `ds_owned` et les lignes sans `/app/<id>`.
- [ ] **Step 4: `node --test tests/` → vert.**

### Task 4: Découverte GOG et lecture des réponses de claim

**Files:** Create `extension/lib/discover-gog.js`, `extension/lib/gog-claim.js`, `tests/fixtures/gog-state-nogiveaway.json`, `tests/fixtures/gog-state-giveaway.json` (synthétique : même structure que la vraie, avec une section `GIVEAWAY_SECTION`), `tests/discover-gog.test.js`, `tests/gog-claim.test.js`

**Interfaces:**
- Produces `FGC.discoverGog`: `HOME_URL='https://www.gog.com/en/'`, `parseGiveaway(html: string, now: Date): Offer|null` (lève `Error('gog-store-changed…')` si `<script id="gogcom-store-state" type="application/json">` ou la liste de sections est absente), `fetchOffers(settings, fetchImpl = fetch): Promise<Offer[]>`.
- Produces `FGC.gogClaim`: `STATUS_URL='https://www.gog.com/giveaway/status'`, `CLAIM_URL='https://www.gog.com/giveaway/claim'`, `interpretStatus(httpStatus: number, body: string): 'needs-login'|'no-offer'|'owned'|'claimable'|'error'`, `interpretClaim(httpStatus: number, body: string): 'claimed'|'already-owned'|'needs-login'|'error'`.

- [ ] **Step 1: Tests.** Le HTML est fabriqué dans le test en enveloppant la fixture dans la balise `<script id="gogcom-store-state" …>`. Sans giveaway → `null` ; avec → `{key:'gog:giveaway/<slug>', url:'https://www.gog.com/en/game/<slug>', title, endsAt}` ; `endDate` passée → `null` ; HTML sans la balise → lève `/gog-store-changed/`. `interpretStatus` : `401`/`403` → `needs-login`, `404` → `no-offer`, `200 {"isClaimed":true}` → `owned`, `200 {"isClaimed":false}` → `claimable`, `500` → `error`. `interpretClaim` : `200 {}` et `200 ''` → `claimed` ; `200 {"message":"Already claimed"}` → `already-owned` ; `401` → `needs-login` ; `200 {"message":"autre"}` → `error`.
- [ ] **Step 2: Lancer → échec. Step 3: Implémenter** (parsing JSON défensif : toute structure inattendue dans une section présente lève `gog-store-changed`, une absence de produit = `null`).
- [ ] **Step 4: `node --test tests/` → vert.**

### Task 5: Orchestration du cycle

**Files:** Create `extension/lib/cycle.js`; Test `tests/cycle.test.js`

**Interfaces:**
- Consumes: `FGC.store`, `FGC.policy`, `FGC.constants`.
- Produces `FGC.cycle.run(deps, opts): Promise<CycleReport>` avec `deps = { store, discoverers: {epic, steam, gog}: (settings)=>Promise<Offer[]>, claim: (offer, {dryRun, timeoutMs})=>Promise<Result>, notify: ({title, message})=>Promise<void>, now: ()=>number, sleep: (ms)=>Promise<void> }`, `opts = { reason: string }` et `CycleReport = { skipped?: 'locked'|'disabled', platforms: {[p]: {state:'ok'|'needs-login'|'needs-human'|'error', results: {key,title,status}[], note?}} }`.

- [ ] **Step 1: Tests avec dépendances factices.** (a) offre nouvelle → `claim` appelé une fois, historique `claimed`, `notify` appelé une fois avec un titre contenant `1`. (b) offre déjà `claimed` dans l'historique → `claim` jamais appelé. (c) `claim` renvoie `needs-login` pour la 1re offre Epic → la 2e offre Epic n'est pas tentée, état Epic `needs-login`, Steam traité normalement. (d) le découvreur Epic rejette → état Epic `error`, Steam et GOG tournent quand même, le cycle ne rejette pas. (e) `dryRun:true` → `claim` reçoit `dryRun:true`, historique `dry-run`, et un 2e cycle retente (non réglé). (f) verrou déjà pris (frais) → rapport `{skipped:'locked'}`, rien d'appelé ; verrou périmé → le cycle s'exécute. (g) le verrou est relâché même si `claim` lève une exception. (h) plateforme désactivée dans les réglages → son découvreur n'est pas appelé. (i) `sleep` appelé avec `PAUSE_BETWEEN_CLAIMS_MS` entre deux claims d'une même plateforme, pas après le dernier. (j) `notifications:false` → `notify` jamais appelé.
- [ ] **Step 2: Lancer → échec. Step 3: Implémenter** : `try/finally` autour de tout ; l'exception d'un `claim` devient `{status:'error', note}` ; sauvegarde de l'historique après chaque résultat ; `setLastRun({at, reason})` et états de plateforme enregistrés en fin de cycle.
- [ ] **Step 4: `node --test tests/` → vert.**

### Task 6: Onglets de claim, service worker, manifeste

**Files:** Create `extension/lib/claim-tab.js`, `extension/background.js`, `extension/manifest.json`; Test `tests/claim-tab.test.js`, `tests/background-smoke.test.js`

**Interfaces:**
- Produces `FGC.claimTab.create({ chromeApi, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout })` → `{ claim(offer, {dryRun, timeoutMs}): Promise<Result>, onMessage(msg, sender): object|undefined, onTabRemoved(tabId): void }`.
- Messages (champ `type`) : `fgc:hello` → `{claim:true, offer, dryRun}` si `sender.tab.id` est un onglet enregistré, sinon `{claim:false}` ; `fgc:result` (`{result}`) → résout le claim ; `fgc:attention` (`{note}`) → `tabs.update(id,{active:true})` + `windows.update(windowId,{focused:true,drawAttention:true})` ; `fgc:ping` → `{ok:true}`.
- `background.js` (script classique, `importScripts` des fichiers de `lib/`) : crée l'alarme `ALARM_NAME` (période = `intervalHours*60` min, recréée quand les réglages changent), lance un cycle au démarrage si `lastRun` est plus vieux que l'intervalle, répond à `fgc:runNow` (cycle forcé, non bloquant) et `fgc:getState` (`{settings, history, platformStates, lastRun, running}`), construit `notify` avec `chrome.notifications.create`.

- [ ] **Step 1: Tests `claim-tab.test.js` avec un faux `chromeApi` et des minuteurs contrôlés.** `claim()` crée l'onglet `{url: offer.url, active:false}` ; `hello` d'un `tabId` inconnu → `{claim:false}` ; `hello` du bon onglet → `{claim:true, offer, dryRun}` ; `fgc:result` `claimed` → la promesse se résout `claimed` et `tabs.remove` est appelé ; **délai dépassé → résout `{status:'error', note:/délai/}` et ferme l'onglet** ; **`onTabRemoved` avant résultat → résout `{status:'needs-human', note:/fermé/}`** ; un `fgc:result` tardif après résolution est ignoré sans exception ; `fgc:attention` appelle `tabs.update` et `windows.update`.
- [ ] **Step 2: Test `background-smoke.test.js`** : exécuter `background.js` dans un contexte `vm` avec un faux `chrome` (alarms, storage.local, runtime.onMessage/onInstalled/onStartup, tabs, windows, notifications) et un `importScripts` qui évalue les fichiers de `lib/` ; assert : aucune exception au chargement, `onAlarm`, `onMessage`, `onInstalled` et `onStartup` ont chacun un écouteur, et un message `fgc:getState` renvoie les réglages par défaut.
- [ ] **Step 3: Lancer → échec. Step 4: Implémenter** `claim-tab.js`, `background.js`, puis écrire `manifest.json` conforme aux Global Constraints (`content_scripts` : un bloc par plateforme, `js` = `["content/common.js","lib/<page>.js","content/<plateforme>.js"]`, `run_at:"document_idle"`, `all_frames:false` ; `action.default_popup` ; `options_ui` avec `open_in_tab:true` ; icônes 16/32/48/128).
- [ ] **Step 5: `node --test tests/` → vert.**

### Task 7: Scripts de page (Epic, Steam, GOG)

**Files:** Create `extension/content/common.js`, `extension/lib/epic-page.js`, `extension/content/epic.js`, `extension/content/steam.js`, `extension/content/gog.js`; Test `tests/epic-page.test.js`

**Interfaces:**
- Produces `FGC.page` (`content/common.js`) : `sleep(ms)`, `waitFor(fn, {timeoutMs, intervalMs=500}): Promise<T|null>`, `start(runner: (offer, ctx:{dryRun})=>Promise<Result>)` (envoie `fgc:hello`, sort sans rien faire si `claim:false`, lance un `fgc:ping` toutes les 20 s, convertit une exception du runner en `{status:'error'}`, envoie `fgc:result`), `attention(note)` (envoie `fgc:attention`, affiche une bannière fixe en haut de la page et préfixe le titre de l'onglet).
- Produces `FGC.epicPage` : `classify(s: {title, hasChallenge, gateText: string|null, buyLabel: string|null, signedIn: boolean|null}): 'securityCheck'|'signedOut'|'unavailable'|'gate'|'loading'|'owned'|'get'|'other'|'unknown'` ; `chooseConfirmLabel(labels: string[], clicked: Set<string>): string|null` (priorité `i accept`, `add to library`, `place order`, jamais deux fois la même) ; `isDeviceNotSupported(text: string): boolean`.

- [ ] **Step 1: Tests `epic-page.test.js`.** `classify` : titre `Just a moment...` → `securityCheck` ; `buyLabel:'Get'` → `get` ; `'In Library'` → `owned` ; `'Loading'` → `loading` ; **`'Buy Now'` → `other` (jamais `get`, c'est le garde-fou zéro dépense)** ; `gateText:'This content is currently unavailable in your platform or region.'` → `unavailable` ; `gateText:'Enter your date of birth'` → `gate` ; `signedIn:false` sans bouton `Get` utilisable → `signedOut` ; tout `null` → `unknown`. `chooseConfirmLabel(['Place Order','I accept'], new Set())` → `'i accept'` ; avec `'i accept'` déjà cliqué → `'place order'` ; aucun label connu → `null`. `isDeviceNotSupported('Device not supported')` → `true`.
- [ ] **Step 2: Lancer → échec. Step 3: Implémenter `epic-page.js` et `common.js`.**
- [ ] **Step 4: Écrire `content/epic.js`.** Attendre jusqu'à 45 s un état stable ; `signedOut` → `needs-login` ; `unavailable` → `unavailable` ; `gate`/`securityCheck` → `FGC.page.attention` puis attente jusqu'à 10 min d'un changement d'état, sinon `needs-human` ; `owned` → `already-owned` ; `get` en simulation → `dry-run` (note « bouton Get trouvé ») sans clic ; sinon un clic sur « Get », puis une boucle (documents same-origin : page + iframes accessibles) qui, à chaque tour : détecte un captcha (`attention`, aucun clic tant qu'il est visible), ferme la fenêtre « Device not supported » (bouton Continue), clique une fois chaque label de `chooseConfirmLabel`, et s'arrête avec `claimed` quand le bouton d'achat de la page passe à « In Library » ; au bout de 60 s sans fin (prolongé à chaque clic) → `error` « checkout non terminé ».
- [ ] **Step 5: Écrire `content/steam.js`.** Chemin `agecheck` → `FGC.page.attention` puis `needs-human` ; `login` → `needs-login` ; sinon attendre `div.game_area_purchase_game` ; marqueur « déjà dans la bibliothèque » (`.game_area_already_owned`) → `already-owned` ; chercher le bloc dont `.discount_pct` passe `isFreeToKeep`, lire `div.btn_addtocart a`, `parseAddToCart` ; aucun bloc gratuit → `unavailable` ; simulation → `dry-run` ; sinon retrouver `form[name="add_to_cart_<id>"]`, **refuser (`error`, « formulaire non gratuit ») si `isFreeLicenseAction(form.getAttribute('action'))` est faux**, l'envoyer avec `fetch` (même origine, `credentials:'same-origin'`, corps `URLSearchParams` du `FormData`) ; redirection vers `/login` → `needs-login` ; puis re-télécharger la fiche et conclure `claimed` seulement si elle contient `game_area_already_owned`.
- [ ] **Step 6: Écrire `content/gog.js`** : `fetch(STATUS_URL)` → `interpretStatus` ; `needs-login`/`no-offer`(→ `unavailable`)/`owned`(→ `already-owned`) renvoyés tels quels ; `claimable` en simulation → `dry-run` ; sinon `fetch(CLAIM_URL)` → `interpretClaim`, puis re-lecture du statut : `claimed` seulement si `isClaimed:true`.
- [ ] **Step 7: Vérifier le DOM réel d'Epic dans le navigateur intégré** (sans connexion) : ouvrir la fiche de *Skull and Bones Deluxe Edition* et exécuter le code d'extraction de l'instantané utilisé par `epic.js` (en console) ; attendu : `buyLabel` lisible (« Get ») ou, si Epic exige la connexion, `signedIn:false` correctement détecté. Corriger les sélecteurs de `epic.js` d'après ce qui est observé, et noter dans `README.md` tout écart avec les sélecteurs supposés.
- [ ] **Step 8: `node --test tests/` → vert** et `node --check` sur chaque fichier de `content/`.

### Task 8: Popup, options, icônes, README

**Files:** Create `extension/popup/popup.{html,css,js}`, `extension/options/options.{html,css,js}`, `tools/make-icons.py`, `extension/icons/{16,32,48,128}.png`, `README.md`

**Interfaces:**
- Consumes: messages `fgc:getState`, `fgc:runNow` ; `chrome.storage.onChanged` pour rafraîchir l'affichage ; réglages `FGC.constants.DEFAULT_SETTINGS`.

- [ ] **Step 1: `tools/make-icons.py`** : génère 4 PNG carrés (dégradé + cadeau/coche simple) avec `zlib`/`struct` uniquement ; lancer ; les 4 fichiers existent et commencent par la signature PNG.
- [ ] **Step 2: Popup** : une pastille d'état par plateforme (ok / connexion requise / à toi de jouer / erreur, avec la note), « dernière vérification », les 20 derniers jeux (titre cliquable, statut, date), un bouton « Vérifier maintenant » désactivé pendant un cycle, un lien vers les options. Textes en français. Aucune ressource externe (pas de CDN, pas de police distante).
- [ ] **Step 3: Options** : cases des trois plateformes, intervalle (1 à 24 h), pays Epic (liste courte + champ libre de 2 lettres), notifications, **mode simulation** avec une phrase qui dit qu'il ne clique rien ; enregistrement immédiat via `saveSettings`.
- [ ] **Step 4: `README.md`** : installation (`chrome://extensions` → mode développeur → « Charger l'extension non empaquetée » → dossier `extension/`), premier essai en mode simulation puis en réel avec le jeu Epic du moment, ce que l'extension ne fait jamais, comment lire le code (un fichier par rôle), où corriger un sélecteur quand un site change.
- [ ] **Step 5: Vérifier le rendu** en ouvrant `popup.html` et `options.html` dans le navigateur intégré avec un faux `chrome` injecté ; capture d'écran, aucune erreur console.

### Task 9: Audit automatique de confiance et vérification finale

**Files:** Create `tests/trust.test.js`, `tests/manifest.test.js`

- [ ] **Step 1: `manifest.test.js`.** Le manifeste est du JSON valide, `manifest_version === 3`, `permissions` égale exactement `['alarms','storage','notifications']`, `host_permissions` égale exactement les quatre hôtes des Global Constraints, aucune permission ni `matches` contenant `<all_urls>` ou `*://*/*`, chaque fichier cité (service worker, scripts de contenu, popup, options, icônes) existe, et chaque fichier de `lib/` utilisé par `background.js` est bien dans son `importScripts`.
- [ ] **Step 2: `trust.test.js`.** Parcourt tous les fichiers de `extension/` : aucun `eval(`, `new Function`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `import(` dynamique ni `<script src="http` ; toute URL `http(s)://…` trouvée dans le code a un hôte parmi `epicgames.com`, `steampowered.com`, `gog.com` (ou `www.w3.org` pour les espaces de noms SVG).
- [ ] **Step 3: Lancer toute la suite** : `node --test tests/` → 0 échec ; `node --check` sur chaque `.js` de `extension/`.
- [ ] **Step 4: Relire `docs/design.md` contre le code** : chaque Objectif, Anti-objectif et Décision a un fichier ou un test ; écrire dans la réponse finale ce qui n'a pas pu être vérifié (clics réels sur les comptes de l'utilisateur).
