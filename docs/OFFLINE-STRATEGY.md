# Stratégie hors ligne et synchronisation

Statut : backend et écran Agent intégrés, PR 53/56/57 fusionnées après CI verte. Les scénarios sur appareil ne sont pas attestés.

## Préparation en ligne

Après authentification, l'agent choisit explicitement le terminal et le point de contrôle. `preparer_terminal` renvoie la clé publique, la référence d'horloge (écart, identifiant, validité), les points autorisés, la liste de révocations et son indicateur de complétude, ainsi que l'expiration de la session. Le service local expire au plus tôt entre référence (12 h) et session. Une préparation incomplète n'autorise pas de scan. Les portraits minimaux sont paginés par 25 ; le cache AES-GCM est isolé par agent/école/terminal. La clé non extractible conservée dans IndexedDB ne constitue pas un coffre matériel. Aucune réponse privée générique ne doit être mise en cache par le Service Worker.

## Scan continu

```mermaid
sequenceDiagram
  participant E as Badge élève
  participant A as Agent
  participant Q as IndexedDB
  participant S as Serveur
  E->>A: QR opaque signé (fenêtre de 10 s)
  A->>A: Vérifier signature, école, validité, révocation connue
  A->>A: Afficher portrait ou identité, confirmer/refuser
  alt Identité confirmée
    A->>Q: Transaction consommation locale et événement
    Q-->>A: Confirmation provisoire
  else Refus
    A->>Q: Tentative distincte sans consommation
  end
  A->>S: Lot jusqu'à 100 événements quand réseau disponible
  S-->>A: Résultat durable par événement
  A->>Q: Retirer les seuls acquittements positifs
```

Le candidat a écarté le défi interactif pour préserver le débit. La photographie reste valide avant première utilisation : seule une comparaison attentive peut empêcher l'usurpation dans ce cas. Pas de reconnaissance faciale. Portrait présent mais illisible : pas de confirmation ; si aucun portrait n’est enregistré, contrôle nom/classe par l’agent. Un QR consommé n'est pas régénéré dans le même créneau. Le badge élève précharge jusqu'à 12 fenêtres de 10 secondes (environ deux minutes) et renouvelle le lot dès qu'il approche de l'épuisement en ligne ; ce n'est pas une promesse d'autonomie journalière. Le terminal Agent conserve un répertoire d'identité minimal chiffré (nom, classe, portrait facultatif) pour permettre le contrôle humain hors ligne. Sans portrait, l'agent vérifie nom et classe ; aucun passage n'est auto-confirmé. Contrôle manuel réservé à l'absence de téléphone, en ligne uniquement.

## File et reprise

La base Dexie est isolée par agent/école/terminal. L'événement conserve son UUID local, identifiants opaques, heure brute, référence d'horloge, preuve signée, confirmation/version du portrait. La consommation et l'ajout à la file sont atomiques ; un échec de stockage n'est pas un succès. La file contient les états EN_ATTENTE et REJETE. Les refus sont conservés distinctement ; une réponse ACCEPTED ou ALREADY_SYNCED permet de retirer l'événement. Après interruption, envoyer exactement les mêmes événements, en lots de 100. Le serveur vérifie droits, empreinte canonique et unicités transactionnelles. Un même UUID modifié est un conflit. Le frontend déclenche la synchronisation à la reprise, périodiquement lorsqu'il est ouvert et à la demande ; Web Locks quand disponible. Pas de garantie navigateur fermé. Les anciennes files ne sont pas migrées automatiquement. Ne pas effacer IndexedDB avant transmission.

## Temps, sessions et révocations

Le serveur estime l'écart d'une horloge déclarée par un échange en ligne ; le client utilise l'heure corrigée et transmet l'identifiant de référence. L'heure brute, la réception et l'heure effective sont distinctes. Ce n'est pas une preuve matérielle ni une mesure monotone inviolable. Sans référence fiable, le serveur met en revue et n'utilise pas cette heure pour affirmer une présence. La PR 57 raccorde la reprise locale limitée au dernier agent, la fermeture locale et l'actualisation à la reconnexion. Hors réseau, une révocation distante ne peut être connue instantanément. Deux terminaux isolés peuvent confirmer provisoirement le même QR ; la transaction serveur arbitre. En fin de service, retirer les portraits et conserver les passages non acquittés. Un terminal compromis ou un changement d'horloge volontaire demeure une limite.

## Anomalies tardives

Le planificateur indépendant détecte les absences de passage ; un scan fiable arrivé tardivement dans sa fenêtre peut résoudre l'anomalie. Le système conserve alerte et rectification, applique exceptions et plafond. Voir DETECTION_ANOMALIES.md et NOTIFICATIONS_BACKEND.md.

## Recette obligatoire

Vingt scans hors ligne, exactement vingt passages après interruption/reprise, photo présentée par un tiers, +2 h, rechargement PWA et changement de compte. Vérifier refus, affichage métier, cache/effacement, absence de données hors rôle, portrait et paysage. Contexte HTTPS ou localhost pour caméra et Service Worker. BarcodeDetector natif non universel, lecteur externe prévu. La CI PR 61 a validé vingt événements HTTP simulés, la reprise et le décalage +2 h ; ces résultats n'établissent pas les preuves physiques. Voir [suivi](SUIVI_FRONTEND.md) et [démonstration](DEMONSTRATION.md).


La file du terminal reste transmissible après expiration du service de scan, tant que l'agent et son terminal sont autorisés par le serveur. Un clic sur « Transmettre maintenant » réinitialise le délai de reprise ; il ne contourne ni les contrôles de droits ni les refus définitifs.
