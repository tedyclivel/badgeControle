# Contrôle d'identité par l'agent — portrait facultatif

Le contrôle d'identité est obligatoire ; la photographie de référence est facultative. Le responsable peut enregistrer un portrait pour un élève, mais l'absence de photographie ne bloque ni l'activation ni l'utilisation du badge.

## Parcours Agent

1. Le terminal vérifie localement la signature ECDSA, l'école, la séquence, la fenêtre de dix secondes, la référence d'horloge et les révocations connues.
2. Si un portrait est disponible, l'agent le compare à l'élève présent et confirme ou refuse.
3. Si aucun portrait n'existe, l'agent vérifie le nom et la classe, demande la carte scolaire ou s'appuie sur sa connaissance directe de l'élève, puis confirme explicitement l'identité par la méthode MANUEL.
4. En cas de doute, l'agent refuse. Aucun passage n'est accepté automatiquement.

Le QR est vérifié à l'instant du scan. La vérification humaine peut être terminée dans les 30 secondes qui suivent ; au-delà, l'agent doit rescanner un QR courant. Le temps de scan original, et non le temps de confirmation, est transmis au serveur.

## Données et fonctions

- Responsable : `enregistrer_photo_controle` et `supprimer_photo_controle`. Portrait JPEG privé, versionné ; aucune obligation de fournir une photo pour chaque élève.
- Agent avec portrait : `lire_photos_controle(device, after, limit=25)` renvoie uniquement le badge opaque, la version et l'image des élèves actifs. Cache temporaire AES-GCM, isolé par agent/école/terminal.
- Agent sans portrait, en ligne : `lire_identite_badge_controle(device, badge)` renvoie le nom, la classe et l'indicateur de présence d'un portrait pour le seul badge scanné.
- Agent sans portrait, hors ligne : `lire_identites_sans_portrait_controle` précharge uniquement les noms/classes des élèves actifs sans photo, paginés par 25. Ils sont chiffrés AES-GCM avec la clé Web Crypto non extractible du service. Aucun dossier complet, coordonnée ni donnée parentale n'est mis en cache. Si l'école ne possède aucun portrait, la liste minimale peut couvrir tous les élèves actifs, mais elle ne contient que le nom et la classe. Les portraits et identités minimales sont effacés à la clôture ou à l'expiration du service.
- Synchronisation : le champ `methodeVerification` vaut PHOTO ou MANUEL. Le serveur inscrit cette méthode dans `visual_control_events`. PHOTO exige la version courante ; MANUEL exige l'absence de photo dans la base au moment de la synchronisation. Une photo ajoutée depuis la préparation entraîne donc un refus et demande une nouvelle préparation.

La clé IndexedDB ne protège pas contre un script exécuté dans la même origine ni contre un appareil compromis. Aucune biométrie automatisée n'est utilisée.

## Limite et recette S3

Une capture d'un QR courant peut être présentée avant le premier usage. La fenêtre de dix secondes, la signature et la consommation unique réduisent le risque mais ne prouvent pas la possession de l'appareil. Le contrôle humain est donc déterminant : avec photo, comparaison du visage ; sans photo, vérification du nom/classe et d'une carte scolaire ou connaissance directe. Si l'agent ne peut pas vérifier, il refuse.

La recette physique doit présenter une capture depuis un autre appareil, avant le scan légitime, dans les deux cas (portrait disponible et absent). Elle doit démontrer que l'identité est refusée quand elle ne correspond pas. Une capture du même QR présentée après consommation doit également être rejetée. Les essais physiques ne sont pas considérés comme réussis avant leur exécution documentée.
