# Recette et scénarios de démonstration

**État :** code intégré et CI verte jusqu'à la PR 61. Les preuves automatisées SQL/HTTP/Chromium sont détaillées dans TESTING.md ; elles incluent le cron autonome, l'isolation parent et le repli sans clé. Les scénarios physiques et les deux vidéos ne sont pas attestés. Ce document reste un conducteur de démonstration.

## Préparation

Suivre [README](../README.md) : démarrer Supabase, reset local, renseigner la clé publique, générer la clé privée de démonstration hors Git, servir toutes les Edge Functions et démarrer Vite. Les données sont fictives. Utiliser des portraits synthétiques/adultes volontaires, jamais de vrais mineurs. Préparer au moins 20 badges distincts, activations individuelles et portraits ; vérifier les fenêtres de QR et horaires du jour. Sur téléphone, contexte HTTPS pour caméra/PWA. Le seed historique couvre notamment le 27 novembre 2026 ; créer des fenêtres pour la date réelle de recette. Ne pas modifier une base réelle.

Comptes locaux : responsable@demo.passage.test, agent@demo.passage.test, parent.a@demo.passage.test et parent.b@demo.passage.test ; mot de passe de démonstration Passage2026!.

## Sept scénarios du recruteur

| Scénario | Action et preuve attendue |
|---|---|
| S1 | Préparer Agent, couper réseau, scanner et confirmer 20 badges distincts ; constater 20 événements persistants puis exactement 20 passages acceptés après reconnexion. |
| S2 | Interrompre une synchronisation après insertion mais avant acquittement ; relancer le même lot et vérifier exactement 20 passages, aucun doublon, événements acquittés retirés. |
| S3 | Présenter à un autre agent/appareil une photographie du QR encore valide **avant le premier scan légitime** avec un autre visage ; comparer au portrait et refuser sans consommation. Montrer également le rejet du rejeu après consommation. Ne pas prétendre qu'une photo est cryptographiquement invalide. |
| S4 | Programmer une fenêtre courte, fermer les interfaces, attendre la clôture et observer l'anomalie unique créée par pg_cron sans action utilisateur ; montrer notification simulée. |
| S5 | Décaler l'horloge du terminal de deux heures, préparer/contrôler et transmettre ; comparer heure brute et heure effective/état de revue en données de test, sans exposer le diagnostic dans l'écran Agent. |
| S6 | Parent A consulte ses enfants puis tente une URL/lecture HTTP directe d'un enfant de B ; aucune donnée étrangère retournée. Montrer aussi B et l'isolation des établissements. |
| S7 | Servir l'Edge sans OPENAI_API_KEY ; demander une synthèse de classe/jour et montrer la source standard et l'égalité des chiffres avec les faits SQL ; aucun appel payant. |

S1/S2/S5/S6/S7 possèdent des preuves automatisées partielles ; S3 demande une vraie comparaison humaine et S4 une exécution chronométrée. Voir TESTING.md. Tester également 320/375/768/1024/1440 px, portrait/paysage, focus, formulaires, erreurs, PWA, absence de bordures colorées et données hors rôle.

## Conducteur vidéo technique — six minutes maximum

Préparer les comptes, fenêtres, appareils et coupures avant enregistrement. 0:00–0:25 : contexte et rôles ; 0:25–1:55 : S1/S2 ; 1:55–2:35 : S3 ; 2:35–3:10 : S4 (fenêtre préparée avant) ; 3:10–3:55 : S5 ; 3:55–4:35 : S6 ; 4:35–5:30 : S7 ; 5:30–6:00 : CI et limites. Utiliser des accélérations/coupes explicites si nécessaire, ne jamais fabriquer une preuve. Vérifier durée et accès du lien.

## Capsule de communication — 60 à 90 secondes

Titre « Passage — suivre les passages, même sans réseau ». Voix off : « Passage aide les établissements à suivre les passages d'élèves. Après préparation, l'agent scanne un badge et compare le portrait. L'événement reste dans la file si la connexion est coupée, puis est transmis sans doublon. Le responsable consulte les anomalies et une synthèse dont les chiffres viennent de la base ; chaque parent ne voit que ses enfants. » Ajouter des captures réelles, sous-titres incrustés, une transition et un écran final. Le candidat doit indiquer dans JOURNAL-IA les outils effectivement utilisés, pas des outils simplement envisagés.

## Liens de remise

Vidéo technique : non fournie. Capsule : non fournie. Vérifier les deux liens accessibles au recruteur avant soumission. Aucun envoi ou délai supplémentaire confirmé.


## Recette S1 avec un ordinateur et un téléphone

1. Conserver Supabase, les fonctions Edge et Vite actifs sur l'ordinateur ; utiliser une origine HTTPS accessible sur le téléphone pour la caméra. Ne pas couper le réseau du serveur.
2. Utiliser les élèves fictifs et générer 20 PIN distincts via le Responsable. Ouvrir 20 profils navigateur distincts (ou conteneurs isolés) sur `/badge`, saisir chaque PIN dans son propre contexte. Ne pas partager IndexedDB et ne pas contourner l'activation. Garder les pages élève connectées pour renouveler les QR toutes les dix secondes ; réactiver leur affichage avant le scan si un onglet est suspendu.
3. Préparer le service Agent sur le téléphone, activer le mode avion et vérifier que Wi-Fi et données mobiles sont coupés. Confirmer les vingt identités dans la période de validité du service, relever le compteur local et l'état initial en base.
4. Rétablir la connexion du téléphone, laisser synchroniser puis vérifier exactement vingt nouveaux passages acceptés pour les vingt élèves et le terminal de recette, sans doublon d'identifiant local. Relancer la transmission. Les autres passages préexistants ne font pas partie du décompte.
5. Pour filmer en continu avec Android, utiliser éventuellement OBS et scrcpy par USB (sans partage de connexion USB). L'enregistrement des écrans ne remplace pas la lecture réelle de la caméra.

S3 : le candidat retient la réduction du risque par QR de dix secondes, usage unique et vérification humaine, sans double séquence. Présenter une photographie expirée/consommée puis une photographie encore valide avec une identité différente. Le dernier refus relève de la décision humaine ; ne pas annoncer de refus cryptographique systématique avant consommation.
