# Activation du badge Élève

Le responsable appelle `generer_activations_badges(p_eleves,p_reemission=false)`, lot de 1 à 100 élèves actifs de sa seule école. Création d'un badge si absent et réémission explicite si demandée. La fiche contient une capacité aléatoire de 256 bits et un PIN à usage unique. Le PIN seul ne permet jamais l'activation ; cinq erreurs bloquent la fiche. Aucun secret d'activation dans une URL. Remise sécurisée directement à l'élève, sans parent. La fiche expire sous 24 h ; une nouvelle distribution invalide l'accès précédent.

L'élève appelle l'Edge Function `badge_eleve` (client Supabase public, aucun compte scolaire supplémentaire requis) :
- `ACTIVER` : PIN individuel, utilisable une seule fois ; renvoie un jeton de session (30 jours).
- `BADGE` : `{action:"BADGE", token:sessionToken, quantite:360}` renvoie au plus 360 QR signés de dix secondes, soit une heure de réserve hors ligne, ainsi que l'heure serveur.
- `FERMER` : révoque la session. Le responsable peut aussi révoquer l'accès.

Le serveur ne reçoit pas de badge_id choisi par le client. Sessions et codes sont protégés par les contrôles serveur ; aucune PII n'est renvoyée dans le QR. Le code est signé ECDSA P-256, opaque et à usage unique. L'application utilise l'heure serveur corrigée pour afficher le code courant et renouvelle le lot lorsqu'il reste 36 fenêtres.

La photo de référence est facultative. Si elle existe, l'agent la compare ; sinon il vérifie le nom/la classe ou une carte scolaire. En mode hors ligne, seul le nom et la classe des élèves sans portrait sont préchargés, chiffrés dans le stockage local du service. L'absence de portrait n'autorise jamais un passage automatique : l'agent doit attester l'identité. Voir [contrôle d'identité](CONTROLE_VISUEL.md) et [sécurité QR](SECURITE_QR.md).

Limites : une capture d'écran d'un QR courant peut être présentée avant son expiration ou sa première consommation ; le contrôle humain reste nécessaire. La révocation distante n'est pas instantanée sur un terminal isolé. Les essais QR sur téléphone, la présentation d'une capture depuis un autre appareil et les vidéos restent à produire.
