# Décisions techniques et métier — backend et frontend

Chaque choix distingue l'implémentation de sa validation réelle. Référence : sujet B Afric’Éduc, sections 2.1–2.4, 3.6 et 4.

## Origine et arbitrage des décisions

Les choix structurants ont été discutés entre le candidat et ChatGPT. Le candidat a imposé Clean Architecture/SOLID, proposé Supabase comme alternative au backend initial, écarté l'administration centrale obligatoire et la distribution du badge par le parent, refusé le défi interactif au portail, validé le contrôle visuel humain et les dix décisions frontend. ChatGPT a contribué à la comparaison technique, aux propositions de conception et à leur implémentation. Le [journal IA](JOURNAL-IA.md) détaille les contributions et corrections réelles ; ces validations de conception ne constituent pas une preuve d'écriture personnelle de chaque module.

## ADR-001 — PWA et backend modulaire
- Retenu : React/TypeScript/Vite, Supabase local/PostgreSQL/Auth/RLS, Edge Functions Deno, ports/adaptateurs ciblés.
- Écarté : migration Flutter, microservices, backend Express/Prisma développé de zéro.
- Raison : un seul produit, tests locaux reproductibles et coût de développement réduit. L'architecture ne justifie pas des abstractions inutiles.
- Limite : contexte sécurisé pour caméra, cache du navigateur, téléchargements initiaux.

## ADR-002 — Autonomie et cloisonnement
- Retenu : compte Auth confirmé crée une école et son responsable dans une transaction ; identifiant école opaque, droits déduits du profil. Parents multi-écoles par appartenances et liens aux enfants.
- Écarté : administrateur Afric’Éduc obligatoire au quotidien ; rattachement par nom d'école ; rôle choisi librement par client.
- Raison : autonomie et isolation. La confirmation d'email ne prouve pas la légitimité d'un directeur ; preuve institutionnelle à définir avant usage réel.

## ADR-003 — Invitations et accès des élèves
- Retenu : invitations parent/agent liées à l'adresse confirmée et au rôle, jeton haché/expirant ; élève reçoit directement un code d'activation individuel, distribué en lot, puis session limitée au badge. Contrôle manuel en ligne sur attestation de l'agent si absence de téléphone.
- Écarté : auto-association parent-enfant, compte parent obligatoire pour recevoir un badge, QR statique envoyé par messagerie, QR fictif pour passage manuel.
- Raison : limiter l'usurpation et inclure les élèves sans téléphone. Le responsable doit vérifier la qualité de responsable légal ; fiches individuelles imprimables intégrées ; distribution sécurisée et e-mail réel à éprouver.

## ADR-004 — Badge dynamique : protection incomplète à signaler
- Historique du choix métier : le candidat avait initialement proposé un QR dynamique à usage unique, valable cinq minutes. Cette durée a été remplacée le 4 décembre 2026 par dix secondes, avec préchargement d'une heure pour le hors ligne ; voir la décision actuelle ci-dessous.
- Retenu pour le MVP actuel : QR ECDSA P-256 signé par le serveur, identifiants opaques, validité dix secondes, consommation unique, cycle actif/suspendu/perdu/révoqué.
- Écarté : QR statique nominatif ; prétendre que la rotation suffit à empêcher la copie. Un challenge-response interactif a été envisagé mais la contrainte d'interaction supplémentaire n'a pas été acceptée par le candidat.
- Raison initiale : base fonctionnelle pour le hors ligne et refus des rejeux après consommation. La décision de portrait obligatoire a été remplacée le 4 décembre 2026 par un contrôle d'identité avec portrait facultatif et vérification manuelle si absent ; voir docs/CONTROLE_VISUEL.md. Une photo avant le premier scan demeure utilisable si l'agent ne vérifie pas l'identité ; S3 reste à démontrer.
- Limite : deux terminaux isolés peuvent accepter provisoirement le même code ; révocation immédiate serveur, inconnue d'un terminal isolé jusqu'à mise à jour.

## ADR-005 — Idempotence et preuves
- Retenu : UUID stable par événement, unicité appareil/événement, empreinte canonique, verrou terminal et QR, une acceptation par QR, trace des tentatives distinctes.
- Écarté : dédupliquer sur la seule heure, effacer avant acquittement, acquitter un événement modifié.
- Raison : une interruption peut survenir après commit. Tests SQL vingt événements/reprise ; file IndexedDB isolée, lots de 100 et acquittement individuel intégrés au frontend. Coupure réelle et redémarrage restent à éprouver.

## ADR-006 — Horloge mesurée et revue
- Retenu : heure brute, réception serveur, référence d'écart liée au terminal (12 h), correction bornée et revue si douteuse ; réception proche en ligne utilise heure serveur. Une référence n'est pas une attestation matérielle.
- Écarté : croire tout offset transmis, compter une heure incertaine comme présence, remplacer systématiquement l'heure d'un scan tardif par réception.
- Raison : ne pas corrompre les fenêtres ni les statistiques ; le décalage de +2 h est testé en SQL. Le client transmet la référence et borne la préparation par la session serveur ; un décalage de deux heures sur appareil reste à démontrer.

## ADR-007 — Détection automatique
- Retenu : pg_cron chaque minute, fuseau par école, fenêtres et jours applicables, exceptions, déduplication et historique de résolution d'une absence quand un passage valide tardivement synchronisé la justifie. Cinquième anomalie : UNRELIABLE_CLOCK ; rejeu QR distinct également tracé.
- Écarté : déclenchement à l'ouverture de l'écran, absence considérée résolue par un passage hors fenêtre.
- Raison : une absence d'événement doit être détectée sans utilisateur. Tâche et fonctions testées en SQL ; exécution autonome sur deux cycles validée en CI avec Supabase local, sans RPC de déclenchement. Démonstration filmée restante.

## ADR-008 — Notifications découplées
- Retenu : outbox, port fournisseur simulé, réservation atomique du plafond par élève et journée locale d'émission, messages et rectifications distincts, destinataires actifs et liés.
- Écarté : envoi SMS synchrone pendant le scan, écrasement de l'alerte initiale, plafond par parent indépendamment de l'enfant.
- Raison : neutralité, traçabilité et maîtrise des messages. Aucun SMS réel ; un vrai fournisseur nécessitera coordonnées, statut réel et idempotence externe.

## ADR-009 — IA contrainte et budget
- Retenu : agrégats SQL par classe et jour, sortie JSON choisissant six faits et deux styles autorisés, rendu numérique par code, une nouvelle tentative si non-conforme, gabarit, journal avant appel, réservation, cache sensible aux faits.
- Écarté : texte libre réutilisé sans contrôle, envoyer des données nominatives, laisser le modèle compter, appels sans plafond.
- Raison : exactitude et minimisation. Coût estimé, tarifs à renseigner ; aucun appel réel attesté. L'interface Responsable affiche la synthèse assistée ou standard et les états métier, sans codes techniques. Tests SQL du texte et Deno du fournisseur simulé.

## ADR-010 — Sessions, Git et preuves
- Retenu : Auth JWT 15 min et session existante/24 h, RLS et RPC, GitHub Flow, commits ciblés, CI et fusion après tests, données fictives, contrôle des motifs de secrets.
- Écarté : contrôle client seul, accès d'un JWT résiduel après suppression de session, commit unique, fusion d'un lot rouge, production non demandée.
- Raison : sécurité et traçabilité. Le contrôle de secrets n'est pas exhaustif ; logout HTTP vérifié en CI ; CSP/XSS, tests sur appareil et vidéos restent à réaliser. Le candidat doit pouvoir expliquer chaque partie du code.

## ADR-011 — Refonte progressive de l'espace Responsable
- Décision demandée : remplacer la navigation horizontale du Responsable par une barre latérale blanche rétractable, avec en-tête clair et cartes pastel. Cette instruction explicite remplace le choix visuel D02 du plan frontend 1.1 pour cet espace seulement.
- Conservation : le chargement des données reste dans `depot.ts`, les agrégats dans `indicateurs.ts`, les opérations dans les RPC et Edge Functions existants. Les droits restent déterminés par le serveur.
- Référence reçue le 30 novembre : composition à trois zones, cartes pastel, calendrier opérationnel et anneau segmenté. Les valeurs affichées proviennent exclusivement des données de l'établissement. Les créneaux sont regroupés par point et horaires ; ils ne constituent pas une preuve de présence.
- Navigation : quinze rubriques indépendantes sous `/responsable/*`, avec historique navigateur. Les formulaires existants sont répartis par rubrique ; les registres partagent recherche et pagination. Les lectures complémentaires sont validées par Zod dans `infrastructure/managementDirectory.ts` et filtrées par établissement en plus de la RLS.
- Limites : historique chargé sur 32 jours ; annuaire complémentaire borné à 1 000 éléments et notifications aux 100 dernières. Les portraits ne sont pas lisibles via un registre Responsable autorisé : aucun statut de disponibilité n'est inventé. Les derniers événements affichables sont les passages et anomalies, sans journal complet des invitations ou changements de badges.
- Validation : build, lint et tests web exécutés localement. La recette visuelle dans un navigateur authentifié et les contrôles CI distants doivent être distingués de ces vérifications locales ; ils ne sont pas attestés par le seul build.

### Précisions UI/UX intégrées aux ADR 001, 002, 003, 004, 005, 009 et 010

Le candidat a validé les dix décisions du plan frontend 1.1 : accueil unique ; navigation Responsable horizontale ; indicateurs de passages (pas une présence scolaire) ; scan continu avec contrôle d'identité (portrait facultatif) ; sélection explicite du point ; contrôle manuel d'un élève sans téléphone en ligne ; activation individuelle distribuée par l'école ; QR préchargés pour l'élève ; parent multi-écoles ; proposition PWA Agent/Élève. Écartés : interfaces génériques, cartes décoratives en excès, bordures colorées, exposition d'identifiants, JSON, clés ou erreurs internes. Raison : flux rapides, confidentialité, ergonomie professionnelle et lisibilité sur petits écrans. Les libellés d'invitation/activation nécessaires à la remise des accès et le QR lui-même restent des exceptions métier. Les contrôles responsive (320 à 1440 px, portrait/paysage), focus et absence de bordures colorées ont été contrôlés automatiquement pour le débordement et les bordures fortement chromatiques sur sept tailles/orientations ; focus et appréciation visuelle restent à examiner.


## Complément — durcissement PR 66

- Retenu dans le lot proposé : conserver les événements non acquittés ou associés à une réponse inconnue. Écarté : les rejeter par défaut. Raison : éviter la perte lors d'une coupure ou d'une évolution du protocole.
- Retenu : vérifier l'ordre des débuts de fenêtres partageant un jour d'application, après les contraintes SQL existantes. Écarté : imposer une alternance entrée/sortie universelle. Raison : les itinéraires peuvent inclure des autobus ou des parcours partiels. Ce contrôle ne prouve pas l'ordre de tous les passages réels.
- Ces choix de mise en œuvre ont été proposés et codés par ChatGPT dans le cadre du durcissement demandé ; leur revue personnelle par le candidat reste à faire.


**Durcissement de la distribution :** conserver les fiches collectives et le PIN à quatre chiffres, mais exiger la capacité secrète aléatoire de la fiche (QR lu dans Passage, ou saisie manuelle). Cinq erreurs de PIN bloquent cette fiche ; aucune activation par PIN seul. Les sessions et fiches antérieures sont révoquées par la migration de correction. Le portrait de référence est facultatif. Les identités des seuls élèves sans portrait sont préchargées dans un cache chiffré pour le contrôle hors ligne ; aucun annuaire complet n'est conservé. Les élèves sans téléphone restent contrôlables manuellement en ligne. Le test S3 physique reste obligatoire.


## Organisation métier de l'espace Responsable

La navigation principale regroupe les lieux de passage et exceptions sous le
planning, les appareils sous les agents, les notifications sous les rapports.
Les routes historiques restent accessibles. Les points et identifiants
d'appareils restent obligatoires dans les opérations de scan et d'audit.
Les nouvelles écoles disposent d'une entrée et d'une sortie par défaut ;
aucune école existante n'est modifiée automatiquement.
Les sélections de dossiers actifs alimentent les formulaires collectifs
(jusqu'à 100 élèves par transaction), sans sauvegarder les PIN dans
le navigateur. Les itinéraires collectifs réutilisent la validation serveur
et sont atomiques. L'inscription automatique d'appareils et l'héritage automatique des horaires de classe sont détaillés ci-dessous.


### Appareils et horaires de classe

- Un navigateur agent crée une demande idempotente liée à son compte et à son installation. Un responsable doit l'autoriser une fois. Une révocation est définitive pour cette installation. L'identifiant local n'est pas une attestation matérielle ; le compte, la session et les contrôles serveur demeurent obligatoires. Les appareils historiques déjà préparés conservent leur identifiant lors de la reprise du service.
- Les modèles horaires sont permanents par classe. Les inscriptions (y compris CSV) et changements de classe déclenchent leur héritage. Un modèle modifié ferme les anciennes versions héritées, préserve les itinéraires manuels actuels ou futurs et matérialise les nouvelles fenêtres à partir de la date locale. Les anciens événements restent associés à leurs versions historiques. Les lots restent atomiques.
- Les agents et les responsables doivent être en ligne pour la demande/autorisation d'un appareil et la configuration d'un modèle. Une autorisation serveur révoquée n'est connue hors ligne qu'au renouvellement du service ; le serveur vérifie les opérations à la reconnexion.


### Connexions entre rubriques et valeurs initiales (énoncé §3.1–3.5)

Les identifiants des enregistrements réels servent à ouvrir les fiches depuis les rubriques liées ; les formulaires lancés depuis un élève ou le calendrier reprennent l'élève et le jour. Les horaires donnés comme exemples dans le sujet (07:00–07:45 et 15:30–16:15) sont proposés dans le modèle de classe, sans imposer ces horaires à une école réelle. Le choix du lundi au vendredi est une valeur initiale modifiable. Lorsqu'un seul point de chaque type existe il est présélectionné, sinon le responsable choisit. Les tâches pg_cron existantes détectent les passages manquants et traitent les notifications simulées sans intervention. Le bouton manuel de simulation disparaît du parcours normal. L'interface de suivi se rafraîchit chaque minute lorsqu'elle est visible et qu'aucune fiche modale n'est ouverte. Les synthèses restent produites à la demande pour une classe et une date, conformément à la contrainte de coût ; l'énoncé n'impose pas leur génération planifiée.


### Recentrage du périmètre du responsable

Option retenue : huit rubriques principales, dossiers liés et actions du
cycle de vie du badge directement dans sa fiche. Les comptes agents/parents,
les points de contrôle et les appareils autorisés restent nécessaires au
fonctionnement sécurisé et sont accessibles par sous-rubrique.
Option écartée : multiplier les modules de gestion scolaire, les diagnostics
manuels et les formulaires génériques pour les mêmes opérations. Le sujet ne
les demande pas et ils complexifient la démonstration. L'import CSV et les
horaires collectifs sont conservés comme raccourcis d'administration, non comme
critères de conformité. Le contrôle visuel est obligatoire et ne possède plus
d'action d'activation manuelle dans les paramètres. Les migrations et historiques
existants ne sont pas supprimés.


### Décision badge — QR court et portrait facultatif (4 décembre 2026)

**Option retenue :** QR ECDSA signé côté serveur, fenêtre de dix secondes, consommation unique côté serveur et préchargement borné à 360 fenêtres (une heure hors ligne). Le téléphone corrige son horloge à partir de l'heure serveur renvoyée avec le lot. Le PIN d'activation individuel reste à usage unique.

**Portrait facultatif :** si le portrait existe, l'agent compare le visage et la version du portrait est vérifiée côté serveur. S'il n'existe pas, l'agent vérifie le nom et la classe, demande une carte scolaire ou s'appuie sur sa connaissance directe, puis atteste explicitement la méthode MANUEL. Le serveur refuse MANUEL si un portrait est enregistré au moment de la synchronisation. En ligne, le nom/la classe sont lus pour le seul badge scanné ; hors ligne, seuls les noms/classes des élèves sans portrait sont préchargés, chiffrés dans IndexedDB et effacés à la fin du service. Si l'école n'a aucune photo, cette liste peut couvrir tous les élèves actifs, mais elle ne contient que deux champs et aucune donnée parentale/coordonnée. Aucun PII n'est placé dans le QR.

**Option écartée :** rendre la photographie obligatoire pour tous les élèves. Elle exclurait les établissements qui ne disposent pas de portraits pour tous les élèves. Un QR statique, une acceptation automatique en l'absence de portrait et une simple confiance dans la rotation ont également été écartés.

**Raison et limite :** la section 3.3 du test technique demande un code tournant, un aléa à validité courte et une signature serveur, en laissant le choix du mécanisme. Dix secondes sont retenues plutôt que trois pour laisser le temps de mise au point du scanner et de vérification humaine ; le lot de 360 fenêtres préserve une heure d'autonomie hors ligne. Une capture prise dans la fenêtre reste techniquement présentable avant première consommation : la vérification humaine nom/classe/carte est donc indispensable sans portrait. La rotation et l'usage unique ne constituent pas une preuve cryptographique de possession de l'appareil. S3 n'est pas déclaré réussi avant la recette physique depuis un autre appareil, avec et sans portrait.