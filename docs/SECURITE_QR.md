# Codes QR dynamiques et signés

La charge version 1 contient uniquement des identifiants opaques du QR, badge et école, numéro de séquence et bornes de validité. ECDSA P-256/SHA-256, signature Base64URL ; clé privée CLE_PRIVEE_QR_JWK uniquement dans l'environnement Edge. La clé publique peut être téléchargée par l'agent autorisé via preparer_terminal. Génération alignée sur dix secondes, séquence unique par badge. Responsable autorisé : 1–288 fenêtres ; accès élève dédié : 1–12 fenêtres. Aucun nom, classe ou donnée parentale dans le QR.

La base impose la même fenêtre de dix secondes à la génération et à l'acceptation serveur (`valid_until = valid_from + 10 seconds`). Une fenêtre différente est rejetée comme `QR_EXPIRED`, y compris dans le contrôle visuel et le rejeu local. En mode hors ligne, l'heure effective du scan doit appartenir à cette fenêtre ; la synchronisation peut donc intervenir plus tard sans prolonger la validité du QR. La confirmation visuelle peut également intervenir après ces dix secondes : elle confirme le scan déjà validé et conserve son horodatage initial, sans autoriser un nouveau scan d'un QR expiré.

Le premier contrôle accepté consomme le QR en transaction. Une tentative identique est acquittée sans duplication ; une nouvelle tentative du même QR est rejetée et tracée. Suspension, perte, révocation ou remplacement annulent les QR préparés ; le serveur refuse les anciens codes. Un QR consommé ou annulé ne renaît pas dans le même créneau. Les révocations hors ligne ne sont pas connues instantanément.

**Limite critique S3 : une photographie prise avant le premier contrôle peut être présentée en premier. La rotation, la signature serveur et l'usage unique ne constituent pas une preuve de possession de l'appareil.** Deux terminaux isolés peuvent accepter provisoirement le même QR. Ne pas présenter le refus du rejeu après consommation comme une protection anti-photographie complète. La comparaison humaine est faite avec le portrait lorsqu'il existe ; en l'absence de portrait, l'agent vérifie explicitement le nom et la classe avec les informations scolaires. Aucun traitement biométrique. Voir DECISIONS.md et CYCLE_BADGES.md.

Décision validée : [contrôle visuel humain à scan unique](CONTROLE_VISUEL.md). Confirmation obligatoire après activation de l'école ; aucun traitement biométrique. PR 51/53 : portrait importé et contrôle visuel en un scan, consommation locale après confirmation ; PR 57 : confirmation bloquée si portrait non chargé. Démonstration S3 encore nécessaire.


## Fermeture et nouvelle activation

L'écriture et la lecture du lot signé sont désormais atomiques sous verrou du badge. L'accès élève est revérifié dans la même transaction. La fermeture révoque son jeton et annule les QR encore préparés ; un ancien jeton ne peut pas fermer une nouvelle session. Un code annulé reste dans l'historique mais ne bloque plus un nouveau code pour le même créneau ; un code consommé reste unique par badge et créneau. Les appareils isolés peuvent encore afficher des confirmations provisoires avant d'apprendre une révocation : le serveur arbitre à la reprise. Aucun contrôle humain réel n'est attesté par les fixtures.


Décision du candidat du 5 décembre : conserver ce QR dynamique à scan unique, sans double séquence, Bluetooth, NFC ni preuve interactive. Le risque résiduel avant première consommation est accepté pour privilégier le débit. Cela ne change pas les exigences originales de S3 et ne constitue pas une preuve de refus automatique d'une photographie. L'écran élève écarte désormais les créneaux incohérents ou anciens du cache.
