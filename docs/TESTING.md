# Stratégie de tests et intégration continue

Statut au 29 novembre 2026 : CI des lots intégrés vérifiée ; les résultats locaux historiques ne sont pas ceux de la recette finale. Source : sujet B, sections 2.1, 2.2, 2.4 et 3.4.

## Niveaux de tests

| Suite | Outil | Cible |
|---|---|---|
| Unitaire web | Vitest | Règles de file et de synchronisation, indépendantes du navigateur |
| Unitaire backend | Deno Test | Invariants métier, anomalies, exactitude de la synthèse |
| Base | pgTAP | Contraintes, clés étrangères, RLS, idempotence et isolation |
| Intégration | Deno / Vitest selon adaptateur | API, persistance, concurrence, erreurs de fournisseur |
| Manuel sur PWA | Navigateur et appareils de démonstration | Caméra, cache, IndexedDB, coupures, rejeu, fonctionnement local |

## Configuration CI initiale

Workflow `.github/workflows/ci.yml`, déclenchement `push`, `pull_request` et manuel. Trois jobs indépendants :

- Frontend : Node 24, `npm ci`, lint, Vitest, build TypeScript/Vite.
- Backend : Deno 2, `deno test supabase/functions`.
- Database : `npm ci`, `npx supabase start`, `npx supabase db reset`, `npx supabase test db`, arrêt même en cas d’échec.

Les images Docker de CI sont téléchargées par le runner GitHub. Les tests ne dépendent d’aucune clé IA réelle ni de données de production.

## Commandes

```bash
npm run lint -w apps/web
npm run test -w apps/web
npm run build -w apps/web
deno test supabase/functions/_shared
npx supabase test db
```

Les tests SQL nécessitent Supabase démarré. Un test en échec doit faire échouer le job ; ne pas désactiver le contrôle de types ou ignorer une suite pour afficher artificiellement un statut vert.

## Résultats locaux historiques (28 novembre)

| Suite | Résultat local observé |
|---|---|
| Vitest | 16 tests réussis |
| Deno | 10 tests réussis |
| pgTAP | 41 assertions réussies dans 8 fichiers |
| GitHub Actions | Frontend, Backend Deno et Database pgTAP verts sur le correctif final |

## Couverture initiale historique

| Fichier | Couverture prévue | État |
|---|---|---|
| `apps/web/src/features/agent/application/pending-events.test.ts` | Cinq tests : échec de synchronisation, acquittement partiel/complet, acquittement dupliqué, absence de mutation. | Résultat non communiqué. |
| `supabase/functions/_shared/modules/anomalies/domain/duplicate-scan.rule.test.ts` | Cinq tests : 30 s, 59,999 s, 60 s, 90 s et ordre inversé. | Exécution CI observée en échec de typage ; correction proposée. |
| `supabase/tests/infrastructure.test.sql` | Deux vérifications : existence du schéma `auth` et de la table `auth.users`. | Résultat non communiqué. |

Les tests de file ne prouvent pas encore la persistance IndexedDB ni l’idempotence serveur. Les tests de délai ne vérifient pas encore que les événements appartiennent au même badge et sont réellement distincts. Les deux assertions pgTAP ne prouvent pas l’existence du schéma métier ou sa sécurité.

## Incident Deno observé

`deno test supabase/functions/_shared` a échoué sur `npm:@types/node` absent de `node_modules`. Le remplacement de `node:assert/strict` par `jsr:@std/assert@1` a été proposé. La CI finale intègre un contrôle isolé des entrées Edge ; si l’erreur réapparaît, examiner le mode `nodeModulesDir` et les dépendances Deno/npm sans supprimer le typage.

## Matrice des tests critiques et recette restante

| ID | Scénario | Résultat attendu |
|---|---|---|
| T01 | Parent A demande l’enfant de B, y compris via API de données | Refus côté serveur, aucune donnée retournée. |
| T02 | Agent demande anomalies ou statistiques ; responsable autre école | Refus ; rôle et établissement non modifiables par le client. |
| T03 | Échec de connexion pour compte inconnu ou mauvais mot de passe ; tentatives répétées | Message identique, limitation effective. |
| T04 | Jeton expiré ou session déconnectée | Accès protégé refusé. |
| T05 | Vingt scans valides hors réseau puis synchronisation | Vingt événements persistés, exactement vingt passages acceptés. |
| T06 | Coupure après commit serveur, avant réponse ; reprise du même lot | Pas de perte ni de doublon, acquittements cohérents. |
| T07 | Même UUID et autre contenu ; rejeu du QR | Conflit ou rejet, aucun nouveau passage accepté. |
| T08 | Photographie présentée ailleurs ; badge révoqué ou remplacé | Comparaison humaine avant consommation ; refus serveur du rejeu/révocation. |
| T09 | Horloge +2 h ; référence devenue inutilisable | Correction fiable ou revue ; aucune fausse heure de présence. |
| T10 | Fenêtre close sans scan, aucun client connecté | Anomalie automatique unique ; pas d’alerte en présence d’exception. |
| T11 | Scan tardif fiable dans la fenêtre | Réconciliation du passage manquant ; état visible. |
| T12 | Hors fenêtre, point inattendu, deux scans distincts à <60 s | Anomalies attendues ; à 60 s exactes, pas de double scan. |
| T13 | Plafond de messages atteint, y compris concurrence | Anomalies conservées, messages supplémentaires supprimés avec motif. |
| T14 | Clé IA absente, erreur API, schéma invalide deux fois | Gabarit exact ; une nouvelle tentative maximum pour sortie invalide. |
| T15 | Modèle renvoie une valeur inventée ou incohérente | Rejet ou rendu contrôlé ; tous les chiffres issus de la base. |
| T16 | Demandes identiques concurrentes, budget insuffisant | Cache/coalescence ; aucun appel dépassant le plafond réservé. |
| T17 | Clone et seed reproductible, réseau Internet coupé | Démarrage local et parcours de démonstration utilisables après préparation. |
| T18 | QR signé avec fenêtre de 10 secondes, puis fenêtres de 9 secondes ou 5 minutes ; confirmation visuelle et synchronisation différées | Seule une fenêtre exactement égale à 10 secondes peut être scannée ; la confirmation humaine et la synchronisation peuvent suivre après expiration si l'horodatage du scan était valide ; un QR mal formé est rejeté sans consommation. |
| T19 | Ancienne version désactivée puis nouvelle version active sur la même plage de dates ; détection d'un passage manquant | L'ancienne version reste consultable mais n'est plus applicable après sa fermeture ; une seule anomalie est créée sur la nouvelle version. |
| T20 | Une exception résout une anomalie de planning après création de l'alerte ; incidents de sécurité avant et pendant l'exception | Les alertes non envoyées sont supprimées, une rectification va aux parents déjà avertis, et les incidents `DUPLICATE_SCAN`, `QR_DUPLICATION` et `UNRELIABLE_CLOCK` restent ouverts et traçables. |
| T21 | Passage accepté hors fenêtre et passage à un point absent de l'itinéraire | Deux anomalies distinctes (`OUTSIDE_WINDOW` et `UNEXPECTED_CHECKPOINT`) sont enregistrées et reliées au passage concerné. |
| T22 | Configuration d'itinéraire avec jours dupliqués, étapes dans le désordre ou fenêtres qui se chevauchent | La configuration est rejetée ; aucun lot partiel n'est conservé. |

## Vérification finale

Relever les résultats réels de chaque suite et les éventuels scénarios non couverts. Vérifier les logs dans GitHub Actions et le statut du commit livré. Les sept scénarios de la section 3.4 doivent être montrés explicitement dans la vidéo technique, ou une limitation doit être annoncée si non réalisée.

## Résultats de CI frontend observés le 29 novembre

| PR | Run GitHub Actions | Résultat |
|---|---|---|
| 50 | 46202981725 | 3 jobs verts |
| 51 | 46203162246 | 3 jobs verts |
| 52 | 46203298046 | 3 jobs verts |
| 53 | 46203612202 | 3 jobs verts |
| 54 | 46203695045 | 3 jobs verts |
| 55 | 46203790104 | 3 jobs verts |
| 56 | 46204031065 | 3 jobs verts |
| 57 | 46204623304 | 3 jobs verts |

Toutes ces PR sont fusionnées. Vitest couvre notamment CSV, badge et 205 événements en lots ; pgTAP couvre les projections parent et la borne de session. Deno vérifie les règles IA et les entrées Edge ; le script d'audit de secrets est heuristique. Les logs des jobs sont consultables dans [Actions](https://github.com/tedyclivel/badgeControle/actions). À ce stade historique, aucun test navigateur n'avait été exécuté ; voir la validation PR 61 ci-dessous. Les sept scénarios et contrôles responsive sont décrits dans DEMONSTRATION.md et SUIVI_FRONTEND.md. Ne pas présenter les résultats historiques comme le total actuel.

## Recette navigateur reproductible (exécutée ensuite en CI)

Sur un poste avec Supabase local et Vite démarrés, seed fictif uniquement :

```bash
export PASSAGE_PLAYWRIGHT_DIR="$(mktemp -d)"
npm install --prefix "$PASSAGE_PLAYWRIGHT_DIR" --no-audit --no-fund playwright@1.51.1
"$PASSAGE_PLAYWRIGHT_DIR/node_modules/.bin/playwright" install chromium
node scripts/recette-frontend.mjs
```

Le script teste les routes, les comptes fictifs, les listes parent, un identifiant inexistant, le débordement horizontal et les bordures fortement chromatiques sur sept tailles/orientations. Il enregistre des captures dans /tmp/passage-recette (modifiable via PASSAGE_SCREENSHOTS). Les captures doivent être relues ; les bordures faiblement teintées, le focus et les états interactifs demandent encore une vérification manuelle. Ne pas confondre ce test de navigation avec la recette caméra, le test IDOR d'un vrai enfant étranger, la vérification des API directes ou la preuve S1–S7. Ne pas versionner les captures. Les résultats automatisés du script sont consignés ci-dessous ; aucune exécution sur le poste du candidat n'est déduite de la CI.


## Correctif d’intégration locale

Plusieurs projets Supabase peuvent cohabiter. Vérifier `docker ps` et les ports réellement publiés ; adapter `supabase/config.jsonc` localement et `VITE_SUPABASE_URL` dans `apps/web/.env.local`. Le proxy Vite lit désormais cette URL ; il ne faut jamais pointer vers le projet voisin. Utiliser le port frontend 3000, autorisé par Auth, et l’URL Mailpit du projet Passage. Après une modification de la configuration Auth, redémarrer Passage (sans `db reset`) pour appliquer la confirmation e-mail. Ne jamais publier les clés secrètes.

Diagnostic local, sans modification des données métier (création/fermeture de sessions de test), après démarrage des Edge Functions :

```bash
node --env-file=apps/web/.env.local scripts/diagnostic-backend.mjs
```

Recettes d’écriture uniquement sur base fictive jetable : `PASSAGE_TEST_WRITE=1 PASSAGE_TEST_NO_API_KEY=1 node --env-file=apps/web/.env.local scripts/diagnostic-backend.mjs --write`, puis `PASSAGE_TEST_WRITE=1 PASSAGE_TEST_NO_API_KEY=1 node --env-file=apps/web/.env.local scripts/smoke-backend.mjs --template`. La recette HTTP utilise GoTrue, Mailpit et les fonctions réelles ; les JPEG artificiels testent uniquement transport/stockage et attestations simulées, jamais la comparaison humaine. Ces contrôles sont passés en CI PR 61. Caméra, coupure physique, appel OpenAI réel et revue manuelle des captures restent à éprouver.


## Recette navigateur et planificateur réel

Le job Database inclut désormais la recette HTTP et Chromium sur données fictives (sept tailles/orientations, comptes, isolation parent, inscription via Mailpit après déconnexion, affichage du QR et fermeture). Il archive les captures à relire ; la recette HTTP attend aussi deux cycles réels de pg_cron et vérifie l'anomalie unique et le message simulé, sans RPC de déclenchement. `--write` modifie une base fictive et peut durer plusieurs minutes. `--auth` du script navigateur requiert `PASSAGE_TEST_WRITE=1`, l'URL API et la clé publique locales. Ne jamais exécuter sur une base réelle. Caméra physique, comparaison du visage, coupure réseau physique, tests sur téléphone et appel IA réel restent distincts. Consulter les résultats du commit livré.

## Preuves finales automatisées — PR 61

[CI PR 61](https://github.com/tedyclivel/badgeControle/actions/runs/46262513701) et [CI de main](https://github.com/tedyclivel/badgeControle/actions/runs/46262935501), commit de référence `33a3e10579285d70280b8af93eacac3369bab540` : trois jobs verts. 245 assertions pgTAP (26 fichiers), 42 configurations Chromium, dont les trois résolutions Responsable initialement en échec après correction du menu. L'intégration Auth et Mailpit, la création d'école, l'accès QR et sa fermeture, l'isolation parent et le logout HTTP ont réussi. S1/S2/S5 : vingt événements HTTP simulés, reprise et décalage +2 h ; S4 : deux cycles autonomes de pg_cron, une anomalie et notification simulée ; S6 : accès HTTP à un enfant étranger refusé ; S7 : gabarit sans clé. Contrôle manuel en ligne avec rejeu idempotent également réussi. S3 : refus attesté simulé et rejeu testés, mais pas de photo réelle ni comparaison humaine. Les captures sont des données fictives et restent à relire. Ces résultats ne remplacent pas la démonstration sur les appareils du candidat.

## Correctifs de conformité en cours de validation

Tests ajoutés : file persistante de rejeux distincts sans confirmation visuelle fictive, filtre de présentation caméra continue, refus serveur idempotent avec anomalie de double scan, impossibilité d'accepter un QR inutilisé par la route de rejeu, contrôle visuel obligatoire, message parental explicite, motif de plafond IA. Consulter la CI du lot avant de revendiquer les résultats. Les tests physiques restent distincts.


## Recette de durcissement — PR 66

Sur une pile fictive locale uniquement : après démarrage de Supabase, lancer node scripts/securiser-passerelle-locale.mjs. La CI vérifie le démarrage de Kong, les migrations, pgTAP et la recette HTTP/Chromium. Le test final redémarre Kong pour isoler son quota, réapplique la règle et vérifie les erreurs d'authentification identiques, deux sessions concurrentes avec déconnexion isolée, le rejet 429 des tentatives répétées et la résistance aux en-têtes IP falsifiés. Ne pas épuiser volontairement un quota sur une instance partagée. Le test navigateur simule uniquement une réponse 202 pour vérifier l'état « synthèse en cours » et l'absence de double soumission ; le test HTTP distinct appelle réellement la fonction sans clé. Le test de décodage logiciel emploie une matrice QR fictive convertie en pixels RGBA, pas une caméra physique. Le verdict de la révision finale est celui des trois jobs de sa CI.


## Recentrage sur la recette officielle — 2 décembre 2026

Source de référence : Afric'Éduc, sujet B Passage, §§2.2–2.4 et 3.1–3.6.
Les huit rubriques principales suivent la préparation et le suivi des
contrôles. Les fonctions de gestion annexes sont accessibles en contexte.
Les données et les contrôles serveur sont conservés ; les écrans de
diagnostic manuel de chronologie et d'historique d'affectation indépendant
sont retirés du parcours. Le contrôle visuel obligatoire n'est plus présenté
comme une option.

Dernière exécution terminée avant cette refonte : [46953290702](https://github.com/tedyclivel/badgeControle/actions/runs/46953290702).
Frontend et Deno verts ; 384 assertions pgTAP sur 33 fichiers réussies.
Le job d'intégration a cependant échoué dans Chromium sur la sous-navigation.
Ce résultat ne constitue pas une validation globale de la nouvelle révision.

| §3.4 | Preuve à obtenir avant livraison |
|---|---|
| S01 | 20 badges scannés hors réseau, 20 événements locaux puis 20 passages uniques en base. |
| S02 | Interruption de la réponse pendant la synchronisation, reprise du même lot, mêmes identifiants. |
| S03 | Présentation d'une photo depuis un autre appareil ; refus par contrôle visuel, puis test de rejeu et invalidation serveur. |
| S04 | Fenêtre fermée sans application ouverte ; une anomalie manquante et son message enregistré automatiquement. |
| S05 | Décalage réel de +2 h, heure brute conservée, correction fiable ou mise en revue. |
| S06 | Parent A tente de lire un élève de B par URL/API ; aucune donnée d'autrui retournée. |
| S07 | Clé IA absente, synthèse exacte issue des données calculées et origine TEMPLATE enregistrée. |

La recette HTTP, les tests SQL et Chromium fournissent des preuves partielles.
Une capture vidéo d'un vrai appareil et les essais physiques de caméra,
photo, réseau et horloge restent à produire. Aucun scénario n'est déclaré
validé sur la seule base de la présence d'un écran ou d'un script.
La réémission depuis la fiche d'un badge et le renouvellement de son PIN
sont deux actions distinctes, testées séparément. Les secrets d'activation
restent temporaires et ne sont pas stockés dans le navigateur.


## Scénarios ajoutés au chantier itinéraires — 4 décembre 2026

| ID | Scénario | Résultat attendu | Test |
|---|---|---|---|
| T23 | Ancien badge révoqué puis nouveau badge du même élève à moins de 60 s ; même nouveau badge présenté de nouveau à moins de 60 s | Pas de faux doublon entre badges différents ; vrai doublon pour le même badge. | supabase/tests/doubles_scans_reemission_badge.test.sql |
| T24 | Jour férié ajouté après détection, puis déclaration idempotente après une anomalie de planning tardive | Les anomalies de planning sont résolues ; les incidents de sécurité restent ouverts ; la répétition réconcilie les anomalies tardives sans reprendre un verrou de planning après le verrou journalier. | supabase/tests/exceptions_verrouillage_journalier.test.sql |
| T25 | Remplacement d'une période au milieu d'un itinéraire actif | Les segments antérieur et postérieur, leurs fenêtres et l'historique sont conservés ; les frontières d'enregistrement sont identiques ; toute erreur annule le lot. | supabase/tests/remplacement_itineraires_atomique.test.sql |

Le remplacement est exposé au Responsable par remplacer_itineraires_lot. La validation du lot reste entièrement transactionnelle. Les tests ci-dessus sont ajoutés à la suite pgTAP et doivent être confirmés par la CI distante de la PR #83 avant toute fusion.

## Concurrence des versions d'itinéraires — 4 décembre 2026

Le verrou de planning est désormais distinct du verrou journalier :

- Lecteurs : verrou partagé par établissement/élève avant la lecture des versions d'itinéraire, puis verrous journaliers.
- Écritures : lignes d'élèves verrouillées d'abord dans l'ordre UUID, puis verrou exclusif du planning et enfin verrous journaliers.
- L'application des horaires de classe verrouille ses élèves avant la ligne du modèle de classe, pour conserver le même ordre et éviter les interblocages.
- La détection des passages manquants énumère d'abord les élèves concernés, prend le verrou partagé, puis relit leurs fenêtres dans une requête distincte. Elle ne traite donc pas une liste de fenêtres lue avant une modification concurrente.
- La création, la désactivation, la création par lot et le remplacement atomique suivent le même ordre de verrouillage.
- Un trigger de table protège également les écritures sur la table des itinéraires. Les verrous sont pris dans l'ordre UUID pour les lots.

| ID | Scénario | Résultat attendu | Test |
|---|---|---|---|
| T26 | Ordre des verrous entre détection, création, désactivation, remplacement et héritage d'un itinéraire de classe ; course jour férié/remplacement | Les lecteurs prennent un verrou partagé de planning ; les écritures prennent les lignes d'élèves triées puis le verrou exclusif. Deux sessions PostgreSQL doivent pouvoir exécuter simultanément le jour férié et le remplacement sans interblocage. | supabase/tests/verrouillage_itineraires_concurrence.test.sql, supabase/tests/remplacement_itineraires_verrou.test.sql, supabase/tests/desactivation_itineraires_verrou.test.sql, supabase/tests/horaires_classes.test.sql et scripts/recette-concurrence-itineraires.mjs |

| T27 | Formulaire d'exception : jour férié, absence justifiée ou sortie anticipée | Un jour férié ne demande aucun élève ; une absence ou une sortie anticipée affiche un élève obligatoire. | `scripts/recette-frontend.mjs` |

Portée des preuves : les tests pgTAP T26 contrôlent les modes de verrous ; la recette dédiée orchestre réellement deux sessions PostgreSQL pour la course jour férié/remplacement et vérifie l'absence d'interblocage. Les autres interleavings d'écriture/détection ne sont pas tous simulés. Le test de charge de 200 lectures reste en lecture seule et ne prouve pas à lui seul l'absence de toutes les courses. T27 vérifie la présence et l'obligation du champ dans le navigateur ; les contraintes de création sont couvertes séparément par pgTAP.


## Intégration finale — régression supplémentaire

T28 : un lecteur conserve le verrou partagé du planning pendant qu'un RPC de remplacement prend le verrou de ligne élève et attend le planning exclusif. L'insertion d'une anomalie avec FK vers cet élève doit terminer, puis le remplacement doit terminer. `scripts/recette-concurrence-itineraires.mjs` orchestre les deux connexions. Les verrous explicites sur élèves passent à `FOR NO KEY UPDATE`, compatibles avec `KEY SHARE` des clés étrangères ; aucune modification des verrous des itinéraires.

T29 : l'écran Élève n'affiche que des fenêtres cohérentes de dix secondes et écarte les anciens codes du cache. Les tests unitaires couvrent limites de lot, signature mal formée, séquence et fenêtre. Le protocole QR et le PIN restent inchangés.

## Recette hors ligne des trois rôles — 5 décembre 2026

La recette `scripts/recette-pwa-build.mjs` utilise désormais l'artefact de production et les API réelles de la pile fictive. Elle vérifie le tableau de bord et l'historique Responsable après rechargement sans réseau, le blocage des écritures, la préparation réelle du terminal Agent, un QR signé obtenu par activation PIN de l'Élève, le rechargement hors ligne des deux interfaces, le contrôle via lecteur externe et la transmission unique au retour du réseau. Elle vérifie également la déconnexion locale. Elle ne remplace ni la caméra physique, ni les vingt scans du scénario S1. Ne lancer qu'avec PASSAGE_TEST_WRITE=1 sur une base fictive jetable. Les sessions restent bornées, les QR ne sont jamais générés localement et le Responsable ne peut ni créer ni modifier des données hors ligne.
