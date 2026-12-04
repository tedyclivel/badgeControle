# Codes QR dynamiques et signés

La charge QR version 1 contient uniquement des identifiants opaques du QR, du badge et de l'école, un numéro de séquence et les bornes de validité. Elle est signée côté serveur en ECDSA P-256/SHA-256 ; la clé privée reste dans l'environnement Edge et l'agent ne reçoit que la clé publique de son établissement.

## Fenêtre et fonctionnement dégradé

- Une séquence correspond à une fenêtre exacte de **10 secondes** : `sequence_number = floor(epoch / 10)`.
- Le badge Élève précharge au plus **360 fenêtres**, soit une heure de fonctionnement hors ligne. Il renouvelle le lot lorsqu'il reste 36 fenêtres (six minutes). L'heure serveur renvoyée avec le lot permet de corriger l'horloge du téléphone pour choisir le QR courant.
- Le serveur contrôle la signature, l'école, le badge, les bornes, la séquence et l'état du badge. La synchronisation consomme le QR en transaction ; un même code ne peut produire qu'une acceptation.
- Le lot d'une heure représente jusqu'à 360 lignes QR préparées par badge actif et par renouvellement. La charge réelle, la croissance de qr_codes et la rétention des fenêtres expirées doivent être mesurées avec un volume représentatif avant un déploiement à grande échelle.
- Le PIN d'activation individuel est à usage unique. Il active une session de badge ; il n'est pas redemandé à chaque passage.
- Les anciennes fenêtres préparées de cinq minutes sont annulées lors de la migration. Un ancien client doit actualiser ses codes avant le scan.

## Vérification de l'identité : portrait facultatif

Le portrait n'est pas obligatoire. Le contrôle d'identité, lui, reste obligatoire avant la consommation locale.

- **Portrait disponible :** l'agent compare la personne présente au portrait privé. La version du portrait est envoyée au serveur ; une version absente ou obsolète est refusée.
- **Aucun portrait :** l'agent vérifie le nom et la classe, puis demande une carte scolaire ou s'appuie sur sa connaissance directe de l'élève. Il confirme explicitement la méthode `MANUEL`. Le serveur n'accepte cette méthode que si aucun portrait n'est enregistré pour cet élève au moment de la synchronisation.
- **Hors ligne :** le terminal ne précharge que le nom et la classe des élèves sans portrait, jamais les fiches complètes, coordonnées ni données parentales. Si aucun portrait n'existe dans l'école, cette liste minimale peut couvrir tous les élèves actifs, mais elle ne contient que deux champs (nom et classe). Ces données sont chiffrées AES-GCM dans IndexedDB avec la clé non extractible du service et effacées à sa clôture/expiration. Si l'identité ne peut pas être vérifiée, l'agent refuse.

Aucun nom, classe, portrait ou renseignement parental n'est inclus dans le QR. Aucun traitement biométrique ni reconnaissance faciale automatisée n'est effectué.

## Limite anti-photographie à déclarer

Une capture d'écran prise pendant la fenêtre de dix secondes reste techniquement présentable jusqu'à son expiration ou sa première consommation. La courte durée réduit fortement le temps d'exposition ; la signature empêche la fabrication d'un QR ; l'usage unique empêche sa seconde acceptation. La première présentation d'une capture reste un risque si l'agent ne vérifie pas l'identité. C'est pourquoi l'agent compare le portrait lorsqu'il existe, ou vérifie nom/classe/carte scolaire lorsqu'il n'existe pas. Ne pas présenter la rotation seule comme une preuve cryptographique de possession de l'appareil.

Deux terminaux totalement isolés peuvent encore accepter provisoirement le même QR avant synchronisation ; le serveur arbitre ensuite. Le scénario S3 doit être démontré en présentant une photo depuis un autre appareil, avec et sans portrait, et en montrant le refus lorsque l'identité ne correspond pas. Voir [contrôle d'identité](CONTROLE_VISUEL.md), [cycle des badges](CYCLE_BADGES.md) et [décisions](../DECISIONS.md).
