# Contribution et conventions de développement

## Workflow Git

GitHub Flow est retenu : `main` contient la version intégrée de Passage et constitue la référence pour l'installation, la recette et la livraison. Les branches conservées correspondent aux principaux périmètres métier et documentaires. Leur tête peut être antérieure à `main` : elles ne sont pas des versions autonomes à déployer.

Avant de reprendre un chantier existant, récupérer les références distantes et vérifier que le répertoire de travail est propre :

```bash
git fetch --prune origin
git status
git switch main
git pull --ff-only origin main
git switch feat/auth
git merge --ff-only origin/feat/auth
git merge --ff-only main
```

Remplacer `feat/auth` par la branche correspondant au chantier. Si elle n'existe pas localement, utiliser `git switch --track origin/feat/auth` (avec le nom voulu). Si une fusion fast-forward échoue, examiner les divergences avant toute intégration ; ne pas écraser les commits locaux ou distants.

### Branches conservées

Ce tableau définit le rattachement des futurs travaux aux branches conservées, et non la liste exhaustive des contributions historiques de chacune. Les branches peuvent être en retard sur `main`.

| Branche | Périmètre |
|---|---|
| `main` | Version intégrée de l'application et référence de livraison |
| `feat/auth` | Authentification, sessions et gestion des accès par rôle |
| `feat/badges` | Gestion des badges, QR dynamiques et accès élève |
| `feat/offline-scan` | Contrôle des passages hors ligne, vérification d'identité, file locale et synchronisation |
| `feat/responsable-management` | Gestion des établissements, classes, élèves, utilisateurs et affectations |
| `feat/itineraries` | Itinéraires, points de contrôle, plages horaires, exceptions et anomalies |
| `feat/parent-history` | Espace parent, historique des passages et notifications |
| `feat/ai-summary-guardrails` | Synthèses IA, validation des réponses, contrôle des coûts et mode dégradé |
| `docs/project-design` | Architecture et conception technique |
| `docs/attribution-premiers-visuels` | Traçabilité des contributions graphiques |
| `docs/attribution-qr-dynamique` | Traçabilité de la conception du QR dynamique |
| `docs/contributions-et-recette` | Conventions de développement et validation |
| `docs/frontend-delivery` | Documentation et recette frontend |
| `docs/final-delivery` | Documentation finale et restitution |

La synchronisation et les notifications ont historiquement fait l'objet de branches distinctes. Les périmètres ci-dessus indiquent où reprendre ces travaux après synchronisation avec `main`, sans attribuer rétroactivement leurs contributions aux branches conservées.

Les autres branches de développement ont été nettoyées ; leurs contributions intégrées restent dans l'historique de `main` et des Pull Requests fusionnées. La CI reste définie dans `.github/workflows/ci.yml` : elle ne dépend pas de l'existence d'une branche `ci/*`.

Pour un correctif, réutiliser la branche correspondant au périmètre après l'avoir synchronisée avec `main`. Éviter de multiplier les branches et ne pas en créer de nouvelle sans nécessité et accord préalable. Ne jamais commiter directement sur `main`, ni forcer un push sur cette branche.

## Commits

Format : `type(scope): description`, en anglais, avec une intention précise. Exemples :

```text
chore(web): configure PWA foundation
feat(db): enforce unique passage events
test(sync): verify partial acknowledgments
fix(tests): use Deno standard assertions
docs: document security limitations
ci: configure GitHub Actions workflow
```

Un commit représente un changement réel et cohérent. Éviter les commits artificiels ou les messages vagues.

```bash
git status
git diff
git add <fichiers-concernes>
git diff --cached
git commit -m "type(scope): description"
git push -u origin HEAD
```

Créer une Pull Request vers `main`, relire les changements, vérifier les tests et fusionner en conservant un historique lisible. Après fusion, mettre à jour `main` et vérifier sa CI. Conserver les branches de référence listées ci-dessus ; ne supprimer une branche qu'après vérification de son intégration et accord sur le nettoyage. Ne pas réécrire l’historique pour masquer les étapes de développement.

## Qualité du code

- TypeScript strict, noms explicites en anglais, documentation en français.
- Domaine et cas d’utilisation indépendants de React, Supabase, Deno HTTP et IndexedDB ; dépendances injectées aux frontières.
- Controllers fins, validations aux entrées, invariants dans le métier, accès techniques dans les adaptateurs.
- Tests métier avec chaque fonctionnalité critique ; tests de base pour les contraintes et RLS.
- Éviter dépendances circulaires, `any` non justifié, duplication, abstraction sans besoin et logique métier dans les composants.

## Hygiène du dépôt

Ne jamais versionner `node_modules/`, `dist/`, `coverage/`, les caches Supabase, les secrets `.env` ni les clés privées. Versionner les fichiers d’exemple sans secrets, migrations, tests et lockfile npm. Une exclusion dans `.gitignore` ne retire pas un fichier déjà commité : vérifier l’index et, si nécessaire, nettoyer les commits non publiés avant le push. Un secret exposé doit être révoqué, même si l’historique est corrigé.

## Avant fusion

- Vérifier le périmètre du changement et la présence des tests pertinents.
- Vérifier les autorisations et les erreurs, notamment sur les données des mineurs.
- Vérifier les résultats GitHub Actions ; ne pas déclarer un test réussi sans exécution.
- Actualiser les décisions et le journal IA quand une proposition a été corrigée ou écartée.

## Règles frontend et livraison

Le plan [frontend v1.1](docs/PLAN_FRONTEND_PASSAGE.md) fixe les dix décisions et les exigences visuelles : bordures neutres, informations strictement utiles au rôle, responsive et refonte Agent/Parent. Vérifier les écrans, les droits serveur et les états d'erreur, pas seulement la compilation. Les événements non acquittés doivent survivre aux interruptions. Ne pas fusionner avant les trois jobs verts ; mettre à jour les documents concernés et distinguer test réellement exécuté, test prévu et preuve vidéo. La CI couvre notamment les tests SQL/RLS, frontend et Edge Functions, les recettes HTTP, les parcours Chromium/Firefox/WebKit, le build PWA et l'audit des dépendances. Les résultats s'interprètent à partir du run correspondant au commit évalué. Les essais physiques sur téléphone, l'appel réel au fournisseur IA et les vidéos ne sont pas attestés par ces tests automatisés.
