# L7 — notifications et rectifications
L'outbox enregistre les alertes et rectifications distinctes, même lorsque le plafond est atteint. Destinataires : parents actifs actuellement rattachés ; une rectification vise uniquement les parents ayant effectivement reçu l'alerte initiale (statut `SIMULATED`). Lorsqu'une exception résout une anomalie de planning (`MISSING`, `OUTSIDE_WINDOW`, `UNEXPECTED_CHECKPOINT`), les alertes encore en attente/échec sont supprimées ; les parents déjà avertis reçoivent une rectification. Les anomalies de sécurité ne sont pas résolues par une exception. Plafond par élève et journée locale d'émission, réservation atomique par verrou, comptage PENDING/SIMULATED/FAILED ; chaque message individuel compte. SUPPRESSED ne compte pas et garde son motif. Aucun SMS réel.
Le responsable peut appeler l'Edge Function simuler_notifications avec {"limite":20}. Le fournisseur simulé ne contacte personne. Le port FournisseurNotification isole la livraison ; la réservation et la finalisation sont des RPC serveur, avec identifiant stable et bail de cinq minutes. Les destinataires révoqués sont exclus. Une intégration SMS réelle devra ajouter la résolution des coordonnées, le statut d'envoi et l'idempotence du fournisseur ; aucune livraison réelle n'est attestée. La vue parent_messages n'expose que les messages du parent encore autorisé.
Tests : deux parents, plafond, rectification, accès parent, retrait de lien, réservation et acquittement ; Deno fournisseur simulé/échec. L'Edge Function de simulation a été vérifiée avec Supabase local en CI PR 61 ; les essais approfondis de concurrence restent à tester.
## Raccordement frontend

PR 51 : configuration du plafond et lancement des notifications simulées par le Responsable, avec messages métier. PR 55 : le Parent consulte notifications et rectifications par enfant autorisé, avec pagination. L'Agent ne voit pas le contenu des notifications. Aucun SMS réel ni transport externe n'est déclaré livré ; vérifier les vues et le simulateur en HTTP.


## Verrouillage des exceptions

La création d'une absence justifiée prend le même verrou établissement/jour partagé et élève/jour exclusif que la détection des passages et des absences. Un jour férié prend le verrou établissement/jour exclusif, tandis que les détections ordinaires prennent ce verrou en mode partagé : les passages de plusieurs élèves restent parallélisables, mais aucun ne peut créer une anomalie de planning au milieu de la déclaration du jour férié. Une répétition idempotente de l'exception réconcilie également les anomalies de planning encore ouvertes. Les incidents de sécurité restent ouverts.

## Ordre des verrous de quota

La préparation d'une notification ne lit pas le planning : elle prend uniquement le verrou partagé établissement/jour et le verrou exclusif élève/jour pour réserver le plafond. Elle ne reprend pas le verrou de planning après le verrou journalier. L'anomalie est relue après l'acquisition des verrous afin qu'une notification en attente derrière une exception ne soit pas créée à partir d'un état devenu obsolète. Cette séparation évite l'inversion de verrous avec le remplacement transactionnel d'un itinéraire.
