# Journal d’utilisation de l’intelligence artificielle

Ce journal est tenu au fil du travail. Il décrit les usages réels et distingue une proposition de l’IA d’un résultat vérifié. Il ne constitue pas une preuve de réalisation des fonctionnalités envisagées.

## Répartition des responsabilités et contributions constatées

Ce projet est développé avec une assistance IA explicite, obligatoire dans le sujet. La contribution ne se réduit pas aux lignes de code : distinguer arbitrage, écriture, diagnostic, exécution des tests et validation. Aucun pourcentage de travail n'a été mesuré.

| Domaine | Contribution du candidat | Assistance de ChatGPT |
|---|---|---|
| Architecture | Exigence Clean Architecture/SOLID ; proposition de Supabase comme alternative au backend initial ; validation de la stack | Comparaison des solutions, propositions de structure et de contrats |
| Organisation | Création et préparation du dépôt, démarches Git/SSH, priorisation du backend avant le frontend, validation des lots et des fusions sous condition de CI verte | Commandes, configuration CI, rédaction des modifications, branches et PR selon les lots |
| Autonomie des écoles | Refus de l'administrateur central obligatoire ; accès autonome et exigences de cloisonnement | Conception détaillée, écriture des RPC et tests RLS |
| Badge et contrôle | Proposition du QR dynamique à usage unique, valable cinq minutes et renouvelé automatiquement ; refus de la distribution obligatoire par le parent et du défi supplémentaire au portail ; accès élève dédié, recherche nominative sans téléphone, validation du contrôle visuel humain à un scan | Conception technique et implémentation de l'activation, de la signature, de la consommation atomique, de la synchronisation et du contrôle |
| Interface | Écriture des premières versions visuelles des interfaces (selon la précision du candidat, périmètre exact des fichiers à confirmer) ; validation des dix décisions frontend, exigences d'ergonomie et de confidentialité | Reprise et approfondissement des interfaces, intégration fonctionnelle, sécurité, tests et ajustements responsive |
| Diagnostic | Signalement de problèmes de connexion/création d'école sur son environnement ; contestation d'une déclaration J2 inexacte | Analyse des journaux et du proxy, corrections Auth et QR, recettes automatisées |
| Validation | Arbitrages et autorisations de fusion ; essais locaux historiques rapportés ci-dessous | Écriture et observation des tests automatisés ; leurs succès ne sont pas des validations humaines sur appareil |

Les sections chronologiques ci-dessous conservent l'attribution de l'implémentation et les limites de chaque étape. La relecture personnelle du code, les modifications individuelles non documentées et les essais sur appareil ne sont pas présumés.

## Outils utilisés à ce stade

| Outil | Usage réel à J2 |
|---|---|
| ChatGPT | Analyse du sujet, comparaison des technologies, conception fonctionnelle et architecturale, proposition de modèle de données, stratégie Git, préparation de configurations CI et de tests initiaux, assistance au diagnostic d’erreurs, rédaction de la documentation. |

À J2, l’API OpenAI était retenue pour les synthèses sans intégration attestée. Le code fournisseur et le repli déterministe ont depuis été intégrés ; aucun appel réel au fournisseur n’est attesté. Les outils IA de production vidéo ne sont pas encore utilisés ; ils seront renseignés avec leur usage réel après la réalisation de la capsule.

## Entrées de journal — 25 novembre 2026 (J2)

| Sujet | Contribution de ChatGPT | Décision et contrôle |
|---|---|---|
| Analyse du cahier des charges | Identification des rôles, critères de notation et contraintes | Priorité accordée à la sécurité, au hors ligne, à l’IA robuste et aux scénarios imposés. |
| Architecture | Proposition d’une PWA et d’un monolithe modulaire | PWA validée ; exigence de Clean Architecture et de respect rigoureux de SOLID exprimée par le candidat. |
| Stack | Première proposition Express, Prisma et PostgreSQL ; comparaison avec Supabase | Supabase + Edge Functions retenus après discussion ; validation explicite de la stack. |
| Conception | Modules, règles métier, MVP et proposition de schéma relationnel | Proposition à examiner avant les migrations ; aucune exécution de base métier attestée. |
| Git | Commandes d’initialisation, branches et messages de commit | Dépôt créé et environnement préparé ; correction proposée pour le push volumineux et l’authentification SSH. |
| CI/tests | Workflow GitHub Actions, tests Vitest, Deno et pgTAP initiaux | Une exécution Deno échoue sur `@types/node` ; diagnostic et modification proposés. |
| Documentation | Rédaction des 13 fichiers Markdown | Relecture et comparaison avec les fichiers réellement présents dans le dépôt nécessaires avant publication. |

## Corrections ou propositions écartées — cas réels

### Cas 1 — Révision du choix backend

- **Proposition initiale :** développer un backend Node.js/Express avec Prisma et PostgreSQL.
- **Intervention du candidat :** envisager Supabase plutôt que monter manuellement un backend Node, Django ou Laravel.
- **Décision :** stack Supabase local + Edge Functions/Deno validée ; Express et Prisma ne sont plus retenus.
- **Motif :** mutualiser authentification et infrastructure de données, tout en gardant les règles métier côté serveur et indépendantes du fournisseur. Le délai rend ce compromis pertinent.
- **Vérification :** décision de conception validée dans l’échange ; démarrage complet hors Internet et politiques RLS encore à tester.

### Cas 2 — Correction d’une déclaration d’avancement inexacte

- **Proposition initiale :** un mail J2 présentant la modélisation de la base de données comme réalisée.
- **Intervention du candidat :** contestation de cette affirmation, car le modèle n’était qu’une proposition.
- **Correction :** le point d’avancement distingue conception, préparation et implémentation. Les migrations et la validation du modèle ne sont pas annoncées comme terminées.
- **Motif :** traçabilité honnête de l’état réel du projet ; ne pas attribuer à une proposition d’IA le statut de résultat livré.

### Cas 3 — Correction du test backend après échec de la CI

- **Proposition initiale :** importer `equal` depuis `node:assert/strict` dans `duplicate-scan.rule.test.ts`.
- **Constat réel :** GitHub Actions échoue lors de `deno test supabase/functions/_shared` avec une erreur de résolution de `npm:@types/node`.
- **Correction proposée :** remplacer cet import par `assertEquals` de `jsr:@std/assert@1` et adapter les assertions, plutôt que désactiver le contrôle de types.
- **Motif :** utiliser un outil d’assertion cohérent avec Deno et éviter cette dépendance Node dans le test.
- **Vérification restante :** vérifier le diff effectivement appliqué et le résultat de la prochaine CI ; ne pas annoncer la réussite avant observation.

## Règles d’usage pour la suite

1. Relire le code proposé, comprendre les invariants, exécuter les tests et noter les erreurs observées.
2. Ne pas copier de secrets, de données nominatives d’élèves ou de journaux contenant des informations sensibles dans les outils IA.
3. Consigner les corrections avec leur raison et, si disponible, un commit ou un résultat de test réellement observé.
4. Pouvoir expliquer et modifier chaque partie livrée lors de la restitution, y compris le code proposé par un assistant.

## Production vidéo — à compléter après réalisation

Renseigner l’outil réellement utilisé, les étapes assistées (script, voix off, sous-titres, montage), les corrections humaines et les liens des deux vidéos. Ne pas inscrire d’usage fictif de CapCut, Descript ou d’un autre service.

## Entrée de livraison — 28 novembre 2026 (historique)

| Sujet | Contribution de l’assistant | Vérification rapportée (locale ou automatisée selon le cas) |
|---|---|---|
| Frontend | Structuration des espaces Responsable, Agent et Parent, puis correction des résidus de fusion du routeur | Lint, Vitest et build Vite/PWA exécutés avec succès. |
| Hors ligne | Proposition de la file Dexie, de l’acquittement sélectif et de l’adaptateur Edge Function | Tests Vitest de synchronisation exécutés ; pgTAP d’idempotence validé. |
| RLS | Ajout du scénario Parent B aux assertions SQL | 41 assertions pgTAP réussies localement. |
| CI | Diagnostic des erreurs de parse et des téléchargements Supabase, puis corrections ciblées | Les trois jobs GitHub Actions ont été observés au vert sur le correctif final. |
| Documentation | Mise à jour du README et rédaction du scénario de démonstration | À relire avant transmission ; aucune vidéo n’est déclarée produite sans lien réel. |

## Évolution backend — 28 novembre 2026

- ChatGPT a proposé et écrit les migrations/tests de durcissement RPC et validation des lots (PR 34), puis les RPC d'inscription autonome et référentiel (PR 36). Les CI de ces deux PR ont été observées au vert sur leurs derniers commits ; PR 34 déjà fusionnée et PR 36 fusionnée après autorisation du candidat.
- Correction réelle de l'assistant : un délimiteur SQL mal produit dans un test a fait échouer pgTAP ; correction dans dff2a28, CI finale verte. Ne pas confondre réussite CI et recette sur appareil.
- Le candidat a refusé l'inscription dépendante d'un administrateur Afric’Éduc ; le choix retenu est l'autonomie avec isolation et preuve institutionnelle restant à définir. Il a demandé que le parent ne distribue pas le badge élève. Ces choix guident les travaux suivants.
- Les invitations de ce lot sont proposées et codées par ChatGPT ; leurs tests et la revue humaine sont à vérifier avant déclaration de réussite. Le candidat doit relire et pouvoir expliquer les changements.

## Session de réalisation backend — 28 novembre 2026, suite

ChatGPT a rédigé les modifications, les tests et les Pull Requests 37 à 47 : invitations, cycle des badges, anomalies/cron, synchronisation, notifications, IA, accès élève, contrôle manuel, gestion scolaire, parents multi-écoles et sessions. Les trois jobs des derniers commits de ces PR ont été observés au vert avant fusion. Le candidat a autorisé les fusions après CI verte ; la revue humaine du code et les scénarios sur sa machine restent à faire.

Corrections réelles supplémentaires : la génération QR extraite avait perdu l'import createClient ; l'assistant l'a détecté en relecture et corrigé. Le contrôle Deno initial a échoué sur la résolution npm, puis sur une dépendance du workspace React. Le contrôle des entrées Edge a été isolé dans RUNNER_TEMP, sans désactiver les tests ; CI observée verte sur PR 43. Le modèle de parent mono-école a été corrigé par des appartenances contrôlées et des tests d'isolation. La décision du candidat de ne pas faire dépendre les établissements d'Afric’Éduc et de ne pas imposer le parent pour la distribution des badges a été intégrée.

L'assistant ne revendique ni appel OpenAI réel, ni lecture caméra, ni coupure réelle, ni vidéo, ni protection anti-photographie avant premier usage. La recette HTTP locale et l'audit heuristique Git sont ajoutés dans le lot final et doivent être exécutés/observés. Ne pas présenter un test SQL comme une démonstration caméra.

- Le candidat a rejeté la saisie d'un défi au portail en raison du débit nécessaire, puis validé la comparaison humaine avec un portrait (un scan et une confirmation). ChatGPT a proposé et codé le backend PR 49 ; les essais sur appareil restent à réaliser. Aucune photo réelle ni reconnaissance faciale automatisée.

## Réalisation frontend — 28–29 novembre 2026

Précision rétrospective du candidat : il indique avoir personnellement écrit les premières versions visuelles des interfaces, avant les travaux d'intégration et de complexification assistés par ChatGPT. Cette contribution concerne les premières versions, non l'intégralité des écrans actuels. Les fichiers ou commits correspondants n'ont pas encore été identifiés pour confirmer indépendamment ce périmètre ; les attributions des modifications et tests des PR ci-dessous sont conservées.

Outil utilisé : ChatGPT, avec accès aux fichiers de référence et au dépôt GitHub. Le candidat a demandé le développement du frontend sur la base du plan Word/Markdown v1.1, puis la mise à jour de tous les Markdown. L'assistant a écrit les modifications et tests, créé les branches et PR et consulté les résultats CI. Le candidat a précédemment autorisé les fusions après CI verte. La revue et l'explication du code par le candidat restent nécessaires.

| Lot | Contribution de l'IA | Contrôle réel |
|---|---|---|
| F0 — PR 50 | Routes publiques, Auth, inscription et invitation | Run 46202981725 : trois jobs verts, fusion effectuée |
| F1 — PR 51 | Gestion scolaire, CSV, activation, portraits et synthèses | Run 46203162246 : trois jobs verts, fusion effectuée |
| F2 — PR 52 | Badge élève, cache de fenêtres signées, expiration | Run 46203298046 : trois jobs verts, fusion effectuée |
| F3 — PR 53 | Scanner, file isolée, portrait chiffré, contrôle manuel, lots de 100 | Run 46203612202 : trois jobs verts, fusion effectuée |
| F4 — PR 54 et 55 | Vues minimales parent et historique responsive | Runs 46203695045 et 46203790104 : trois jobs verts chacun, fusions effectuées |
| F6 — PR 56 | Limite de session dans la préparation serveur | Run 46204031065 : trois jobs verts, fusion effectuée |
| F6 — PR 57 | Session locale, reprise, chargement du portrait, historique sélectionné et indicateurs | Run 46204623304 : trois jobs verts, fusion effectuée ; aucune validation sur appareil revendiquée |

Corrections et refus réellement exprimés : le candidat a validé les dix décisions frontend puis a demandé explicitement que les écrans ne montrent que des informations utiles au rôle, qu'Agent et Parent soient réellement améliorés et qu'aucune bordure colorée ne soit utilisée. Cette exigence a conduit à réécrire les interfaces plutôt qu'à conserver les écrans de démonstration. Le choix antérieur de saisie d'un défi au portail a été écarté pour préserver la fluidité ; la distribution du badge par le parent a aussi été rejetée en faveur de l'école. En relecture, l'assistant a séparé la vérification du QR de sa consommation avant confirmation visuelle, ajouté la borne d'expiration Auth et protégé l'historique parent contre un résultat correspondant à une sélection antérieure. Ces corrections ne constituent pas une observation de tests physiques.

Le clonage depuis l'environnement de l'assistant n'a pas été possible (résolution DNS GitHub) ; les résultats observés proviennent de GitHub Actions et de la lecture du code. Aucun test caméra réel, coupure réseau physique, exécution complète de la recette navigateur, appel OpenAI payant ou vidéo produite n'est revendiqué. Les scripts de recette ajoutés sont à exécuter. Renseigner dans ce journal les outils réellement employés pour la capsule, les liens et les corrections humaines après réalisation.


## Incident d’intégration locale — 29 novembre

Le candidat a constaté l’impossibilité de se connecter et de créer une école. Les sorties Docker, les versions GoTrue et les journaux ont établi que le proxy codé en dur envoyait les requêtes vers un autre projet Supabase. Les comptes Passage existaient et les mots de passe étaient corrects. Une inscription a ensuite atteint GoTrue, mais un nouvel essai a échoué car le compte existait déjà. La confirmation était désactivée dans l’instance active alors que la configuration versionnée l’exige. ChatGPT a corrigé le proxy, les messages et la reprise Auth, la comparaison des dates QR, et ajouté des recettes HTTP dans la CI. Les tests SQL synthétiques ne suffisaient pas à détecter ces problèmes. Les résultats du nouveau workflow doivent être vérifiés ; aucune validation caméra ni base locale du candidat n’est revendiquée. Aucune donnée locale supprimée par l’assistant.

Une seconde relecture du cycle de badge a relevé que fermer la session élève ne révoquait pas les QR préchargés et qu'une nouvelle activation pouvait rester bloquée par l'unicité d'un créneau annulé. L'assistant a proposé et codé la transaction de génération sous verrou et une unicité partielle préservant les codes consommés, avec tests SQL et HTTP. La revue et les tests physiques restent nécessaires.

Le candidat a demandé de diagnostiquer puis corriger l'ensemble. L'assistant a ajouté la recette Chromium automatisée (dont inscription après déconnexion et QR réellement affiché), et une attente des cycles réels du cron sans appel direct de la fonction de détection. Les captures sont des données fictives. Les preuves physiques restent à produire ; les résultats des nouveaux jobs doivent être consultés.

## Validation d'intégration — 29 novembre, PR 61

Le candidat a demandé la poursuite du diagnostic et des corrections. La recette Chromium a détecté un débordement de la navigation Responsable à 768, 812 et 1024 px. ChatGPT a corrigé le breakpoint et les contraintes de largeur, puis ajouté la vérification de l'ouverture/fermeture du menu (commit `a336ce9`). Les deux CI de branche ont réussi ; la PR a été fusionnée à la demande du candidat après validation. [CI PR 61](https://github.com/tedyclivel/badgeControle/actions/runs/46262513701) et [CI de main](https://github.com/tedyclivel/badgeControle/actions/runs/46262935501) : trois jobs verts ; révision de référence `33a3e10579285d70280b8af93eacac3369bab540`.

Preuves automatisées observées : 245 assertions SQL, 42 configurations navigateur, Auth/Mailpit, activation et fermeture QR, isolation parent, cron autonome sur deux cycles sans doublon, vingt événements HTTP simulés avec reprise et +2 h, contrôle manuel idempotent, repli sans clé, ancien jeton sans accès après logout. Les captures restent à relire. Aucun test caméra, comparaison humaine réelle, coupure physique, appel OpenAI réel ou vidéo n'est attesté. La présente harmonisation documentaire a été rédigée avec ChatGPT à la demande du candidat ; elle ne change pas l'attribution du code.

## Précision d'attribution — conception du badge

Le candidat précise être à l'origine de la proposition d'un QR code dynamique, utilisable une seule fois, valable cinq minutes et renouvelé automatiquement. ChatGPT a contribué à sa conception technique et à son implémentation. La rotation et l'usage unique limitent le rejeu, mais ne suffisent pas à empêcher la présentation d'une photographie avant le premier contrôle ; la comparaison visuelle humaine complète le dispositif et reste à éprouver sur appareil.

## Correctifs de conformité — 29 novembre, lot de finalisation

À la demande du candidat, ChatGPT a rédigé les correctifs de remontée des rejeux locaux, de contrôle visuel obligatoire, de messages parentaux et de motifs du mode dégradé IA, ainsi que leurs tests. Le filtre de présentation caméra distingue une présentation continue d'un nouveau scan. La validation CI et les essais physiques ne doivent pas être déclarés réussis avant observation.


## Durcissement PR 66 — 29 novembre 2026

Le candidat a demandé cinq chantiers (XSS, Auth, réseau, itinéraires, QR). ChatGPT a écrit les 14 commits du lot, les tests et les corrections. La CI 46272740216 a échoué sur deux assertions SQL : le test d'ordre rencontrait d'abord une exclusion de dates et le nouveau trigger masquait la contrainte de jours uniques. ChatGPT a corrigé le scénario et déplacé le trigger après les contraintes. La CI [46272941572](https://github.com/tedyclivel/badgeControle/actions/runs/46272941572) du commit d6edb5c a réussi. La fusion n'est pas attestée ; la journalisation Auth serveur, le décodeur de secours et la recette XSS complète restent ouverts. Aucun essai physique ni vidéo n'est revendiqué. La présente actualisation documentaire est rédigée par ChatGPT à la demande du candidat.


## Durcissement des dix chantiers — 29–30 novembre 2026

À la demande du candidat, ChatGPT a poursuivi les correctifs de sessions, autorisations, contrôle QR, file de synchronisation, administration scolaire, itinéraires/anomalies, notifications, budget et cache IA, recette et frontend sur la PR 66. Le run 46307936084 a réussi les tests frontend, Deno, pgTAP et l'intégration HTTP/Chromium, mais a échoué sur l'absence de 429 à l'authentification. Une modification suivante a aussi corrompu le YAML de CI ; le commit 2d3952a8 a restauré le workflow valide. L'inspection de GoTrue v2.198.0 a établi que le quota de renouvellement est partagé avec les connexions et que la limitation dépend d'une IP exploitable. ChatGPT a écrit une configuration locale Kong explicite et une recette HTTP vérifiant aussi les faux en-têtes IP, sans supprimer le test 429. Le commit f320c38 corrige les réponses concurrentes de profil, les doubles soumissions, le statut 202 des synthèses et le routage PWA ; la recette Chromium couvre désormais le comportement UI 202 simulé. Le test QR logiciel est distinct d'un scan physique. Les résultats de la révision finale, la revue humaine et les preuves vidéo restent à vérifier. Aucun appel IA payant ni essai physique ni livraison au recruteur n'est revendiqué.


## Audit fonctionnel Responsable — version de référence du candidat

Le candidat a refusé la modification de la composition de l'accueil introduite par la PR 77, fondée sur une autre branche. ChatGPT a repris le travail sur une branche issue de `feat/responsable-management` (6ff13fb), sans changer la grille, les cartes, la navigation ou la palette. Le candidat a demandé une animation de changement de données ; les valeurs finales exactes sont affichées immédiatement, avec une transition de 200 ms uniquement lorsqu'elles changent, sans animation en cas de préférence de mouvement réduit. Les corrections ciblent la récupération des événements reçus, la fiabilité des heures, l'identité des synthèses enregistrées, et la cohérence des bornes historiques. Le filtre des événements propose aujourd'hui ; la période initiale de 7 jours et les compteurs du jour restent explicitement distincts. La synthèse reste dans le module existant, qui permet la génération par classe/journée. L'historique reste limité aux données chargées des 32 jours ; aucune règle métier serveur ni dépendance nouvelle. Les tests ajoutés ne sont pas déclarés réussis avant observation de la CI ; l'exécution locale et les scénarios physiques restent à vérifier.


## Intégration commune — 5 décembre 2026

À la demande du candidat, regroupement des corrections sur `integration/finalisation-passage`, à partir du chantier itinéraires #83 et de la stabilisation Responsable #78, avec conservation des changements de planning et des recettes des deux branches. La variante #77 ne remplace pas l'interface choisie ; #81 n'est pas fusionnée car elle concurrence le QR #82 déjà intégré. Le candidat a explicitement écarté la double séquence et accepté le risque résiduel de photographie avant expiration/consommation. ChatGPT a renforcé le filtrage du cache élève (fenêtre exacte, cohérence), distingué une panne serveur de la révocation, découplé la transmission de la validité du service de scan, et corrigé le verrouillage des lignes élèves pour éviter une inversion avec les FK de la détection. Ajout de tests et mise à jour du protocole de démonstration à vingt PIN. La CI de cette nouvelle révision doit être observée ; aucune recette physique ni vidéo n'est revendiquée.

Le run 47461861991 a échoué au contrôle npm audit : minimatch 11.0.8 est touché par GHSA-3924-r96c-gp9w. Mise à jour ciblée vers 11.0.10 dans le manifeste et le verrou, avec empreinte concordante dans deux fichiers de verrouillage publics. Aucun assouplissement du contrôle npm audit. Le registre npm n'était pas joignable depuis l'environnement de l'assistant ; npm ci et les tests doivent confirmer le correctif en CI.

Le même run a échoué dans Chromium sur le filtre de classe du tableau de bord (sélecteur par nom accessible exact). Les deux sélecteurs du panneau de filtres reçoivent un nom accessible explicite, identique à leur libellé visible. La recette conserve ses assertions sur la classe, la période et le mouvement réduit ; la réussite doit être confirmée par la CI.

Le run 47462457025 a validé quatre jobs sur cinq, dont 453 assertions pgTAP et la recette navigateur des filtres. Le diagnostic HTTP a toutefois reçu 503 pour un jeton élève inconnu (403 attendu). La RPC lire_badge_eleve_session signale explicitement l'accès refusé par SQLSTATE 42501 ; le traitement Edge distingue désormais ce refus (403) des erreurs techniques (503), sans modifier le test ni les permissions. La CI de ce correctif reste à confirmer.

## Correction des interfaces hors ligne — 5 décembre 2026

À la demande du candidat, clôture des PR #76, #77, #78, #79, #80, #81 et #83 sans fusion ; #84 conservée. L'application compilée précache les ressources statiques, y compris les images locales ; la commande de démonstration utilise la même origine que l'API via le proxy local, sans mise en cache HTTP des données privées. La route badge ne dépend plus du chargement de la session Auth. L'Agent conserve son service local déjà autorisé en cas de perte réseau, mais ne contourne pas un refus serveur. Le Responsable accède en lecture seule au tableau de bord et aux passages/anomalies déjà chargés, avec cache AES-GCM limité à la session, à l'établissement et au JWT (au plus 15 minutes) ; aucun PIN ni portrait stocké dans ce cache. Les autres opérations restent en ligne. Première CI : build Workbox bloqué par une image locale de 2,22 MB ; plafond de précache porté à 3 MiB, sans désactiver le contrôle. Une recette PWA sur données fictives étend la preuve de rechargement hors ligne aux trois rôles et à la reprise du passage. Les résultats doivent être observés en CI ; aucun essai physique du téléphone n'est revendiqué.
