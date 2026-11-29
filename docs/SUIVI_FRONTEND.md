# Suivi frontend — plan directeur 1.1

État au 29 novembre 2026. Source : plan directeur validé, PR et résultats GitHub Actions observés. Ce document distingue code fusionné, recette automatisée et preuve réelle.

| Lot | Code et preuve CI | Validation terrain restante |
|---|---|---|
| F0 | PR 50 fusionnée, run 46202981725 | inscription/confirmation e-mail, invitation, oubli et sessions HTTP |
| F1 | PR 51 fusionnée, run 46203162246 | parcours Responsable de bout en bout, impressions, portraits, CSV et erreurs |
| F2 | PR 52 fusionnée, run 46203298046 | installation PWA, activation réelle, expiration et QR hors réseau |
| F3 | PR 53 fusionnée, run 46203612202 | caméra, 20 scans, coupure/reprise, +2 h, copie avant premier scan |
| F4 | PR 54–55 fusionnées, runs 46203695045 et 46203790104 | historique par enfant, multisélection, refus d'accès HTTP, responsive |
| F5 | synthèse et notifications raccordées via PR 51 | gabarit sans clé en HTTP et comparaison des chiffres |
| F6 | PR 56 fusionnée, run 46204031065 ; PR 57 fusionnée, run 46204623304 : reprise et sécurité | recette complète, focus/clavier, tailles et orientations, fermeture et reprise réelles |

Les runs cités ont chacun trois jobs verts. [PR 57](https://github.com/tedyclivel/badgeControle/pull/57) a également été fusionnée après trois jobs verts ; [Actions](https://github.com/tedyclivel/badgeControle/actions) donne l'état de la dernière révision. Un test SQL ou Vitest ne constitue pas un scan réel.

## Dix décisions et règles visuelles

D01 accueil unique, D02 navigation Responsable horizontale, D03 passages et non présence scolaire, D04 scan continu, D05 point explicite, D06 manuel en ligne, D07 fiche d'activation individuelle, D08 QR signés préchargés, D09 parent multi-écoles, D10 proposition PWA Agent/Élève : parcours implémentés. Livraison par e-mail facultative non attestée. Les bordures neutres, états métier et restrictions d'information sont intégrés au code ; vérifier les composants visibles, les erreurs, les états de focus et toutes tailles 320, 375, 768, 1024 et 1440 px. Le jugement professionnel sur la mise en page nécessite une recette visuelle.

## Limites

BarcodeDetector selon navigateur ; lecteur externe possible. Préchargement élève de douze fenêtres de cinq minutes : dépend du renouvellement et de l'horloge. Une photo valide présentée avant le premier scan exige la vigilance de l'agent. Les portraits sont chiffrés dans IndexedDB avec une clé de la même origine, sans protection matérielle. Une session ou révocation inconnue hors réseau ne peut pas être garantie immédiatement. Conservation des événements non acquittés, anciennes files isolées non migrées automatiquement. Le contrôle manuel nécessite le réseau. Aucune donnée réelle de mineur ; SMTP et vidéos non attestés. Le budget IA réel et une éventuelle recette OpenAI payante ne sont pas validés. Voir [DEMONSTRATION](DEMONSTRATION.md) et [TESTING](TESTING.md).
