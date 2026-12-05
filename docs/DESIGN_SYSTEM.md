# Design System Passage

Objectif : une direction artistique Schooling cohérente et des parcours accessibles,
adaptés au responsable, à l'agent, au parent et à l'élève. Cette politique de
conception n'est pas une déclaration de conformité WCAG.

## Fondations implémentées

Source unique : `apps/web/src/design-system/tokens.css`.
Inter Variable est chargée localement, sans dépendance à un service de polices.
Les quatre espaces et l'authentification adoptent progressivement ces tokens.
Les couleurs décoratives rose/jaune/bleu ne portent aucune signification de sécurité.
Les statuts utilisent des textes, icônes et couleurs sémantiques.

| Élément | Cible Passage |
| --- | --- |
| Corps et titres | 16 px, titres 20–24 px, chiffres 32 px |
| Texte dense | 14 px ; annotations/labels secondaires 12 px |
| Espacement | multiples de 4 px |
| Cartes et champs | rayons 12 px et 8 px |
| Cibles interactives | 24 px minimum hors exceptions ; 44 px visés sur mobile |
| Contraste texte courant | ≥ 4,5:1 |
| Contraste des contrôles | ≥ 3:1 lorsque requis |
| Focus | visible au clavier ; ne pas supprimer |
| Mise en page | 320 px CSS sans débordement global, sauf contenus intrinsèquement bidimensionnels |

Les valeurs de taille et d'espacement propres à Passage ne sont pas des tailles
typographiques obligatoires WCAG. Voir la [recommandation WCAG 2.2](https://www.w3.org/TR/WCAG22/),
notamment 1.4.3, 1.4.10, 1.4.11, 2.4.7, 2.4.11 et 2.5.8.

## Règles métier invariantes

- Une validation locale ne constitue pas une validation serveur.
- Un passage manquant ne prouve pas une absence scolaire.
- Les droits par rôle restent vérifiés côté serveur.
- Ne pas ajouter d'opération fictive pour compléter une maquette.
- Sur mobile : privilégier la lecture et les zones tactiles plutôt que le
  maintien artificiel de la grille desktop.

## Composants

`StatusBadge.tsx` est une primitive de présentation sans accès aux données.
La recherche et la pagination utilisent le registre commun du responsable.
Les composants existants sont migrés progressivement, sans nouveau framework
UI, sans remplacement des services Supabase. Les CSS historiques ne sont pas
encore intégralement consolidés ; éviter les nouvelles valeurs hors tokens
sans justification.

## Contrôles et recette

- Vitest : contrastes des paires de tokens réellement définies.
- Playwright : navigation, absence de débordement, captures et interactions.
- Axe-core 4.10.3 : audit Chromium des écrans de démonstration, via
  `PASSAGE_A11Y=1`, avec résultats JSON dans `PASSAGE_SCREENSHOTS`.
  Les violations automatiques sont **bloquantes** dans la recette Chromium,
  comme les erreurs d'exécution de l'audit. Les résultats incomplets exigent
  toujours une vérification humaine. La première baseline a identifié un QR
  sans texte alternatif ; la correction est soumise à la prochaine CI.
- Les captures sont des preuves de rendu, pas encore des snapshots de référence
  avec comparaison pixel à pixel. La validation humaine demeure requise.
- À compléter : validation humaine des quinze rubriques (captures automatisées étendues), zoom à 200 %, clavier et lecteur
  d'écran, contraste sur illustrations, états hors ligne sur appareils réels,
  Storybook ou catalogue équivalent si utile. Aucune conformité AA déclarée.

Toujours travailler sur une branche dédiée et ne fusionner qu'après revue de la
CI et des captures. Les données de test restent fictives.

## Densité confortable (révision)

La composition à trois zones du tableau de bord est réservée aux écrans de
1280 px et plus. Entre 701 et 1279 px, le calendrier et le registre disposent
de toute la largeur de l'espace de travail et les modules secondaires suivent.
Le défilement vertical est préférable à la compression de la typographie.
Les cartes visent 24 px de marge intérieure sur bureau, 16 px sur mobile
(20 px pour les KPI), 24 px entre sections sur bureau et 16 px sur mobile.
Les tests de géométrie vérifient cette nouvelle organisation plutôt que
la reproduction stricte de la miniature Schooling à 907 px.

## Refonte des interfaces secondaires

Le tableau de bord du responsable est gelé pour cette itération. Les styles
de ses quatorze rubriques secondaires sont isolés par `.rd-secondary`.
Chaque rubrique de gestion possède une introduction spécifique et, lorsque
le service existe, un raccourci vers son formulaire principal. Les formulaires
et leurs RPC existants sont conservés. Les registres partagent la recherche,
les filtres, la pagination et les statuts sémantiques. Les vues agent, parent,
élève et authentification reçoivent des ajustements propres à leurs usages.
La CI doit confirmer l'absence de régression avant fusion.

## Consultation et distribution des badges

Les registres secondaires permettent d'ouvrir les détails en cliquant sur
une ligne ou son premier champ au clavier. Les fiches générées sont présentées
dans un registre paginé (20 par page), avec une seule fiche visible à la fois
et l'impression de tout le lot. Les secrets restent en mémoire de la page,
pas dans le registre visible. Le PIN de 12 chiffres est l'unique code demandé à l'élève (les anciens PIN de 16 chiffres restent acceptés jusqu'à expiration). Les fiches
n'affichent plus de second secret, lien ni QR d'activation. Le PIN est
à usage unique, expire après 24 heures et le serveur applique une limite
globale persistante de 300 tentatives par minute. Les anciennes fiches non
utilisées sont invalidées ; les sessions déjà ouvertes restent valides.

### Registre des badges et récupération du PIN

Le registre distingue l'état du badge (actif, suspendu, perdu, révoqué)
de l'état d'activation. Une RPC réservée au responsable de l'établissement
retourne uniquement les états et dates ; aucun PIN, hash ou jeton de
session n'est envoyé. Le PIN est affiché dans le lot temporaire uniquement
après génération. Le responsable peut renouveler le PIN d'un badge actif
depuis ses détails après confirmation ; l'ancien PIN et l'accès précédent
sont invalidés sans créer de nouveau badge. Une actualisation du navigateur
efface les fiches temporaires, mais pas les badges ni leurs états.

Les fiches et badges sont désormais présentés dans un seul registre permanent.
Le lot temporaire n'ajoute aucune ligne séparée : il permet l'impression
groupée et affiche les PIN disponibles dans le détail du badge. Après un
rechargement, seuls les PIN disparaissent ; les badges et leur état restent.
