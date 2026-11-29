# Suivi de réalisation backend — 29 novembre 2026

Le plan directeur v1.0 est conservé à l'identique dans PLAN_BACKEND_PASSAGE.md. Ce suivi ne modifie pas les exigences ni ne remplace une preuve de recette.

| Lot | Changements intégrés (PR) | Reste à valider |
|---|---|---|
| L0 sécurité | 34 et 47 : permissions, validation, RLS et sessions | HTTP login/logout, XSS/CSP et audit exhaustif des secrets |
| L1 écoles | 36 et 45 : autonomie, classes, élèves, import et administration | légitimité institutionnelle, parcours SMTP et recette UI |
| L2 comptes | 37 et 46 : invitations, plusieurs parents/écoles, révocation des liens | remise sécurisée, envoi réel et contrôle de l'autorité légale |
| L3 badges | 38 : cycle de vie, annulation QR | contrôle visuel intégré, S3 avant première consommation à démontrer |
| L4 élève | 43 et 44 : activation groupée, accès dédié, manuel et préparation agent | canal de distribution, appareil et sécurité cache |
| L5 sync | 40 : référence horaire, empreinte, reprise, traces | contrat PWA adopté, tester coupure physique |
| L6 anomalies | 39 et 45 : fenêtres, exceptions, cron, résolution | exécution cron réelle, cas limites et concurrence |
| L7 notifications | 41 et 46 : plafond, rectifications, port simulé | worker HTTP, concurrence et recette interface |
| L8 IA | 42 : calcul par classe, sortie contrainte, journal, budget et cache | appel réel facultatif avec clé/tarifs/budget, runtime Edge |
| L9 recette | tests SQL/Deno, scripts de recette et documentation | CI finale à relever, exécution locale et sept scénarios filmés |

Les PR 34, 36–47 ont été fusionnées après observation des trois jobs verts. Le contrôle Edge type-check a été ajouté et validé sur PR 43. La recette HTTP ajoutée ensuite n'est pas déclarée exécutée. Le chantier backend a précédé les interfaces ; PR 50–57 raccordent et sécurisent ensuite le frontend.

## Sept scénarios officiels

| Scénario | Preuve disponible | État vidéo/terrain |
|---|---|---|
| S1 20 scans hors ligne | pgTAP 20 événements ; script HTTP proposé | à démontrer caméra + réseau |
| S2 interruption/reprise | pgTAP premier lot puis lot complet, exactement 20 | coupure réelle à démontrer |
| S3 photo depuis autre appareil | rejeu après consommation refusé | contrôle visuel humain intégré ; S3 physique non démontré |
| S4 absence automatique | tâche pg_cron enregistrée, fonction et rectification testées | observer la tâche sans ouvrir l'app |
| S5 +2 h | pgTAP référence et heure effective, heure douteuse REVIEW | terminal réel à tester |
| S6 IDOR | pgTAP parent A/B, écoles multiples, suppression de session | requête HTTP directe à démontrer |
| S7 sans clé | pgTAP rendu des faits, cache et repli ; Deno panne/sortie invalide | démarrage Edge sans clé à démontrer |

## Passation frontend (historique des tâches raccordées par F0–F6)

- Écrans Responsable : inscription, invitations, import CSV, référentiels, badges et activation, configuration, synthèse. Utiliser les contrats docs/ plutôt que des données fictives.
- Agent : préparer le terminal par API, remplacer l'import manuel de clé, isoler/cache par compte et école, conserver référence d'horloge, lots <=100, gestion EVENT_CONFLICT/CLOCK_UNRELIABLE, acquittement sélectif, scanner répétable et véritable test hors ligne. Recherche/contrôle manuel en ligne uniquement.
- Élève : activation, session et affichage du QR de son seul badge, expiration et révocation. Parent : associations multiples et messages, aucune fuite vers une autre famille.
- Ne pas implémenter une solution prétendument anti-photo avant décision explicite. Un QR porteur n'est pas une preuve de possession fraîche.

## Livraison et limites
Le sujet privilégie un travail partiel sûr et honnête. Ne pas déclarer le backend intégralement conforme tant que S3, recette runtime, audit indépendant et intégration restent ouverts. Le candidat doit comprendre le code et pouvoir le modifier ; préparer les deux vidéos demandées et les liens publics non répertoriés. Aucun hébergement de production ni SMS réel requis.

## Décision S3 validée
Le candidat a retenu le [contrôle visuel humain à scan unique](CONTROLE_VISUEL.md). Backend PR 49, confirmation et portrait versionné ; migration progressive pour les écoles existantes. Frontend raccordé dans PR 51/53/57 ; S3 reste non attesté tant que le test réel n'est pas exécuté.

## Raccordement final

PR 54 : projections parent minimales avec tests RLS ; PR 56 : expiration de session renvoyée par la préparation agent. PR 50 à 57 fusionnées après trois jobs verts chacune. Voir [suivi frontend](SUIVI_FRONTEND.md) pour les runs et les limites réelles. Le test de démonstration, les vidéos et la soumission ne sont pas attestés.
