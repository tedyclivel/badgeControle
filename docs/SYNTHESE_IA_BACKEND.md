# L8 — synthèse IA, exactitude et budget
## Contrat
POST generer_synthese avec classId, day (YYYY-MM-DD), schoolId facultatif contrôlé contre le profil. Responsable actif seulement. PostgreSQL calcule les six faits dans le fuseau local : effectif actif, élèves distincts avec au moins un passage fiable accepté, nombre de passages fiables acceptés, entrées tardives et sorties hors fenêtre distinctes, anomalies ouvertes dédupliquées. Une présence n'affirme pas que l'élève est resté toute la journée. Les erreurs DB sont signalées.
Le modèle OpenAI reçoit exclusivement ces agrégats non nominatifs. Sa réponse JSON choisit l'ordre et DIRECT/FORMAL pour exactement six faits. Schéma strict puis validation Deno et rendu SQL : aucun nombre ni texte libre produit par le modèle n'est réutilisé. Sortie invalide : une nouvelle tentative, puis gabarit exact. Panne ou absence de clé, prix non configurés, budget insuffisant : gabarit avec motif. Une demande concurrente reçoit EN_COURS (HTTP 202) et peut relire le cache.
## Configuration locale
Variables OPENAI_API_KEY, OPENAI_MODEL (gpt-4o-mini par défaut), AI_INPUT_USD_PER_MILLION et AI_OUTPUT_USD_PER_MILLION (tarifs réels du modèle à renseigner, pas de valeur présumée). Sans configuration complète, aucun appel. Une ligne ai_budgets est nécessaire pour l'école et le mois d'appel, avec limit_amount en USD (configuration de test par SQL, pas de clé dans le dépôt).
Réservation atomique du coût estimé maximal de deux appels (8192 tokens d'entrée estimés, sortie plafonnée à 512). Chaque appel est journalisé avant l'envoi, puis avec usage déclaré ou estimation conservatrice. Réservation libérée à la finalisation, coût cumulé ; cache par faits, classe, jour, école et mode/modèle. Un bail expiré bascule au gabarit sans nouvel appel, en comptabilisant conservativement la réservation. Coût estimé, pas facture garantie ; un fournisseur peut facturer autrement. Les réservations abandonnées restent bloquées jusqu'à reprise de la même demande, nettoyage périodique à prévoir.
## Preuves et limites
Tests pgTAP : chiffres de la classe et texte comparés aux données de démonstration, cache, budget absent, repli. Tests Deno : validation, une seule nouvelle tentative, panne, journal. L'exécution Edge sans clé a été validée avec Supabase local en CI PR 61. L'appel OpenAI réel et les tests approfondis de concurrence en sessions indépendantes nécessitent configuration et validation ; aucune consommation réelle n'est revendiquée. PR 51 ajoute le parcours synthèse Responsable : sélection de classe/jour, requête de génération et restitution du texte/source en français. Les codes techniques ne doivent pas être affichés. Les reprises en cas de demande concurrente restent à éprouver ; le gabarit sans clé a réussi en HTTP en CI PR 61.

## Reprise audit Codex — S7 autonome (3 décembre 2026)

Le ZIP PASSAGE_AUDIT, révision 6ff13fb, montre un HTTP 503 sur les workers Edge du clone et une interruption de smoke-backend --template lors de preparer_terminal, avant l'appel de synthèse. Ce n'est pas une panne démontrée du code generer_synthese ni de la pile locale d'origine.

Depuis la racine du dépôt, avec la pile locale Passage déjà lancée et les variables publiques locales de l'application :

```sh
node --env-file=apps/web/.env.local scripts/recette-synthese.mjs
```

Le diagnostic authentifie temporairement le compte de démonstration Responsable, vérifie son profil, appelle generer_synthese avec une demande invalide et attend HTTP 400 « Classe ou date invalide », puis déconnecte la session. Aucune mutation métier, aucun appel modèle. Un HTTP 503 persistant indique un worker inaccessible ; examiner le montage et le démarrage du runtime de cette pile avant de changer la logique métier. Si les variables ne sont pas dans ce fichier, fournir SUPABASE_URL et SUPABASE_PUBLISHABLE_KEY explicitement via l'environnement, jamais dans Git ni dans un rapport.

Sur une instance **jetable de démonstration uniquement**, avec runtime Edge vérifié sans OPENAI_API_KEY :

```sh
PASSAGE_TEST_WRITE=1 PASSAGE_TEST_NO_API_KEY=1 node --env-file=apps/web/.env.local scripts/recette-synthese.mjs --write
```

Ces deux variables sont des confirmations opérateur, elles ne désactivent pas la clé côté serveur. Le script crée une classe et trois élèves fictifs, conserve leurs lignes et deux synthèses pour vérification. Il compare les six faits et le texte aux données lues, vérifie la persistance, l'origine TEMPLATE, NO_API_KEY, la réutilisation du cache, sa mise à jour lorsque l'effectif change et l'absence de journal d'appel modèle. Il teste aussi le refus Agent/Parent et d'un établissement étranger. Cette classe sans passages complète les tests SQL existants avec passages et anomalies, elle ne les remplace pas. Le job CI S7 dédié utilise sa propre base jetable (reset exclusivement sur le runner), sans dépendance à la recette caméra/Agent/navigateur.

Validation à compléter : résultat du job CI, diagnostic sur la machine du candidat, génération d'une synthèse du jour dans le navigateur avec vérification des chiffres. Ne pas déclarer S7 validé de bout en bout avant ces preuves. Ne jamais réinitialiser la base du candidat pour la recette.
