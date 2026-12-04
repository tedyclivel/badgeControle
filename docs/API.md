# Contrats d’API et opérations serveur

## Principes

Le navigateur utilise la clé publique Supabase et les politiques RLS. Les écritures sensibles passent par une RPC ou une Edge Function ; aucune clé `service_role` ne doit être exposée au frontend.

## `POST /functions/v1/synchroniser_passages`

Accessible à un agent authentifié. Le corps contient entre un et cent événements :

```json
{ "evenements": [{ "identifiantEvenementLocal": "uuid", "identifiantCodeQr": "uuid", "identifiantBadge": "uuid", "identifiantEcole": "uuid", "identifiantAppareil": "uuid", "identifiantPointControle": "uuid", "heureLocale": "ISO-8601", "decalageHorlogeSecondes": null, "identifiantReferenceHorloge": "uuid", "identiteConfirmee": true, "versionPhoto": "uuid", "donneesSignees": {}, "signatureBase64": "…" }] }
```

La réponse associe chaque identifiant local à un résultat. `ACCEPTED` et `ALREADY_SYNCED` acquittent l’événement local. Un refus métier (`BADGE_INACTIVE`, `QR_EXPIRED`, `QR_ALREADY_CONSUMED`, `DEVICE_UNAUTHORIZED`, `CHECKPOINT_INVALID`, `QR_NOT_FOUND`, `CODE_INCOHERENT`, `EVENT_CONFLICT`, `CLOCK_UNRELIABLE`) est conservé comme rejeté. Une erreur temporaire reste dans la file pour une nouvelle tentative.

## RPC `synchroniser_passage_serveur`

Appelée uniquement par l’Edge Function avec le rôle serveur. Elle vérifie l’unicité par terminal et identifiant local, puis crée un passage avec un statut de validation et d’horloge. La procédure est idempotente : une retransmission retourne `ALREADY_SYNCED`.

## Synthèse journalière

`generer_synthese` est réservé au Responsable de l’établissement demandé. Les faits sont comptés par le serveur, mis en cache par empreinte et, sans fournisseur IA configuré, restitués par un gabarit avec `source = TEMPLATE`.

## Interfaces raccordées (PR 50–57)

- Auth : inscription confirmée puis RPC `creer_etablissement` ou `accepter_invitation`. Les permissions sont déduites côté serveur. Aucun rôle choisi dans le navigateur.
- Responsable : `creer_classe`, `creer_eleve`, `importer_eleves`, `inviter_utilisateur`, `retirer_lien_parent`, `generer_activations_badges`, transitions badge, `enregistrer_photo_controle`, `supprimer_photo_controle`, `activer_controle_visuel`, `creer_point_controle`, `enregistrer_terminal`, `configurer_itineraire`, `desactiver_itineraire`, `creer_exception`, `configurer_plafond_notifications`, `desactiver_agent`, `simuler_notifications`. Voir les contrats spécialisés.
- Élève : `badge_eleve` avec `ACTIVER`, `BADGE` ou `FERMER` ; jeton dédié, quantité maximale 12 fenêtres. Aucun choix d'un badge étranger.
- Agent : `preparer_terminal` avec deviceId/clockTime retourne la référence, l'expiration de la session, la clé publique, les points et révocations ; `lire_photos_controle` pagine par 25 les identités actives (nom/classe) et le portrait facultatif ; les identités sont chiffrées dans le cache agent ; `rechercher_eleve_controle` et `enregistrer_passage_manuel` uniquement en ligne. Les refus visuels sont distincts des confirmations ; signature et statut sont réévalués au serveur.
- Parent : projections minimales `parent_enfants`, `parent_passages_detail` et vues autorisées d'anomalies/messages. Le lien et la session sont vérifiés côté serveur, indépendamment du filtre URL.
- Synthèse : POST `generer_synthese` par classId/day, schoolId facultatif contrôlé. Réponse modèle ou gabarit, demande concurrente 202 ; l'interface ne doit jamais montrer la réponse brute. Voir [SYNTHESE_IA_BACKEND](SYNTHESE_IA_BACKEND.md).

Les identifiants et codes de cette page documentent les contrats, non des données à afficher. Les parcours HTTP ciblés de la PR 61 ont réussi ; voir TESTING.md pour le périmètre et les cas non couverts.
