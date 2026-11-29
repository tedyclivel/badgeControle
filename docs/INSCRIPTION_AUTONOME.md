# Inscription autonome — contrat backend (L1)

## Parcours

1. Créer une identité via Supabase Auth (email et mot de passe, 8 caractères minimum).
2. Confirmer l'adresse via le courriel de vérification (SMTP local pour le MVP).
3. Avec le jeton authentifié, appeler la RPC `creer_etablissement` avec `p_nom`, `p_responsable`, `p_timezone` (par défaut Africa/Douala).
4. La réponse est l'UUID de la nouvelle école. Le rôle MANAGER est attribué côté base, dans la même transaction.

Une requête identique rejouée pour le même compte renvoie le même UUID. Une requête modifiée ou un compte déjà rattaché est refusé. Aucun identifiant d'école existante ni rôle ne sont acceptés en entrée. Le nom de l'école n'est pas un identifiant d'autorisation ; deux noms identiques n'ouvrent pas d'accès croisé.

Erreurs SQL : 42501 (non authentifié, adresse non confirmée, compte déjà rattaché) ; 22023 (entrée invalide ou retry modifié). La création est auditée. Le verrou sur le compte et l'index unique empêchent les créations multiples pour une même identité. Les limites de fréquence de Supabase Auth restent applicables ; la résistance à la création massive de comptes distincts n'est pas validée.

## Limites

- Démonstration locale et données fictives uniquement. Une adresse confirmée n'établit pas la légitimité du directeur. La procédure de preuve institutionnelle reste à convenir avant utilisation réelle, sans dépendance administrative quotidienne à Afric’Éduc.
- Les établissements existants restent intacts ; aucun compte ne peut réclamer une école par son nom.
- Les lots F0/F1 ont raccordé les parcours d'inscription, d'invitation et d'import CSV ; confirmation et transport SMTP réels à éprouver.
- Tests pgTAP intégrés : authentification, confirmation, fuseau, idempotence, attribution du rôle, refus d'escalade, isolement et audit. L'intégration Auth via SMTP et la concurrence réelle doivent encore être démontrées.

## Référentiel scolaire : création unitaire

- `creer_classe(p_nom)` : UUID, nom 1–80 caractères, idempotence sur le nom exact après trim dans l'école.
- `creer_eleve(p_reference,p_nom,p_classe)` : UUID, référence scolaire 1–80 caractères, nom 2–160 caractères, classe de la même école obligatoire dans le schéma actuel. Référence unique par école et sensible à la casse. Une retransmission identique renvoie l'UUID ; une référence conflictuelle est refusée.
- Les deux RPC dérivent l'école du compte et n'acceptent aucun rôle ou école fourni par le client. Seul un responsable actif peut les appeler. Créations auditées, aucune donnée réelle dans les fixtures.
- Les anciens élèves n'ont pas nécessairement de référence scolaire ; il faut les rapprocher par un identifiant vérifié avant import, jamais uniquement par nom. L'import CSV est ajouté dans le lot administration ; l'édition complète des référentiels et une vraie classe facultative restent hors périmètre.
