# Free Games Perso

Extension de navigateur personnelle qui réclame automatiquement les jeux gratuits d’**Epic Games Store**, **GOG** et **Steam**, dans le navigateur où tu es déjà connecté. Aucune dépendance, aucun build, aucun serveur : du JavaScript lisible, que tu peux relire en une soirée.

## Installer (Opera, Chrome, Edge, Brave…)

1. Ouvre la page des extensions : `opera://extensions` (Opera et Opera GX), `chrome://extensions` ou `edge://extensions`.
2. Active **Mode développeur** (interrupteur en haut à droite).
3. **Charger l’extension non empaquetée** → choisis le dossier `extension/`.

Opera est basé sur Chromium et accepte les extensions Manifest V3 chargées ainsi, mais cette extension n’a été testée que par ses tests automatiques et sur les pages des magasins, pas encore dans Opera lui-même. Si Opera affiche une erreur au chargement, c’est la première chose à me renvoyer.

L’extension ne change que quand *tu* modifies ces fichiers : pas de mise à jour automatique, pas de store entre elle et toi.

Pré-requis : être connecté à chaque plateforme dans ce navigateur (Epic, Steam, GOG). L’extension n’a jamais ton mot de passe : elle utilise ta session.

## Premier lancement : simulation

À l’installation, le **mode simulation** est actif. L’extension cherche les jeux gratuits, ouvre leurs pages, vérifie qu’elle les lit bien… et ne clique rien. Tu le vois dans le popup (bandeau jaune, jeux marqués « Simulation »).

1. Clique **Vérifier maintenant** dans le popup.
2. Si un jeu gratuit est affiché en « Simulation » : la lecture fonctionne.
3. Clique **Passer en réel**. Le prochain cycle réclame pour de vrai.

## Ce qu’elle fait

- Toutes les 6 h (réglable de 1 à 24 h), au démarrage du navigateur, et à la demande : cherche les offres en cours.
- Ouvre un onglet **en arrière-plan** par jeu, réclame, ferme l’onglet.
- Une notification groupée à la fin : jeux ajoutés, ou action nécessaire de ta part.

## Vérifier que tu es connecté

Sans jeu gratuit en cours, aucun onglet n’est ouvert, donc l’extension ne peut pas voir si tu es connecté. Le bouton **Vérifier mes connexions** du popup règle ça : il ouvre brièvement, en arrière-plan, la page d’accueil de chaque plateforme active et lit l’état de ta session.

- **Connecté** : la session est bonne.
- **Non connecté** : connecte-toi à la plateforme dans ce navigateur.
- **Indéterminée** : la page n’a pas pu être lue (vérification de sécurité, page modifiée). Passe la souris sur l’étiquette pour la raison.

Rien n’est cliqué ni réclamé : Epic et Steam lisent l’en-tête de la page, GOG lit `userData.json`. Un vrai claim met aussi cet état à jour (réussi : connecté, « Connexion requise » : non connecté).

## Ce qu’elle ne fait jamais

- **Dépenser de l’argent.** Epic : seul le bouton « Get » (jeu gratuit) est cliqué, jamais « Buy Now ». Steam : le formulaire n’est envoyé que s’il pointe vers `/freelicense/`, l’adresse des licences gratuites. GOG : appelle uniquement le giveaway.
- **Contourner un captcha, Cloudflare, une date de naissance ou une vérification d’âge.** L’onglet passe au premier plan avec une bannière et attend que tu le fasses (10 minutes maximum), sinon le jeu est marqué « À toi de jouer » et réessayé au cycle suivant (4 essais maximum).
- **Agir sur un onglet que tu as ouvert toi-même.** Les scripts de page ne font rien tant que le service worker ne leur a pas dit « cet onglet est le mien ».
- **Parler à quelqu’un d’autre que les trois magasins.** Aucune télémétrie, aucun code distant, aucun `eval`. Les permissions sont exactement : `alarms`, `storage`, `notifications`, et les hôtes `epicgames.com`, `steampowered.com`, `gog.com`. Un test (`tests/trust.test.js`) échoue si l’une de ces règles est cassée.

## Résultats possibles

| Résultat | Sens |
|---|---|
| Ajouté | Réclamé, vérifié par la page. |
| Déjà possédé | Rien à faire. |
| Connexion requise | Connecte-toi à la plateforme ; réessayé à chaque cycle. |
| À toi de jouer | Captcha / vérification : à faire dans l’onglet, sinon réessayé. |
| Indisponible | Jeu non disponible dans ta région ou plus gratuit. Non réessayé. |
| Erreur | Page inattendue. Réessayé 4 fois au plus. |
| Simulation | Trouvé, rien cliqué. |

## Quand un magasin change sa page

Les sites changent leurs pages sans prévenir. Quand une plateforme passe en « Erreur », l’endroit à corriger est toujours le même et court :

| Plateforme | Découverte des offres | Réclamation |
|---|---|---|
| Epic | `extension/lib/discover-epic.js` | `extension/content/epic.js` (sélecteurs en tête de fichier), `extension/lib/epic-page.js` (libellés des boutons) |
| Steam | `extension/lib/discover-steam.js` | `extension/content/steam.js`, `extension/lib/steam-page.js` |
| GOG | `extension/lib/discover-gog.js` | `extension/content/gog.js`, `extension/lib/gog-claim.js` |

Après une modification : `chrome://extensions` → bouton de rechargement de l’extension.

## Ce qui a été vérifié, et ce qui ne l’a pas été

Vérifié en réel (14 décembre 2026) : la liste des jeux gratuits Epic, la page d’un jeu Epic (bouton « Get », détection « non connecté »), la page d’accueil GOG (état des giveaways), la recherche et les fiches Steam. Les décisions de chaque plateforme sont couvertes par des tests automatiques.

**Pas vérifié** : le clic de réclamation lui-même sur ton compte. Ce jour-là, seul Epic avait un jeu gratuit, et il faut être connecté pour le réclamer. Les flux Steam et GOG n’ont pas pu être exécutés de bout en bout faute d’offre. D’où le mode simulation au départ, et un premier vrai claim à surveiller.

## Tests

```
node --test "tests/*.test.js"
```

Node 20 ou plus. Les tests couvrent la politique de réessai, le stockage, la lecture des trois magasins (sur des pages réelles enregistrées), le cycle complet, les onglets de claim, le service worker (chargé comme dans un navigateur) et les garde-fous de confiance.

Régénérer les icônes : `python tools/make-icons.py`.

## Structure

```
extension/
  manifest.json        permissions minimales
  background.js        alarme, cycle, onglets : colle uniquement
  lib/                 toute la logique, testée
  content/             scripts de page (Epic, Steam, GOG)
  popup/  options/     interface
docs/design.md         le design approuvé
tests/                 tests automatiques
```
