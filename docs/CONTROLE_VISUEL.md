# Contrôle visuel — décision validée le 28 novembre 2026

Le candidat refuse une saisie de défi ou un second scan, afin de préserver le débit aux heures de pointe. Le responsable fournit une photo de référence directement dans Passage. L'agent scanne une fois, compare visuellement le visage au portrait, puis confirme ou refuse. Pas de reconnaissance faciale automatisée. En cas de doute, ne pas accepter ; contrôle manuel réservé à l'absence de téléphone, pas un contournement automatique d'un QR refusé.

## Contrats backend
- Responsable : enregistrer_photo_controle(student, JPEG base64), supprimer_photo_controle, activer_controle_visuel. Photo privée <=128 Kio, version UUID. Les octets JPEG sont bornés et leurs marqueurs vérifiés ; décodage/réencodage sûr de l'image et retrait des métadonnées sont traités dans l'interface d'import par décodage et réencodage JPEG (PR 51).
- Agent : lire_photos_controle(device, after, limit=25) retourne uniquement badge opaque, version et image, pour les élèves actifs de son école. Aucun nom ni classe dans ce lot. Cache temporaire isolé compte/école/terminal, suppression après session et renouvellement à chaque préparation en ligne ; cache AES-GCM avec clé Web Crypto non extractible conservée dans IndexedDB (PR 53). La clé et les données demeurent accessibles à un script malveillant dans la même origine. Pas de données réelles dans Git.
- Synchronisation : identiteConfirmee (booléen), versionPhoto (UUID). Refus si absence de confirmation, identité différente ou version indisponible/obsolète. Les refus explicites sont tracés sans consommer le QR. Reprise idempotente et signature toujours contrôlée par l'Edge.
- Migration : nouvelles écoles avec contrôle obligatoire ; anciennes écoles préexistantes en mode transitoire jusqu'à activation explicite après adaptation de l'agent. Aucune désactivation accessible au responsable.

## Limites
Une photo du QR reste cryptographiquement valide avant premier scan. La protection dépend d'une comparaison attentive par un agent honnête, ne garantit pas le refus en cas de ressemblance, collusion ou terminal compromis. Le scénario S3 ne sera validé qu'après démonstration réelle d'une présentation de photo par une autre personne et refus. L'absence de photographie de référence ne doit pas donner lieu à une acceptation automatique. Contrôles de débit, qualité du portrait, accès minimal, durée et chiffrement du cache et effacement doivent être validés avant utilisation de données réelles de mineurs. Aucune photo réelle ni biométrie automatisée dans le MVP.

## Interface Agent intégrée

Le QR est vérifié avant affichage du portrait ; la consommation locale est atomique uniquement après confirmation, et un refus est enregistré séparément. Aucun portrait disponible : aucun passage confirmé. La PR 57 ajoute la vérification du chargement effectif de l'image et les bornes de session côté client. Le résultat serveur reste l'autorité. Recette de S3 avec une autre personne et mesure du débit non attestées.
