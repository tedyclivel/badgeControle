# Passage

Module de suivi des passages d’élèves par badge en réseau dégradé, avec synthèse assistée par IA. Test technique Afric’Éduc, sujet B. Ce dépôt est un MVP local à données fictives, pas une plateforme de production.

## État de réalisation

Le backend comprend l'inscription autonome d'un établissement, les référentiels et imports, les invitations des parents/agents, les liens multi-écoles par enfant, l'accès élève limité au badge, le contrôle manuel, les QR signés, la synchronisation transactionnelle, la détection planifiée, l'outbox et les synthèses IA. Les trois espaces React existants ont été conservés durant le chantier backend. Les nouvelles RPC et fonctions ne sont pas toutes reliées à ces écrans.

**Limite majeure : le QR tournant et à usage unique ne suffit pas à refuser une photographie présentée avant le premier scan. Le contrôle visuel humain est retenu et son backend est ajouté : portrait privé, comparaison et confirmation par l'agent. Le scénario S3 n'est pas validé sur appareil.** Les protections contre le rejeu, la révocation et l'isolation sont distinctes. Voir [suivi](docs/SUIVI_BACKEND.md) pour les preuves et éléments non terminés.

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
npx supabase start
npx supabase db reset
npx supabase status
node scripts/preparer-env-local.mjs
```

Attention : db reset efface la base locale. Ne jamais utiliser ces fixtures sur une base réelle. Le dernier script crée une clé ECDSA de démonstration dans supabase/functions/.env.local (ignoré par Git) sans l'afficher ni écraser une clé existante.

Copier apps/web/.env.example vers apps/web/.env.local. Remplacer les valeurs par l'URL et la clé **publique** exactes affichées par supabase status ; le port par défaut du fichier de configuration est 54321 mais l'état local fait foi. Ne jamais mettre la clé service_role ou une clé privée dans VITE_*.

Dans deux terminaux :

```bash
npx supabase functions serve --env-file supabase/functions/.env.local
npm run dev -w apps/web
```

Pour la synthèse sans clé, laisser OPENAI_API_KEY absente. Pour un appel réel (facultatif et payant), configurer la clé, OPENAI_MODEL, les deux tarifs réels USD par million de tokens et un budget par école/mois selon [SYNTHESE_IA_BACKEND.md](docs/SYNTHESE_IA_BACKEND.md). Sans prix/budget, le serveur n'appelle pas le modèle. L'exécution HTTP complète après ces modifications n'a pas encore été vérifiée par l'assistant.

## Comptes de test

Seed local : un responsable, un agent, deux parents, 75 élèves fictifs, classes et itinéraires de démonstration, deux points et plusieurs types d'anomalies. Les parents sont associés respectivement à deux et trois élèves. Mot de passe fictif commun : Passage2026! (uniquement dans la base de démonstration locale).

| Rôle | E-mail |
|---|---|
| Responsable | responsable@demo.passage.test |
| Agent | agent@demo.passage.test |
| Parent A | parent.a@demo.passage.test |
| Parent B | parent.b@demo.passage.test |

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

La recette modifie les fixtures locales : réinitialiser la base ou attendre une nouvelle fenêtre QR avant de la rejouer. Elle ne remplace ni les vrais scans, ni la preuve d'absence automatique sur horloge réelle, ni la vidéo. Voir [SUIVI_BACKEND.md](docs/SUIVI_BACKEND.md).

## Sécurité

- Supabase Auth : hachage prévu pour les mots de passe, huit caractères minimum, limitation de connexion par IP, confirmation d'adresse. Tester les messages d'erreur et le rate limit sur HTTP.
- JWT 15 minutes ; RLS et fonctions protégées vérifient la session Auth existante et sa durée maximale de 24 h. La déconnexion locale hors réseau ne garantit pas la révocation distante.
- Rôles côté serveur, RLS, clés étrangères composites, associations parent-enfant explicites et RPC à droits minimaux. Le client ne choisit pas son école ou son rôle.
- Validation d'entrées et requêtes paramétrées, transactions, journalisation sans secrets. React rend normalement les données textuelles comme texte ; le test XSS et la CSP restent à vérifier côté frontend.
- QR ECDSA opaque, cinq minutes, usage unique serveur, révocation et refus des anciens codes. **Anti-photographie avant premier usage non résolu.**
- Secrets uniquement dans l'environnement. Exemples sans valeurs réelles, contrôle heuristique des motifs dans l'historique Git ; ce n'est pas un audit exhaustif. Ne pas utiliser de données personnelles réelles.

## Mode dégradé

Préparation en ligne : clé publique, terminal, points, liste de révocations, référence d'horloge. Le backend accepte les événements distincts, rejoue sans doublons, corrige une heure avec référence autorisée et place l'heure douteuse en revue sans la compter comme présence. Une révocation inconnue hors ligne est arbitrée au serveur. La file PWA existante doit encore adopter le nouveau contrat, le découpage par lots et l'isolation par utilisateur/école/appareil. Le contrôle manuel est en ligne uniquement.

Les chiffres des synthèses viennent de la base, jamais du modèle. La sortie est limitée aux formulations autorisées ; une seule nouvelle tentative si invalide, sinon gabarit exact sans clé, en panne ou hors budget. Réservation, journal et cache. Pas d'envoi réel de SMS.

## Documentation

[Plan directeur validé](docs/PLAN_BACKEND_PASSAGE.md) · [Suivi et recette](docs/SUIVI_BACKEND.md) · [Décisions](DECISIONS.md) · [Journal IA](JOURNAL-IA.md) · [Sécurité](docs/SECURITY.md) · [Badges](docs/SECURITE_QR.md) · [Synchronisation](docs/SYNCHRONISATION_BACKEND.md) · [IA](docs/SYNTHESE_IA_BACKEND.md).

Les deux vidéos, les liens accessibles, le test complet sur téléphone et la restitution restent à réaliser ou à vérifier. Ne pas déclarer des preuves qui n'ont pas été exécutées.
