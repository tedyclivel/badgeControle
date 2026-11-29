# Suivi de réalisation backend — 29 novembre 2026

Le plan directeur v1.0 est conservé à l'identique dans PLAN_BACKEND_PASSAGE.md. Ce suivi ne modifie pas les exigences ni ne remplace une preuve de recette.

| Lot | Changements intégrés (PR) | Reste à valider |
|---|---|---|
| L0 sécurité | 34 et 47 : permissions, validation, RLS et sessions | HTTP login/logout validés en CI ; XSS/CSP et audit exhaustif des secrets |
| L1 écoles | 36 et 45 : autonomie, classes, élèves, import et administration | légitimité institutionnelle, envoi SMTP réel et recette UI approfondie |
| L2 comptes | 37 et 46 : invitations, plusieurs parents/écoles, révocation des liens | remise sécurisée, envoi réel et contrôle de l'autorité légale |
| L3 badges | 38 : cycle de vie, annulation QR | contrôle visuel intégré, S3 avant première consommation à démontrer |
| L4 élève | 43 et 44 : activation groupée, accès dédié, manuel et préparation agent | canal de distribution, appareil et sécurité cache |
| L5 sync | 40 : référence horaire, empreinte, reprise, traces | contrat PWA adopté, tester coupure physique |
| L6 anomalies | 39 et 45 : fenêtres, exceptions, cron, résolution | cron autonome validé en CI ; cas limites et concurrence |
| L7 notifications | 41 et 46 : plafond, rectifications, port simulé | worker HTTP simulé validé ; concurrence et recette interface |
| L8 IA | 42 : calcul par classe, sortie contrainte, journal, budget et cache | runtime Edge sans clé validé ; appel réel facultatif avec clé/tarifs/budget |
| L9 recette | tests SQL/Deno, scripts de recette et documentation | CI finale verte ; exécution sur poste candidat et scénarios filmés |

Les PR 34, 36–47 ont été fusionnées après observation des trois jobs verts. Le contrôle Edge type-check a été ajouté et validé sur PR 43. La recette HTTP ajoutée ensuite a réussi en CI (PR 61). Le chantier backend a précédé les interfaces ; PR 50–57 raccordent et sécurisent ensuite le frontend.

## Sept scénarios officiels

| Scénario | Preuve disponible | État vidéo/terrain |
|---|---|---|
| S1 20 scans hors ligne | pgTAP et 20 événements HTTP simulés | à démontrer caméra + réseau |
| S2 interruption/reprise | pgTAP et HTTP simulé, reprise sans doublon | coupure réelle à démontrer |
| S3 photo depuis autre appareil | rejeu après consommation refusé | contrôle visuel humain intégré ; S3 physique non démontré |
| S4 absence automatique | deux cycles pg_cron autonomes, anomalie unique et notification simulée en CI | filmer la démonstration |
| S5 +2 h | pgTAP et HTTP +2 h, heure douteuse REVIEW en SQL | terminal réel à tester |
| S6 IDOR | pgTAP parent A/B, écoles multiples, suppression de session | requête HTTP directe validée en CI ; démonstration restante |
| S7 sans clé | pgTAP rendu des faits, cache et repli ; Deno panne/sortie invalide | Edge sans clé validé en CI ; démonstration restante |

## Passation frontend (historique des tâches raccordées par F0–F6)

- Écrans Responsable : inscription, invitations, import CSV, référentiels, badges et activation, configuration, synthèse. Utiliser les contrats docs/ plutôt que des données fictives.
- Agent : préparer le terminal par API, remplacer l'import manuel de clé, isoler/cache par compte et école, conserver référence d'horloge, lots <=100, gestion EVENT_CONFLICT/CLOCK_UNRELIABLE, acquittement sélectif, scanner répétable et véritable test hors ligne. Recherche/contrôle manuel en ligne uniquement.
- Élève : activation, session et affichage du QR de son seul badge, expiration et révocation. Parent : associations multiples et messages, aucune fuite vers une autre famille.
- Ne pas implémenter une solution prétendument anti-photo avant décision explicite. Un QR porteur n'est pas une preuve de possession fraîche.

## Livraison et limites
Le sujet privilégie un travail partiel sûr et honnête. Ne pas déclarer le backend intégralement conforme tant que S3 physique, recette sur appareil et audit indépendant restent ouverts. Le candidat doit comprendre le code et pouvoir le modifier ; préparer les deux vidéos demandées et les liens publics non répertoriés. Aucun hébergement de production ni SMS réel requis.

## Décision S3 validée
Le candidat a retenu le [contrôle visuel humain à scan unique](CONTROLE_VISUEL.md). Backend PR 49, confirmation et portrait versionné ; migration progressive pour les écoles existantes. Frontend raccordé dans PR 51/53/57 ; S3 reste non attesté tant que le test réel n'est pas exécuté.

## Raccordement final

PR 54 : projections parent minimales avec tests RLS ; PR 56 : expiration de session renvoyée par la préparation agent. PR 50 à 57 fusionnées après trois jobs verts chacune. Voir [suivi frontend](SUIVI_FRONTEND.md) pour les runs et les limites réelles. Le test de démonstration, les vidéos et la soumission ne sont pas attestés.

## Référence de validation actualisée

[CI PR 61](https://github.com/tedyclivel/badgeControle/actions/runs/46262513701) et [CI de main](https://github.com/tedyclivel/badgeControle/actions/runs/46262935501), commit `33a3e10579285d70280b8af93eacac3369bab540`. Les résultats automatisés sont détaillés dans [TESTING](TESTING.md) ; ils ne certifient pas les manipulations physiques.
