# Sécurité — état backend

- Auth : minimum 8 caractères, limitation par IP, confirmation email, JWT 15 min. Session Auth existante et âge maximal 24 h vérifiés dans les helpers RLS et les fonctions privilégiées ; tests pgTAP de suppression de session. Logout HTTP, limitation et erreurs uniformes à démontrer. Une déconnexion hors réseau ne révoque pas immédiatement à distance.
- Rôles : accès refusé par défaut, RPC paramétrées et permissions explicites. Les responsables/agents sont liés à leur école ; les parents n'obtiennent que les enfants associés même en multi-écoles. Le contrôle manuel fournit uniquement nom/classe lors d'une recherche d'agent autorisé, aucun parent ni statistique.
- Entrées : validations TypeScript/SQL, transactions et contraintes d'intégrité ; aucun SQL construit à partir de chaînes utilisateur. Données textuelles rendues par React, vérification XSS/CSP restante.
- Badges : signature ECDSA serveur, QR opaques, durée cinq minutes, statut actif et consommation unique serveur, clés privées hors client, révocations. **Une photographie avant première consommation reste possible ; la procédure anti-photo n'est pas validée.** Contrôle manuel attesté séparément. Terminal isolé : acceptation locale provisoire.
- Accès élève/invitations : jetons aléatoires, empreintes SHA-256, expiration et révocation, aucun jeton dans les logs. La légitimité du directeur et l'autorité parentale nécessitent validation humaine. Remise sécurisée et limitation HTTP à vérifier.
- Secrets : exemples sans valeurs réelles, fichiers privés ignorés, contrôle des motifs connus dans les blobs texte des refs Git. Les binaires, gros fichiers, autres formats de secrets et refs absentes ne sont pas couverts ; un contrôle indépendant reste nécessaire.
- IA : agrégats non nominatifs, sortie strictement contrainte, coût estimé réservé, mode dégradé. Aucune donnée réelle de mineur ni secret ne doit être envoyé au modèle.
- Audit : les changements sensibles et consultations de synthèse sont journalisés. Rétention, audit exhaustif des accès, attaques concurrentes et essais HTTP restent des sujets de validation.

Voir [plan](PLAN_BACKEND_PASSAGE.md), [suivi](SUIVI_BACKEND.md) et [sessions](SESSIONS_BACKEND.md). Référence Auth : https://supabase.com/docs/guides/auth/sessions.
