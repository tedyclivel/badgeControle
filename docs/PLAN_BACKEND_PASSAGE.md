# Passage — Plan directeur de réalisation du backend

**Version 1.0 · 28 novembre 2026 · Référentiel de travail à valider**  
Dépôt : `tedyclivel/badgeControle` · Sujet B Afric’Éduc / SchoolLogs

## 1. Mission, périmètre et ordre de priorité

Ce document fixe les règles que le développement assisté devra respecter jusqu’à la clôture du backend. Il constitue un plan et non une attestation de réalisation. Le code existant doit être audité avant modification ; aucune fonctionnalité n’est déclarée terminée sans preuve.

**Sources et statut des exigences.** [T] = obligation du Test Technique.pdf (sections et pages indiquées). [C] = choix de conception discuté avec le porteur du projet. [P] = proposition technique à valider, modifiable si une meilleure solution est justifiée. En cas de conflit, l’énoncé officiel prime ; un écart doit être signalé avant réalisation. Les précisions complémentaires du recruteur évoquées en conversation ne sont pas reproduites ici comme citations vérifiées.

- [T] Priorité absolue : sécurité, intégrité des données, fonctionnement hors ligne, non-réutilisation d’un badge photographié, anomalies automatiques, isolation parentale et synthèse exacte. Le recruteur préfère une réalisation partielle robuste à une réalisation complète fragile (§1, p. 2).
- [C] Backend d’abord : schéma, migrations, Auth, RLS, services métier, API, tâches planifiées, tests et contrats pour le futur frontend. Pas de refonte graphique pendant cette phase.
- [C] Établissements autonomes ; distribution du badge dans Passage directement à l’élève, sans intervention du parent ; possibilité de contrôle manuel pour un élève sans téléphone.
- [P] Une priorité P0 désigne une obligation critique ou sa dépendance indispensable ; P1 une extension convenue à réaliser si elle ne fragilise pas P0. Les éléments P1 non terminés sont documentés, pas simulés comme acquis.

**Architecture retenue.** Conserver Supabase Auth, PostgreSQL/RLS, Edge Functions Deno/TypeScript, migrations SQL, GitHub Actions, tests Deno/pgTAP/Vitest existants ; React et Dexie/IndexedDB restent les consommateurs du backend. Séparer domaine (règles métier), application (cas d’usage), infrastructure (SQL, fournisseurs), exposition (API). Pas de migration Flutter ni de réécriture totale. Respecter les conventions du dépôt, SOLID sans surarchitecture.

**Limites du mandat.** Pas de données réelles de mineurs dans le dépôt ou les tests ; pas de déploiement en production, domaine, paiement, intégration SchoolLogs non documentée, entraînement IA, SMS réel, biométrie ou refonte UI. Les tests de bout en bout du scanner et la PWA nécessiteront une validation frontend sur appareils réels après le backend. L’exécution locale doit rester possible sans service externe payant.

---

## 2. Acteurs, autonomie et droits

| Acteur | Autorisations backend | Interdictions |
|---|---|---|
| Responsable [T/C] | Administrer son établissement, classes, élèves, parents, agents, badges, points, itinéraires, exceptions ; consulter passages, anomalies et synthèses. | Aucun accès aux autres établissements ; aucun rôle global auto-attribué. |
| Agent [T/C] | Contrôler un passage sur un appareil et un point autorisés ; recherche nominative minimale pour le contrôle manuel convenu. | Pas d’accès aux parents, anomalies, statistiques, dossiers complets ni gestion des badges. |
| Parent [T] | Lire les passages et anomalies de ses propres enfants, et ses notifications associées [C]. | Aucun accès aux autres élèves ; aucune auto-association ni modification de passages. |
| Élève [C] | Activer et consulter uniquement son propre badge dans Passage ; renouvellement autorisé du QR. | Pas de recherche d’élèves, d’accès aux statistiques ni de gestion des droits. |
| Supervision technique [C/P] | Opérations techniques et état de service à privilèges minimaux, si nécessaire. | Pas de dépendance d’inscription envers Afric’Éduc ; pas d’accès nominatif global par défaut. |

Le test officiel définit trois rôles (Responsable, Agent, Parent, §3.2 p. 5). L’accès élève est une extension : rôle ou capacité dédiée, non un quatrième rôle imposé. La supervision technique n’est pas un parcours administratif obligatoire. Toute extension de privilège doit être validée.

### Parcours d’inscription et de gestion

- Le directeur vérifie son identité de connexion et crée son espace établissement ; le serveur attribue un identifiant opaque et le rôle Responsable uniquement dans cet espace. Création transactionnelle ou compensée, idempotente, limitée en fréquence ; aucune prise de contrôle d’un établissement existant. Vérifier la légitimité du représentant avant usage de données réelles : preuve institutionnelle ou procédure interne à définir, sans intervention obligatoire d’Afric’Éduc.
- Le responsable crée les classes puis les élèves manuellement ou par import CSV [C]. Validation serveur, prévisualisation des erreurs, limites de taille, dédoublonnage par référence scolaire dans l’établissement et rapport de traitement. Pas de doublon silencieux ni d’association basée uniquement sur le nom.
- Le responsable invite les agents et responsables légaux. Un parent peut être lié à plusieurs élèves, un élève à plusieurs parents. Les liens sont établis par le responsable après vérification de l’autorité légale ; invitation personnelle, expirante, à usage unique, liée au destinataire vérifié. Révocation effective des droits ; parent multi-établissements limité à ses associations autorisées. Aucun parent ne peut s’attribuer un enfant.
- Le responsable attribue les badges en masse aux élèves actifs. Chaque élève reçoit un moyen d’activation personnel, fourni directement par l’établissement (lien/code remis en classe ou courriel si disponible). Le QR de passage n’est jamais envoyé comme image statique. L’élève ouvre Passage, active son accès, puis obtient son QR dynamique dans « Mon badge ». Suivre activation, expiration et révocation ; aucune intervention des parents.

---

## 3. Fondations de sécurité et base de données (P0)

Références : §2.1–2.2, p. 2–3 ; §3.5, p. 7 ; §4, p. 8–9.

- Auth : Supabase Auth avec hachage adapté, longueur minimale 8 caractères, limitation des essais et erreurs de connexion génériques. Jetons de courte durée, rotation des refresh tokens, expiration et déconnexion effective ; vérifier la révocation serveur et prévoir une politique explicite de validité des accès hors ligne.
- Autorisation : identité authentifiée issue du serveur, rôle et établissement vérifiés à chaque opération ; RLS sur toutes les tables exposées, politiques pour lecture et écriture, contrôles des RPC/Edge Functions et des vues. Ne jamais se fier à un `school_id` fourni par le client. Toute fonction privilégiée doit limiter ses droits et son périmètre ; clé service role uniquement côté serveur.
- Validation : schémas stricts, types, tailles, formats, bornes et listes d’états ; requêtes paramétrées ; erreurs sans données sensibles ; pas de HTML utilisateur non échappé. Tests XSS côté présentation à réaliser lors de la phase frontend.
- Secrets : variables d’environnement, exemple sans valeur réelle, `.gitignore`, audit du dépôt et de l’historique, rotation si fuite. Clés de signature privées jamais exposées au navigateur ou aux journaux. Journaux sans secrets ni PII superflues.
- Intégrité : clés étrangères et contraintes composites empêchant les liens inter-établissements, unicité, transitions d’état, transactions atomiques, UTC pour instants et fuseau IANA propre à chaque école pour journées/fenêtres. Index sur accès fréquents, identifiants opaques, conservation de l’historique et suppression contrôlée.

| Domaine | Entités logiques à couvrir (noms réels à vérifier) |
|---|---|
| Identité | établissements, profils, appartenances/rôles, invitations, classes, élèves, liens parent-élève |
| Badge | badges, codes/challenges, activations, clés publiques, révocations, appareils |
| Contrôle | points, itinéraires, fenêtres, exceptions, passages, tentatives et identifiants locaux |
| Exploitation | anomalies et historique, messages sortants, synthèses, cache et journal IA, audit |

**Règles de migration.** Relire le schéma actuel et réutiliser les tables existantes. Ajouter des migrations versionnées non destructives ; ne pas réécrire les migrations déjà partagées. Toute modification incompatible exige une stratégie de reprise et une validation préalable. Le reset local et la mise à niveau doivent être testés. Le seed ne contient que des données fictives.

**Minimum officiel du seed :** 1 responsable, 1 agent, 2 parents, 5 élèves dont 2 liés au même parent, 2 points de contrôle, itinéraires couvrant la journée, passages produisant 3 types d’anomalies. Ajouter un second établissement et ses comptes pour les tests d’isolation, ainsi qu’un jeu séparé permettant 20 scans valides.

**Validation bloquante :** tester rôles, IDOR, écritures non autorisées, isolation inter-écoles, invitations expirées/rejouées et contraintes relationnelles. Aucune PR ne doit exposer de nouvelle table sans politique d’accès vérifiée.

---

## 4. Badges et contrôle des passages

Référence : §3.3, p. 5–6 ; §3.4, p. 7 ; §3.6, p. 8. Priorité P0 pour le badge ; P1 pour les parcours d’activation en masse et contrôle manuel.

### Badge numérique

- Un badge actif par élève ; états actif, suspendu, perdu, révoqué. Réémission atomique : l’ancien badge est invalidé, jamais réactivé s’il est révoqué. Historique conservé. L’accès élève n’autorise que son propre badge. Aucun nom, classe ni identifiant scolaire directement lisible dans le QR.
- Signature cryptographique vérifiable, identifiant opaque, validité courte, nonce et prévention du rejeu. Vérifier école, appareil, point, période et état du badge ; aucune consommation sans validation et enregistrement atomiques côté serveur.
- **Décision d'implémentation S3 (à démontrer) :** le QR est signé ECDSA côté serveur, tournant toutes les 10 secondes, borné à une heure de fenêtres préchargées hors ligne et consommé une seule fois côté serveur. Le portrait n'est pas obligatoire : l'agent compare le portrait s'il existe, sinon vérifie le nom/la classe ou la carte scolaire ; seul le roster minimal des élèves sans portrait est chiffré en cache. Cette vérification humaine est une décision métier, pas une preuve cryptographique de possession. Une capture prise dans la fenêtre de dix secondes reste techniquement présentable avant première consommation ; la recette S3 doit donc démontrer le refus d'une personne dont l'identité ne correspond pas, avec et sans portrait. Ne pas déclarer S3 réussi sur le seul test de rejeu après consommation.
- Hors ligne, aucun terminal ne peut connaître instantanément une révocation récente ni l’état de consommation des autres terminaux. Les validations sont provisoires, avec politique de fraîcheur des données, puis arbitrage serveur ; conserver la tentative et marquer l’invalidation, sans la compter comme passage accepté. Si une garantie ne peut être apportée, signaler la limite dans README/DECISIONS et lors de la démonstration.

### Contrôle manuel (extension convenue)

L’agent habilité recherche l’élève par nom et classe dans son établissement ; résultats minimaux, sélection non ambiguë, contrôle d’identité par l’agent, confirmation explicite et motif « sans téléphone ». Enregistrer le mode `MANUAL`, l’agent, l’appareil, le point et les horodatages. Pas de création de passage automatique à partir d’un simple nom, ni de possibilité de transformer un QR refusé en succès sans contrôle distinct. Vérifier la compatibilité du contrat de données existant (badge obligatoire ou référence élève) sans fabriquer de badge consommé. Hors ligne, limiter l’accès au référentiel préchargé autorisé et à durée bornée ; en cas de données insuffisantes, signaler la limite au lieu d’inventer l’identité. Les règles métier et la détection de doublons restent les mêmes.

### Contrat API attendu (opérations logiques, pas routes déjà existantes)

Attribuer/réémettre/suspendre/révoquer un badge ; activer l’accès élève ; générer ou obtenir une preuve de passage ; préparer un terminal ; soumettre un lot de passages ; consulter les accusés de réception et les motifs de refus. Pour chaque opération : rôle, contexte école, entrée, sortie, codes d’erreur, effets transactionnels et tests.

---

## 5. Hors ligne, synchronisation, anomalies et notifications (P0)

### Synchronisation et horloges

- Le terminal est préparé en ligne (appareil autorisé, point, clés publiques, état des badges et horloge de référence). Une session hors ligne bornée permet de scanner sans connexion. Le backend fournit le contrat de préparation et de réconciliation ; le cache et la file persistante Dexie/PWA devront être validés côté client.
- Chaque événement a un identifiant local stable, une empreinte canonique de charge utile, un appareil, un point, l’heure locale et l’heure de réception serveur. Le serveur vérifie les droits avant de traiter même un rejeu. Unicité `(device_id, local_event_id)` et transaction atomique : même contenu = même résultat ; même identifiant avec contenu différent = conflit explicite. Gérer concurrence et lots partiellement traités ; accusé par événement, reprise sans effacement prématuré de la file.
- Conserver heure brute, référence/offset, heure effective et indicateur de confiance. Utiliser le temps serveur et une référence mesurée, pas une correction arbitraire ; traiter un écart de +2 h. Si non fiable, conserver la trace et signaler l’anomalie plutôt que fausser la présence. Définir seuils et durée de validité dans DECISIONS.md.

### Itinéraires et cinq anomalies

Configurer points ordonnés par élève, fenêtres horaires, jours d’application et fuseau de l’établissement. Les exceptions (jour férié, absence justifiée, sortie anticipée) suspendent la détection pour la journée concernée. Interpréter les fenêtres et leurs bornes de manière cohérente ; gérer les changements de jour. Détection serveur idempotente, planifiée par pg_cron ou tâche équivalente, indépendante de l’ouverture d’une interface.

| Anomalie | Déclencheur / résultat attendu |
|---|---|
| Passage manquant | À la clôture d’une fenêtre, aucun passage valide correspondant ; tâche automatique. |
| Hors fenêtre | Passage à un point attendu mais hors de sa plage applicable. |
| Point inattendu | Passage à un point absent de l’itinéraire applicable. |
| Double scan | Même badge à moins de 60 secondes ; ne pas confondre avec un rejeu technique du même événement. |
| Horloge non fiable [P] | Décalage ou confiance insuffisante ; trace explicite, traitement sans fausser les statistiques. |

À réception d’un passage hors ligne tardif mais valable à l’heure attendue, rectifier l’anomalie manquante au lieu de l’effacer ; conserver état, motif, dates et historique, produire une rectification pour les destinataires concernés [C]. Un passage invalide n’efface pas une anomalie.

### Notifications

Outbox transactionnelle ou traitement idempotent, message neutre et sans donnée sensible, à tous les responsables légaux autorisés [C]. Interface fournisseur et simulateur local, pas de SMS réel. Enregistrer état, date, motif de suppression, destinataire, anomalie et lien de rectification. Plafond configurable par élève et journée locale, comptage atomique malgré les traitements concurrents ; proposition : compter chaque message individuel, signaler les non-envois et ne jamais supprimer l’anomalie. Les rectifications respectent également une politique de plafond documentée. Tester plusieurs parents, concurrence, déduplication et limite atteinte.

---

## 6. Synthèse assistée et garde-fous IA (P0)

Références : §2.3–2.4, p. 3–4 ; §3.3, p. 6. Le responsable sélectionne une classe de son école et une journée. Le backend calcule les faits à partir de PostgreSQL : effectif, élèves présents (distincts), retards selon les règles métier, sorties hors plage et autres indicateurs retenus. Définir précisément les métriques ; ne compter ni passages rejetés ni doublons techniques. Une erreur de requête ne doit jamais se transformer silencieusement en zéro.

- Fournisseur OpenAI derrière une interface ; entrée limitée à des agrégats non nominatifs. Pas de noms, identifiants d’élèves, secrets ou textes libres sensibles envoyés au modèle.
- Réponse structurée selon un schéma strict, puis vérification sémantique des faits. Pour éviter les chiffres inventés, utiliser des références à des faits autorisés et insérer les valeurs calculées côté serveur, ou vérifier exactement les valeurs et leur contexte avant affichage. Rejeter toute invention ou affirmation non soutenue.
- Une réponse non conforme déclenche une seule nouvelle tentative, puis gabarit exact. Sans clé, erreur fournisseur, timeout ou plafond atteint : gabarit exact, message clair et origine enregistrée. Les erreurs de calcul, elles, doivent être signalées, non masquées par un faux gabarit.
- Journaliser chaque appel réel, y compris la nouvelle tentative : horodatage, modèle, volume, coût estimé, résultat et chemin retenu. Réserver le budget atomiquement avant appel ; configurer le plafond, les limites de tokens et de temps. Pas de facturation répétée pour deux demandes identiques : cache par école, classe, jour, version de gabarit/modèle et empreinte des faits, verrouillage des demandes concurrentes.
- Conserver synthèse, chiffres sources, origine `MODEL` ou `TEMPLATE`, motif de repli et traces de consultation pertinentes. Ne jamais exposer les journaux IA aux agents/parents.

**Tests bloquants :** chiffres comparés à une base de test indépendante ; isolation classe/journée/école ; sortie invalide puis correction ou repli ; absence de clé ; panne ; plafond ; cache et concurrence. Un test de simple gabarit ne remplace pas la comparaison aux données en base.

## 7. Feuille de route GitHub et dépendances

Les branches ci-dessous sont proposées : les noms et le découpage pourront être ajustés après lecture du dépôt. P0 passe avant les extensions P1 ; ne pas engager dix chantiers simultanés. Les lots mixtes sont séparés si nécessaire.

| Lot / branche indicative | Priorité | Résultat de sortie |
|---|---|---|
| L0 `fix/backend-security` | P0 | Auth, RLS, secrets, tests négatifs, intégrité du noyau. |
| L1 `feat/school-onboarding` | P0/P1 | Isolation existante durcie ; création autonome et gestion classes/élèves si temps. |
| L2 `feat/identity-links` | P0/P1 | Liens parent-élève sécurisés ; activation comptes et import CSV en extension. |
| L3 `fix/badge-security` | P0 | Cycle de vie, preuve anti-copie, révocation, tests de fraude. |
| L4 `feat/student-badge-access` | P1 | Accès élève, distribution/activation en masse, contrôle manuel auditable (branche dédiée si besoin). |
| L5 `fix/synchronization` | P0 | Contrat hors ligne, idempotence, concurrence, horloges, tests de reprise. |
| L6 `fix/anomalies` | P0 | Fenêtres, exceptions, cinq règles, tâche planifiée, rectification. |
| L7 `fix/notifications` | P0 | Outbox, plafond atomique, simulateur, rectification. |
| L8 `feat/ai-integration` | P0 | Faits exacts, modèle, repli, coût, cache et tests. |
| L9 `test/backend-acceptance` | P0 | Reset, seed, tests intégrés, documentation et bilan. |

---

## 8. Méthode de travail, recette et fin de réalisation

### Discipline Git et critères de fin de lot

1. Inspecter `main`, les branches, migrations, tests et CI actuels ; noter SHA de départ et anomalies connues. Ne pas réutiliser une branche obsolète ni écraser le travail existant.
2. Créer une branche temporaire depuis `main` actualisée ; `feat/` pour un ajout, `fix/` pour une correction, `test/` ou `docs/` selon la tâche. Petits commits lisibles ; aucun push direct sur `main`, force-push ni suppression non autorisée.
3. Implémenter les cas nominaux et erreurs, ajouter migrations et tests, documenter les contrats. Exécuter les tests disponibles localement et GitHub Actions à chaque push ; inspecter les résultats, ne pas désactiver de tests pour obtenir un vert.
4. Ouvrir une Pull Request avec objectif, fichiers, décisions, impacts, risques, preuves et limites. Fusion dans `main` seulement après CI verte et validation explicite du porteur du projet. Une dépendance non fusionnée doit être déclarée, pas contournée.
5. Tenir un suivi par lot : À faire / En cours / Bloqué / PR ouverte / Validé / Fusionné. Enregistrer commit, PR, CI, tests réellement exécutés, scénario démontré ou non, écart et prochaine action. « Fusionné » ne signifie pas automatiquement « conforme ».

### Sept scénarios officiels de recette (§3.4 p. 7)

| ID | Critère observable |
|---|---|
| S1 | Couper le réseau, 20 scans valides, reconnexion : exactement 20 passages acceptés en base. |
| S2 | Interrompre la synchronisation en cours, relancer : aucune perte, aucun doublon. |
| S3 | Photographier le QR et le présenter depuis un autre appareil : refus, y compris avant consommation de l’original pour tester la vraie résistance. |
| S4 | Clôturer une fenêtre sans scan : anomalie automatique sans ouvrir l’application. |
| S5 | Décaler l’horloge du terminal de +2 h : résultat cohérent, trace de correction/incertitude. |
| S6 | Parent A modifie l’identifiant vers l’enfant de B : refus serveur, également via API directe. |
| S7 | Retirer la clé IA : synthèse exacte par gabarit, sans crash. |

Compléter par : deux écoles isolées, révocation et réémission, droits élève, contrôle manuel audité, exception journée entière, scan tardif et rectification, plafond concurrent, chiffres par classe, schéma IA invalide et cache. Les sept scénarios doivent être montrés dans la vidéo du produit final ; les tests backend seuls ne remplacent pas les preuves sur appareil.

### Conditions de clôture

Backend prêt pour intégration frontend seulement si les P0 visés passent leurs tests, migrations et seed sont rejouables, contrats API documentés et aucun risque critique connu n’est masqué. Tout P0 non résolu reste déclaré bloqué/partiel ; ne jamais certifier la conformité complète. Revue sécurité indépendante si possible, contrôle du code et explication par le candidat. Prévoir ensuite intégration UI minimale, test PWA/caméra sur appareils, et recette complète avant livraison. Le délai du test prime sur les extensions ; aucun report n’est présumé accordé.

---

## 9. Limites non négociables et remise finale

### Causes officielles de note sécurité zéro (§4, p. 9)

- Mot de passe en clair ou haché avec un algorithme inadapté ; secret dans le dépôt, y compris l’historique ; autorisation uniquement côté client ; accès aux données d’autrui en modifiant un identifiant ; badge statique contenant l’identifiant élève et réutilisable par photographie.

### Causes officielles d’exclusion, indépendamment de la note (§4, p. 9)

- Historique réduit à un seul commit ; incapacité du candidat à expliquer son code ; JOURNAL-IA.md absent ou manifestement de complaisance. Ne jamais inventer des tests, des preuves, des contributions IA ou des corrections refusées.

### Livrables obligatoires (§2.6, p. 4 ; §5, p. 9)

| Livrable | Critère |
|---|---|
| 1. Dépôt GitHub public | Historique régulier et lisible, sans secret ni données réelles. |
| 2. GitHub Actions | Tests à chaque push, état vert vérifié. |
| 3. README.md | Présentation, stack justifiée, lancement, comptes de test, commandes de tests, Sécurité, Mode dégradé, limites/non terminé. |
| 4. DECISIONS.md | 5 à 10 décisions suffisent : option retenue, option écartée, raison ; notamment anti-photo, idempotence, horloge, tâche automatique, cinquième anomalie. |
| 5. JOURNAL-IA.md | Outils et usages réels, au moins deux refus/corrections motivés, y compris usage IA pour la vidéo. |
| 6. Démonstration technique | ≤ 6 min, écran commenté, sept scénarios, lien accessible sans autorisation. |
| 7. Capsule communication | 60–90 s, titre, voix off, sous-titres incrustés, transition, image finale ; outils IA documentés ; lien accessible. |

Envoi en un seul courriel avant 23 h 59 au jour 5. Jour 0 : accusé de réception ; jour 2 : dépôt et point d’étape par courriel. Restitution : 10 min démonstration locale sans connexion, 10 min questions, 10 min modification en direct. Les vidéos restent indispensables mais sont hors du chantier backend immédiat.

**Barème officiel /100 :** sécurité 20, fonctionnel 20, IA 15, décisions 10, base de données 10, code/tests 10, vidéos 10 (capsule 6, démonstration 4), dépôt/documentation 5. Aucune note n’est garantie par ce plan.

### Arbitrages encore ouverts avant implémentation

Preuve anti-photographie et parcours exact sur appareils hors ligne ; méthode de vérification du directeur et des responsables légaux ; canal concret d’activation élève, durée et récupération ; bornes de sessions et de cache, seuils horloge, budget IA et plafond notifications (valeurs configurables à fixer). Les choix non imposés sont proposés, pas présentés comme des exigences officielles. Le contrôle manuel d'identité est le chemin de vérification d'un QR valide lorsque le portrait est absent ; il ne remplace pas le QR. Le contrôle manuel d'un élève sans téléphone reste un parcours distinct.

**Règle finale :** ne pas modifier le frontend graphique ni fusionner dans `main` sans accord ; ne pas annoncer de fonctionnalité achevée sans preuves. Toute nouvelle demande modifiant le périmètre de ce document doit être signalée et consignée dans une nouvelle version.

Source principale : Afric’Éduc, *Test technique pratique — Sujet B « Passage »*, 9 pages, sections 1 à 6, fichier Test Technique.pdf. Choix complémentaires : échanges de conception avec le porteur de Passage. Ce référentiel ne remplace ni le sujet officiel, ni DECISIONS.md, ni le journal des travaux.

---

## Note de raccordement frontend (29 novembre 2026)

Le plan directeur backend historique est conservé comme référence. Les PR 50–57 ont ensuite raccordé les interfaces conformément au [plan frontend v1.1](PLAN_FRONTEND_PASSAGE.md). Le [suivi backend](SUIVI_BACKEND.md) et le [suivi frontend](SUIVI_FRONTEND.md) font foi pour l'état des preuves : CI verte observée ; recette HTTP et cron autonome validés en CI PR 61, preuves sur appareils, vidéos et remise non attestées.
