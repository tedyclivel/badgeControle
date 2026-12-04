# Passage

Module de suivi des passages d’élèves par badge en réseau dégradé, avec synthèse assistée par IA. Test technique Afric’Éduc, sujet B. Ce dépôt est un MVP local à données fictives, pas une plateforme de production.

## État de réalisation

Passage est une PWA de suivi des **passages** (et non un justificatif de présence scolaire durant toute une journée). Le responsable administre son établissement et consulte les anomalies et synthèses ; l'agent contrôle un badge et atteste l'identité (portrait si disponible, vérification manuelle sinon) ; le parent consulte uniquement les enfants rattachés ; l'élève active son badge sans compte parent.

Les parcours d'accueil, inscription, invitation, gestion scolaire, badge élève, agent hors ligne et historique parent sont reliés aux opérations serveur. Les espaces Agent et Parent ont été redessinés ; la navigation horizontale Responsable est conservée. Les interfaces utilisent des libellés métier en français et des bordures neutres. La conformité visuelle à toutes les tailles et la recette sur téléphone ne sont pas attestées.

**Limite de sécurité importante :** une capture d'un QR courant peut être présentée avant sa première consommation. Le portrait est facultatif : l'agent compare le portrait s'il existe, sinon vérifie le nom/la classe ou une carte scolaire avant de confirmer/refuser. La rotation de dix secondes et l'usage unique ne prouvent pas à eux seuls la possession de l'appareil ; S3 reste à démontrer sur deux appareils. Voir [suivi frontend](docs/SUIVI_FRONTEND.md) et [suivi backend](docs/SUIVI_BACKEND.md).

## Technologies et choix

React/TypeScript/Vite (PWA unique), Supabase local (Auth, PostgreSQL, RLS, migrations), Deno/Edge Functions, Web Crypto ECDSA P-256, IndexedDB/Dexie, pg_cron, OpenAI API avec gabarit déterministe, Vitest/Deno/pgTAP/GitHub Actions. La logique métier et les accès aux données sont séparés des écrans, avec ports/adaptateurs lorsque cela réduit le couplage. Pas de microservices ni de déploiement cloud demandé. Voir [DECISIONS.md](DECISIONS.md).

## Rôles

| Rôle | Droits |
|---|---|
| Responsable | Administrer exclusivement son école, élèves, classes, agents, parents, badges, points et itinéraires ; consulter passages, anomalies et synthèses. |
| Agent | Préparer un terminal autorisé, contrôler, synchroniser ; recherche minimale nom/classe pour contrôle manuel. Pas d'accès aux parents, anomalies ou statistiques. |
| Parent | Lire les seuls enfants rattachés, éventuellement dans plusieurs écoles. |
| Accès élève (extension) | Capacité dédiée au badge attribué, sans compte parent ni accès aux données scolaires. |

## Installation locale

Prérequis : Git, Node.js 24/npm, Docker, Deno 2. Première installation avec Internet pour télécharger les dépendances et images ; vérifier ensuite une exécution sans Internet pour l'entretien.

```bash
git clone https://github.com/tedyclivel/badgeControle.git
cd badgeControle
npm ci
npm run supabase:start
npx supabase db reset
npx supabase status
node scripts/preparer-env-local.mjs
```

Toujours démarrer ou redémarrer la pile via `npm run supabase:start`, qui applique le limiteur et arrête la pile si la sécurisation échoue. Après un redémarrage Docker isolé de Kong, réappliquer `node scripts/securiser-passerelle-locale.mjs` avant d'exposer le frontend. Cette commande configure le Kong local et vérifie que GoTrue n'a pas de port directement publié. Si elle échoue, ne pas exposer la pile.

Attention : db reset efface la base locale. Ne jamais utiliser ces fixtures sur une base réelle. Le dernier script crée une clé ECDSA de démonstration dans supabase/functions/.env.local (ignoré par Git) sans l'afficher ni écraser une clé existante.

Copier apps/web/.env.example vers apps/web/.env.local. Remplacer les valeurs par l'URL et la clé **publique** exactes affichées par supabase status ; le port du projet Passage dans ce dépôt est 55321 mais l'état local fait foi. Ne jamais mettre la clé service_role ou une clé privée dans VITE_*.

Dans deux terminaux :

```bash
npx supabase functions serve --env-file supabase/functions/.env.local
npm run dev -w apps/web
```

### Tester plusieurs rôles à la fois

Chaque instance ci-dessous utilise une origine différente, donc une session de navigateur indépendante. Lancez chacune dans son propre terminal, puis ouvrez les quatre adresses en même temps :

```bash
npm run dev:responsable # http://127.0.0.1:3000
npm run dev:agent       # http://127.0.0.1:3001
npm run dev:parent      # http://127.0.0.1:3002
npm run dev:eleve       # http://127.0.0.1:3003
```

Connectez un compte de démonstration différent dans chaque instance. Les instances ne forcent pas un rôle : leurs noms indiquent simplement le scénario de test prévu. Pour tester une récupération de mot de passe, redémarrez la pile Supabase après cette configuration afin que les nouvelles URL de retour soient prises en compte.

Pour la synthèse sans clé, laisser OPENAI_API_KEY absente. Pour un appel réel (facultatif et payant), configurer la clé, OPENAI_MODEL, les deux tarifs réels USD par million de tokens et un budget par école/mois selon [SYNTHESE_IA_BACKEND.md](docs/SYNTHESE_IA_BACKEND.md). Sans prix/budget, le serveur n'appelle pas le modèle. Le parcours HTTP sans clé a été validé en CI ; aucun appel réel OpenAI n'est attesté.

## Comptes de test

Seed local : un responsable, un agent, deux parents, 75 élèves fictifs, classes et itinéraires de démonstration, deux points et plusieurs types d'anomalies. Les parents sont associés respectivement à deux et trois élèves. Mot de passe fictif commun : Passage2026! (uniquement dans la base de démonstration locale).

| Rôle | E-mail |
|---|---|
| Responsable | responsable@demo.passage.test |
| Agent | agent@demo.passage.test |
| Parent A | parent.a@demo.passage.test |
| Parent B | parent.b@demo.passage.test |

### Démonstration prête à l'emploi

Après la première installation et l'application des migrations, lancer
`npm run demo:prepare`. Pour démarrer une pile locale déjà initialisée,
`npm run demo:start` enchaîne le démarrage sécurisé et cette préparation.
Aucune création manuelle de classe, d'élève, de portrait ou de badge n'est
nécessaire. Le script agit uniquement sur les 75 élèves identifiés du seed
fictif, vérifie l'école et les comptes et utilise la RPC normale de génération. Une ancienne base à cinq élèves est complétée de manière additive, sans réinitialisation ni suppression des imports. Les dossiers désactivés et les badges suspendus ou perdus sont préservés et exclus de la génération de PIN ; le nombre réel de PIN est affiché. Les anciens passages manquants ne sont pas recréés.

- Les PIN de 12 chiffres sont dans `supabase/.temp/demo-pins.csv` (ignoré par Git).
  Ils expirent après 24 h et sont à usage unique. Relancer la préparation
  renouvelle les PIN et révoque les sessions précédentes des élèves fictifs.
- L'agent de démonstration retrouve le terminal préautorisé en mode Vite
  développement après redémarrage de Vite ; le serveur contrôle toujours
  l'autorisation. Un second appareil indépendant nécessite une autorisation
  distincte pour le scénario d'usurpation.
- Les 75 élèves ont des portraits dessinés, des badges et deux créneaux
  quotidiens. Les portraits permettent de tester l'interface, pas de démontrer
  la comparaison avec une personne réelle. Pour S3, utiliser des adultes
  volontaires ou des supports de simulation identifiés.
- Les codes QR signés sont produits lors de l'activation normale avec le PIN ;
  les anciens QR du seed restent des fixtures historiques non scannables.
- Les passages historiques et anomalies de référence datent du 27 novembre
  2026. Les nouveaux contrôles utilisent l'heure réelle. Aucun passage
  actuel n'est inventé. La synthèse sans clé utilise le gabarit normal.

Ne jamais utiliser la commande sur une base de production. Elle n'effectue
aucun `db reset`. Les données hors seed sont conservées.

## Tests

```bash
npm run lint -w apps/web
npm run test -w apps/web
npm run build -w apps/web
deno test supabase/functions
npx supabase test db
python3 scripts/audit_secrets.py
```

La CI exécute les trois jobs et vérifie aussi les types des entrées Edge dans un répertoire isolé du workspace npm. Pour la recette HTTP, démarrer toutes les fonctions, définir SUPABASE_URL et SUPABASE_PUBLISHABLE_KEY (clé publique locale), puis :

```bash
node scripts/smoke-backend.mjs
# uniquement si le serveur est réellement sans clé API :
PASSAGE_TEST_NO_API_KEY=1 node scripts/smoke-backend.mjs --template
```

La recette modifie les fixtures locales : réinitialiser la base ou attendre une nouvelle fenêtre QR avant de la rejouer. Elle ne remplace ni les vrais scans, ni la preuve d'absence automatique sur horloge réelle, ni la vidéo. Voir [SUIVI_BACKEND.md](docs/SUIVI_BACKEND.md) et [SUIVI_FRONTEND.md](docs/SUIVI_FRONTEND.md).

## Sécurité

- Supabase Auth : hachage prévu pour les mots de passe, huit caractères minimum, confirmation d'adresse. Le script de sécurisation applique dans Kong un seau de 30 requêtes en rafale puis 6/minute par IP de connexion sur les POST token/inscription, y compris les renouvellements. Les clients partageant une IP partagent ce quota ; la recette HTTP vérifie aussi les en-têtes IP falsifiés. Ce réglage local n'est pas une garantie de production : une passerelle publique doit être configurée pour identifier les IP réelles via des relais explicitement fiables et empêcher l'accès direct à GoTrue.
- JWT 15 minutes ; RLS et fonctions protégées vérifient la session Auth existante et sa durée maximale de 24 h. La déconnexion locale hors réseau ne garantit pas la révocation distante.
- Rôles côté serveur, RLS, clés étrangères composites, associations parent-enfant explicites et RPC à droits minimaux. Le client ne choisit pas son école ou son rôle.
- Validation d'entrées et requêtes paramétrées, transactions, journalisation sans secrets. React rend normalement les données textuelles comme texte ; le test XSS et la CSP restent à vérifier côté frontend.
- QR ECDSA opaque à validité de dix secondes, usage unique serveur et révocation. Le badge précharge au plus 360 fenêtres (une heure hors ligne). Le portrait est facultatif : l'agent le compare s'il existe, sinon il vérifie le nom/la classe ou la carte scolaire. Une capture du QR encore valide reste présentable avant sa première consommation ; la vérification humaine est donc obligatoire et S3 doit être démontré sur deux appareils.
- Secrets uniquement dans l'environnement. Exemples sans valeurs réelles, contrôle heuristique des motifs dans l'historique Git ; ce n'est pas un audit exhaustif. Ne pas utiliser de données personnelles réelles.

## Mode dégradé

Préparation en ligne : clé publique, terminal, points, liste de révocations, référence d'horloge. Le backend accepte les événements distincts, rejoue sans doublons, corrige une heure avec référence autorisée et place l'heure douteuse en revue sans la compter comme présence. Une révocation inconnue hors ligne est arbitrée au serveur. La file IndexedDB est isolée par agent/école/terminal ; les événements immuables sont envoyés par lots d'au plus 100 et retirés seulement après acquittement. Les refus restent distincts. Les portraits téléchargés sont chiffrés localement avec une clé Web Crypto non extractible conservée dans IndexedDB : cela ne protège pas contre un script exécuté dans la même origine ou un appareil compromis. Le passage manuel d'un élève sans téléphone reste en ligne uniquement. Pour un badge QR sans portrait, le terminal précharge uniquement le nom et la classe des élèves sans photo, chiffrés localement et effacés à la clôture du service.

Les chiffres des synthèses viennent de la base, jamais du modèle. La sortie est limitée aux formulations autorisées ; une seule nouvelle tentative si invalide, sinon gabarit exact sans clé, en panne ou hors budget. Réservation, journal et cache. Pas d'envoi réel de SMS.

## Documentation

[Plan directeur validé](docs/PLAN_BACKEND_PASSAGE.md) · [Suivi et recette](docs/SUIVI_BACKEND.md) · [Décisions](DECISIONS.md) · [Journal IA](JOURNAL-IA.md) · [Sécurité](docs/SECURITY.md) · [Badges](docs/SECURITE_QR.md) · [Synchronisation](docs/SYNCHRONISATION_BACKEND.md) · [IA](docs/SYNTHESE_IA_BACKEND.md).

Les deux vidéos, les liens accessibles, le test complet sur téléphone et la restitution restent à réaliser ou à vérifier. Ne pas déclarer des preuves qui n'ont pas été exécutées.

## Parcours de recette

1. Ouvrir http://127.0.0.1:3000. Connecter chaque compte de test. Le responsable dispose des référentiels, des invitations, des badges/portraits, des points et fenêtres, de l'historique et de la synthèse. Pour tester l'inscription et la récupération du compte, utiliser les courriels du service local (URL fournie par `supabase status`).
2. Dans l'espace Responsable, préparer des élèves de démonstration et des portraits synthétiques ou d'adultes volontaires, jamais de vrais mineurs. Générer les fiches d'activation individuelles. Ouvrir l'accès élève avec le code secret. Le badge précharge jusqu'à 360 fenêtres de dix secondes, soit une heure maximum hors ligne ; ne pas promettre une journée entière sans connexion.
3. Connecter l'agent sur un navigateur compatible, choisir le terminal et le point, préparer le service, puis contrôler les QR et vérifier l'identité : comparer le portrait s'il existe, sinon le nom/la classe ou la carte scolaire, puis confirmer/refuser. Sur téléphone, un contexte HTTPS est nécessaire pour la caméra et la PWA ; le tunnel de test éventuel n'est pas un déploiement de production.
4. Parent : sélectionner un enfant, consulter les passages, anomalies, rectifications et notifications ; tester un identifiant d'enfant non rattaché via l'URL et via l'API. Les vues filtrent côté serveur.
5. Exécuter les sept scénarios imposés, dans [DEMONSTRATION.md](docs/DEMONSTRATION.md). Les tests unitaires/SQL ne remplacent pas ces preuves.

## Limites et livrables de restitution

- Les PR 50 à 57 ont chacune eu trois jobs CI verts et ont été fusionnées ; la PR 57 (run 46204623304) termine le lot de sécurisation F6. Consulter le statut du commit final dans [Actions](https://github.com/tedyclivel/badgeControle/actions). La recette Chromium automatisée a depuis réussi (PR 61) ; la caméra native BarcodeDetector n'est pas disponible partout, un lecteur externe est prévu. Aucun essai réel iOS/Android n'est attesté.
- Remise réelle des courriels, preuve institutionnelle de l'école, comportement après perte de stockage, rotation/usage à dix secondes, révocation d'un terminal isolé, contrôle complet des sessions et protections XSS/CSP restent à éprouver. Les notifications sont simulées. La synthèse standard fonctionne sans clé ; aucun appel payant réel ni quota de production attesté.
- La base est fictive et locale ; aucune exploitation de données de mineurs n'est autorisée sur la base de cette seule recette.
- Vidéo technique (maximum six minutes) : lien non fourni. Capsule de communication (60–90 secondes) : lien non fourni. Vérifier l'accessibilité des liens avant remise ; aucune soumission au recruteur ni extension de délai n'est attestée.

Documents principaux demandés : [README](README.md), [DECISIONS](DECISIONS.md), [JOURNAL-IA](JOURNAL-IA.md). Référentiels : [plan backend](docs/PLAN_BACKEND_PASSAGE.md), [plan frontend v1.1](docs/PLAN_FRONTEND_PASSAGE.md), [suivi frontend](docs/SUIVI_FRONTEND.md), [tests](docs/TESTING.md) et [architecture](docs/ARCHITECTURE.md).


## Correctif d’intégration locale

Plusieurs projets Supabase peuvent cohabiter. Vérifier `docker ps` et les ports réellement publiés ; adapter `supabase/config.jsonc` localement et `VITE_SUPABASE_URL` dans `apps/web/.env.local`. Le proxy Vite lit désormais cette URL ; il ne faut jamais pointer vers le projet voisin. Utiliser le port frontend 3000, autorisé par Auth, et l’URL Mailpit du projet Passage. Après une modification de la configuration Auth, redémarrer Passage (sans `db reset`) pour appliquer la confirmation e-mail. Ne jamais publier les clés secrètes.

Diagnostic local, sans modification des données métier (création/fermeture de sessions de test), après démarrage des Edge Functions :

```bash
node --env-file=apps/web/.env.local scripts/diagnostic-backend.mjs
```

Recettes d’écriture uniquement sur base fictive jetable : `PASSAGE_TEST_WRITE=1 PASSAGE_TEST_NO_API_KEY=1 node --env-file=apps/web/.env.local scripts/diagnostic-backend.mjs --write`, puis `PASSAGE_TEST_WRITE=1 PASSAGE_TEST_NO_API_KEY=1 node --env-file=apps/web/.env.local scripts/smoke-backend.mjs --template`. La recette HTTP utilise GoTrue, Mailpit et les fonctions réelles ; les JPEG artificiels testent uniquement transport/stockage et attestations simulées, jamais la comparaison humaine. Ces contrôles sont passés dans la CI de la PR 61. Caméra, coupure réseau physique, appel OpenAI réel et revue des captures restent à éprouver.


## Recette navigateur et planificateur réel

Le job Database inclut désormais la recette HTTP et Chromium sur données fictives (sept tailles/orientations, comptes, isolation parent, inscription via Mailpit après déconnexion, affichage du QR et fermeture). Il archive les captures à relire ; la recette HTTP attend aussi deux cycles réels de pg_cron et vérifie l'anomalie unique et le message simulé, sans RPC de déclenchement. `--write` modifie une base fictive et peut durer plusieurs minutes. `--auth` du script navigateur requiert `PASSAGE_TEST_WRITE=1`, l'URL API et la clé publique locales. Ne jamais exécuter sur une base réelle. Caméra physique, comparaison du visage, coupure réseau physique, tests sur téléphone et appel IA réel restent distincts. Consulter les résultats du commit livré.

## État vérifié au 29 novembre 2026

[CI PR 61](https://github.com/tedyclivel/badgeControle/actions/runs/46262513701) et [CI de main](https://github.com/tedyclivel/badgeControle/actions/runs/46262935501) : trois jobs verts, 245 assertions SQL et recette Chromium sur 42 configurations (six parcours, sept tailles/orientations). Auth/Mailpit, QR, cron autonome, contrôle manuel, isolation parent, reprise de vingt événements HTTP simulés, correction +2 h et synthèse sans clé ont été vérifiés sur données fictives. Révision de référence : `33a3e10579285d70280b8af93eacac3369bab540`. Les essais physiques et vidéos restent à produire. Voir [TESTING](docs/TESTING.md) pour la distinction entre preuve automatisée et terrain.

Les choix de conception et arbitrages du candidat, ainsi que l'assistance IA à l'implémentation, sont détaillés dans [DECISIONS](DECISIONS.md) et [JOURNAL-IA](JOURNAL-IA.md).


## État du lot de durcissement — PR 66

La [CI du commit d6edb5c](https://github.com/tedyclivel/badgeControle/actions/runs/46272941572) a réussi. Ce lot reste sur la branche de travail tant que la fusion n'est pas attestée. Il ajoute une CSP en mode preview (pas une garantie de configuration en production), la gestion HTTP 429 et un verrou de soumission, la conservation des lots non acquittés et des réponses inconnues, un contrôle de l'ordre des fenêtres SQL et des validations QR supplémentaires. Le décodeur logiciel de secours, la journalisation serveur des échecs Auth et la recette XSS exhaustive ne sont pas terminés. Les tests physiques et les deux vidéos ne sont pas attestés. Voir [préparation de restitution](docs/RESTITUTION.md).
