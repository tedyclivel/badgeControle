# Espace Responsable — état de la refonte

## Architecture et périmètre

La référence du 30 novembre 2026 guide la barre latérale, les surfaces claires,
les cartes pastel, le calendrier central et le panneau droit. Quinze rubriques
ont une URL indépendante sous `/responsable/*`. Le serveur conserve l'autorité
sur les rôles, la RLS et les opérations métier. Aucune migration ni fonction
backend n'est modifiée par cette refonte.

Les lectures sont dans `depot.ts` et `infrastructure/managementDirectory.ts`.
Les composants `RegistryTable`, `DetailDialog`, `StudentDetails`,
`OperationalCalendar`, `DashboardRail` et `PortraitInput` sont réutilisables.
Les formulaires existants sont répartis par rubrique dans `Gestion.tsx` ;
l'extraction complète de leurs opérations dans des cas d'usage typés reste à
faire. Il ne faut pas considérer ce composant historique comme entièrement
refactoré selon les couches cible.

## Couverture livrée

| Rubrique | Interfaces disponibles |
| --- | --- |
| Tableau de bord | Six indicateurs datés, calendrier jour/semaine, activité réelle, anneau des badges, graphiques, passages récents, accès rapides |
| Élèves | Registre, recherche nom/référence, filtres classe/état, pagination, fiche en cinq sections, inscription/modification, affectation collective, désactivation, historique des affectations, prévisualisation/import CSV |
| Classes | Registre des effectifs et badges actifs, création, renommage |
| Parents | Registre, enfants/classes associés, invitation et vérification d'autorité légale, retrait de rattachement |
| Agents | Registre actif/inactif, appareils associés, invitation, désactivation |
| Badges | Registre, sélection par classe/recherche, vérification de sélection, génération d'activations personnelles, impression individuelle/collective et copie de code, modification d'état, révocation d'accès, aperçu avant enregistrement du portrait, suppression |
| Passages | Recherche, filtres classe/période/point/validation/synchronisation/mode, pagination, panneau avec heures appareil/serveur/retenue et horloge |
| Points de contrôle | Registre, type, comptage des passages reçus, création |
| Terminaux | Registre avec agent, autorisation, date d'enregistrement ; enregistrement |
| Itinéraires | Étapes ordonnées, dates et jours, configuration, désactivation, vérification de chronologie |
| Exceptions | Registre, type, motif, date et périmètre ; déclaration |
| Anomalies | Registre filtrable, état, panneau avec fenêtre attendue et passage constaté ; aucune résolution manuelle ajoutée |
| Notifications | Consultation des 100 dernières, état et motif de non-envoi, simulation et plafond quotidien |
| Synthèses IA | Génération existante, origine, repli standard, historique consultable |
| Paramètres | Établissement, fuseau, contrôle visuel, plafond courant, profil, sécurité et déconnexion |

## Limites à ne pas masquer

- Historique lu sur les 32 derniers jours. Les filtres ne chargent pas encore
  d'archives antérieures. Les annuaires complémentaires et rattachements sont
  bornés à 1 000 lignes ; ce n'est pas une pagination serveur exhaustive.
- Pas de projection Responsable autorisée pour consulter les portraits déjà
  enregistrés et leur disponibilité. Les compteurs de portraits et le niveau
  global de préparation ne sont donc pas présentés. Une évolution backend
  séparée serait nécessaire.
- L'activité récente ne couvre que passages et anomalies ; aucun journal
  complet d'attribution, suspension, invitation ou notification n'est inventé.
- La fiche élève n'intègre pas encore les parents, portraits, notifications et
  historique d'affectation en onglets. Les opérations disponibles restent dans
  leurs rubriques et formulaires respectifs.
- Le détail passage n'affiche pas encore le nom du terminal et de l'agent ;
  les identifiants internes ne sont jamais utilisés comme substitut visible.
- Les formulaires partagent un panneau modal, avec états de chargement et
  messages à l'intérieur du formulaire. Les confirmations sensibles utilisent
  le dialogue natif. La sélection multiple s'effectue dans un composant dédié
  aux formulaires, avec filtre de classe, recherche et liste de vérification ;
  elle n'est pas encore intégrée au registre principal des élèves.
- Les tableaux larges défilent dans leur propre zone sur smartphone. Les
  informations ne sont pas supprimées pour simuler un tableau plus petit.

## Validation

Tests unitaires web, lint et build exécutés. Les cinq avertissements de lint
préexistants concernent les espaces Agent, Parent et Élève ; le build conserve
son avertissement de taille des bundles.

Recette locale Chromium sur le seed fictif : quinze pages aux largeurs 320,
390, 768, 1280 et 1440 px, sans débordement horizontal global ni erreur
JavaScript. Menu mobile et panneaux Élève/Passage/Anomalie vérifiés, fermeture
avec Échap. Les captures sont locales, hors dépôt.

Reproduction après installation de Playwright conformément à `TESTING.md` :

```sh
PASSAGE_PLAYWRIGHT_DIR=/chemin/vers/playwright node scripts/recette-responsable.mjs
```

Cette recette est en lecture seule. Elle ne rejoue pas les scénarios de vingt
scans hors ligne, d'interruption de synchronisation, de refus d'identité, de
cloisonnement parental ou de génération sans clé IA. Les contrats de ces
parcours sont conservés, mais leur validation complète ne doit pas être
déduite des captures ou des tests unitaires frontend.

La publication GitHub est bloquée localement par `Permission denied
(publickey)` lors du fetch SSH. Aucune PR, validation CI distante ou fusion
n'est attestée à ce stade.
