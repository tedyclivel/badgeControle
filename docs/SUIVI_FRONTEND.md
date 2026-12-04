# Suivi frontend — plan directeur 1.1

État au 29 novembre 2026. Source : plan directeur validé, PR et résultats GitHub Actions observés. Ce document distingue code fusionné, recette automatisée et preuve réelle.

| Lot | Code et preuve CI | Validation terrain restante |
|---|---|---|
| F0 | PR 50 fusionnée, run 46202981725 | inscription/confirmation et sessions validées en CI ; oubli, remise réelle de l'invitation |
| F1 | PR 51 fusionnée, run 46203162246 | parcours Responsable de bout en bout, impressions, portraits, CSV et erreurs |
| F2 | PR 52 fusionnée, run 46203298046 | activation et fermeture QR validées dans Chromium ; installation PWA, expiration et QR hors réseau sur téléphone |
| F3 | PR 53 fusionnée, run 46203612202 | caméra, 20 scans, coupure/reprise, +2 h, copie avant premier scan |
| F4 | PR 54–55 fusionnées, runs 46203695045 et 46203790104 | refus d'accès HTTP et responsive validés en CI ; historique et multisélection à examiner sur appareil |
| F5 | synthèse et notifications raccordées via PR 51 | gabarit sans clé en HTTP validé ; comparaison visuelle des chiffres |
| F6 | PR 56 fusionnée, run 46204031065 ; PR 57 fusionnée, run 46204623304 : reprise et sécurité | sept tailles/orientations validées dans Chromium ; focus/clavier, fermeture et reprise sur appareil |

Les runs cités ont chacun trois jobs verts. [PR 57](https://github.com/tedyclivel/badgeControle/pull/57) a également été fusionnée après trois jobs verts ; [Actions](https://github.com/tedyclivel/badgeControle/actions) donne l'état de la dernière révision. Un test SQL ou Vitest ne constitue pas un scan réel.

## Contribution aux premières interfaces

Le candidat indique avoir écrit les premières versions visuelles des interfaces. ChatGPT a ensuite contribué à leur reprise, leur intégration aux services, leur sécurisation et leurs tests. Les fichiers ou commits précis des premières versions restent à identifier ; cette précision ne réattribue pas les modifications des PR recensées dans le journal IA.

## Dix décisions et règles visuelles

D01 accueil unique, D02 navigation Responsable horizontale, D03 passages et non présence scolaire, D04 scan continu, D05 point explicite, D06 manuel en ligne, D07 fiche d'activation individuelle, D08 QR signés préchargés, D09 parent multi-écoles, D10 proposition PWA Agent/Élève : parcours implémentés. Livraison par e-mail facultative non attestée. Les bordures neutres, états métier et restrictions d'information sont intégrés au code ; la recette automatisée a vérifié le débordement et les bordures fortement chromatiques sur sept configurations ; examiner les composants visibles, les erreurs et les états de focus. Le jugement professionnel sur la mise en page nécessite une recette visuelle.

## Limites

BarcodeDetector selon navigateur ; lecteur externe possible. Préchargement élève de 360 fenêtres de dix secondes (une heure), renouvelé lorsqu'il en reste 36 ; l'heure serveur corrige l'horloge du téléphone. Le portrait est facultatif : les identités minimales des seuls élèves sans portrait (nom/classe) sont chiffrées dans IndexedDB avec la clé du service, sans protection matérielle. Une photo valide présentée avant le premier scan exige la vigilance de l'agent. Une session ou révocation inconnue hors réseau ne peut pas être garantie immédiatement. Conservation des événements non acquittés, anciennes files isolées non migrées automatiquement. Le passage manuel d'un élève sans téléphone nécessite le réseau ; la vérification d'un QR sans portrait peut fonctionner hors ligne à partir du cache minimal. Aucune donnée réelle de mineur ; SMTP et vidéos non attestés. Le budget IA réel et une éventuelle recette OpenAI payante ne sont pas validés. Voir [DEMONSTRATION](DEMONSTRATION.md) et [TESTING](TESTING.md).

## Intégration PR 59–61

[CI PR 61](https://github.com/tedyclivel/badgeControle/actions/runs/46262513701) et [CI de main](https://github.com/tedyclivel/badgeControle/actions/runs/46262935501), commit `33a3e10579285d70280b8af93eacac3369bab540`. La PR 61 a corrigé le débordement du menu Responsable ; les 42 configurations Chromium sont passées, ainsi que les parcours Auth/Mailpit et QR. Les tests physiques, la lecture des captures et la validation de l'ergonomie par le candidat restent distincts. Voir [TESTING](TESTING.md).
