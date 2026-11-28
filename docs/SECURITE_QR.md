# Codes QR dynamiques et signés

La charge version 1 contient uniquement des identifiants opaques du QR, badge et école, numéro de séquence et bornes de validité. ECDSA P-256/SHA-256, signature Base64URL ; clé privée CLE_PRIVEE_QR_JWK uniquement dans l'environnement Edge. La clé publique peut être téléchargée par l'agent autorisé via preparer_terminal. Génération alignée sur cinq minutes, séquence unique par badge. Responsable autorisé : 1–288 fenêtres ; accès élève dédié : 1–12 fenêtres. Aucun nom, classe ou donnée parentale dans le QR.

Le premier contrôle accepté consomme le QR en transaction. Une tentative identique est acquittée sans duplication ; une nouvelle tentative du même QR est rejetée et tracée. Suspension, perte, révocation ou remplacement annulent les QR préparés ; le serveur refuse les anciens codes. Un QR consommé ou annulé ne renaît pas dans le même créneau. Les révocations hors ligne ne sont pas connues instantanément.

**Limite critique S3 : une photographie prise avant le premier contrôle peut être présentée en premier. La rotation, la signature serveur et l'usage unique ne constituent pas une preuve de possession de l'appareil.** Deux terminaux isolés peuvent accepter provisoirement le même QR. Ne pas présenter le refus du rejeu après consommation comme une protection anti-photographie complète. Le protocole de défi-réponse ou une vérification indépendante de l'identité doit être décidé et démontré. Voir DECISIONS.md et CYCLE_BADGES.md.

Décision validée : [contrôle visuel humain à scan unique](CONTROLE_VISUEL.md). Confirmation obligatoire après activation de l'école ; aucun traitement biométrique. Démonstration S3 encore nécessaire.
