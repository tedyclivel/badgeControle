# Interface web Passage

Application React/TypeScript/Vite, PWA unique. Voir le [README principal](../../README.md) pour la configuration Supabase et les comptes fictifs.

## Démarrage

Depuis la racine : `npm ci`, `npm run dev -w apps/web`. Le proxy Vite local utilise le port Supabase 55321 ; renseigner la clé publique dans `apps/web/.env.local`. Ne jamais mettre de secret serveur dans une variable VITE_.

Pour ouvrir plusieurs sessions isolées, utilisez `npm run dev:responsable`, `npm run dev:agent`, `npm run dev:parent` et `npm run dev:eleve`. Ces commandes démarrent respectivement les ports 3000 à 3003.

## Routes

Accueil, connexion, inscription d'école, invitation, récupération de compte, badge élève ; espaces Responsable, Agent et Parent après contrôle serveur du rôle. L'élève dispose d'un accès restreint au badge. Les profils et données métier ne sont pas choisis par le client.

Les modules métier sont dans `src/features`, les règles pures dans `src/domaine` et la persistance locale dans `src/infrastructure`. La PWA permet la préparation et le contrôle provisoire hors ligne ; une connexion est nécessaire au contrôle manuel. Les portraits chiffrés ne constituent pas un coffre matériel. Aucun secret ni donnée technique ne doit être affiché aux rôles métiers.

## Qualité

```bash
npm run lint -w apps/web
npm run test -w apps/web
npm run build -w apps/web
```

Voir [plan frontend v1.1](../../docs/PLAN_FRONTEND_PASSAGE.md), [suivi](../../docs/SUIVI_FRONTEND.md) et [recette](../../docs/TESTING.md). Le build seul n'atteste pas les essais sur appareil ; les 42 configurations Chromium de la PR 61 sont passées en CI, les captures restent à relire et les tests physiques à réaliser.
