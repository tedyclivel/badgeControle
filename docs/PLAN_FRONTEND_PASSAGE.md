# Passage — Plan directeur de réalisation du frontend

**Version 1.1 · Dix décisions validées · Exigences UI/UX obligatoires**

Dépôt : `tedyclivel/badgeControle` — Sujet B Afric’Éduc / SchoolLogs

## 1. Mission, sources et périmètre

Le frontend doit rendre réellement utilisables les services backend de Passage. Il ne s'agit pas de reconstruire une interface décorative : chaque écran doit exécuter un parcours complet, respecter les droits et afficher un état fidèle au serveur. Ce document fixe les règles du chantier jusqu'à la recette finale. Il ne constitue pas une attestation de conformité.

**Références.** [T] = exigence officielle, *Test Technique.pdf*, 9 pages ; [C] = décision validée par le porteur du projet ; [P] = choix technique proposé par ce plan, à vérifier ; [A] = constat de l'audit du code à la révision `9e89347aa423a95e21633e9488c10688ced49316` (CI 46199369253 verte lors de l'audit). Le plan backend `docs/PLAN_BACKEND_PASSAGE.md`, ses contrats et son suivi constituent le socle complémentaire. En cas de contradiction, le cahier officiel prime ; documenter toute évolution des choix. Les clarifications complémentaires du recruteur ne sont pas citées comme vérifiées ici.

**Priorité.** P0 = obligation officielle ou dépendance critique ; P1 = extension validée, à réaliser sans mettre P0 en péril ; P2 = finition facultative. L'énoncé préfère un travail partiel solide à un travail complet fragile (§1, p. 2). Les dix décisions fonctionnelles et les exigences UI/UX (§11–12) sont validées ; les détails techniques [P] ne sont pas des obligations du recruteur.

**Architecture.** Conserver React, TypeScript, Vite, Supabase Auth/PostgreSQL/RLS/Edge Functions, Dexie/IndexedDB, Vitest et GitHub Actions. Une seule PWA, composants réutilisables, domaine/application/infrastructure/présentation séparés. Conserver l'identité visuelle existante : navigation Responsable horizontale, tons clairs, en-tête sombre et accents verts. Ne pas dupliquer les règles serveur ni réécrire toute l'application. Garantir une interface responsive pour tous les rôles (voir §11–12).

**État initial [A].** Trois espaces existants, mais le parcours Élève manque ; Responsable surtout consultatif ; Agent encore sur l'ancien contrat de scan ; Parent limité à dix passages et dix anomalies. Le scanner se verrouille après un premier scan, la file est partagée, et les nouvelles réponses serveur ne sont pas reconnues. Le proxy Vite pointe sur 55321 alors que la configuration locale annonce 54321 : vérifier le port réel et unifier la configuration.

**Hors périmètre.** Production, hébergement/domaine, intégration SchoolLogs non spécifiée, SMS réel, paiement, biométrie automatisée, entraînement d'un modèle, refonte graphique globale non justifiée (hors amélioration Agent/Parent exigée). Aucune donnée réelle de mineur dans le dépôt, les tests ou les vidéos. L'administration centrale reste un sujet à clarifier ; aucune extension de droits globaux n'est autorisée par ce plan.

---

## 2. Registre des décisions validées

| ID | Décision [C] | Conséquence obligatoire |
|---|---|---|
| D01 | Accueil unique | Connexion, création d'établissement, invitation, accès badge élève. Le rôle vient du serveur. |
| D02 | Navigation Responsable horizontale | Conserver le design et créer de véritables pages de gestion. |
| D03 | Présence distincte du passage | Un passage ne prouve pas une journée complète de présence. Libellés et chiffres cohérents. |
| D04 | Scanner continu | Un scan, vérification d'identité (portrait si disponible, nom/classe ou carte scolaire sinon), confirmation/refus, retour automatique à la caméra. |
| D05 | Point confirmé au début du service | Pas de choix silencieux du premier point ; changement volontaire hors scan actif. |
| D06 | Contrôle manuel d'un élève sans téléphone en ligne | Recherche nom/classe, vérification humaine, motif NO_PHONE et audit. Distinct du contrôle d'un QR sans portrait, qui utilise le cache minimal chiffré. |
| D07 | Distribution directe par l'école | Fiches d'activation individuelles, e-mail facultatif, aucun parent intermédiaire. |
| D08 | Badge élève disponible hors ligne | Télécharger en avance des QR signés et renouveler localement ; jamais inventer un QR. |
| D09 | Un compte Parent multi-écoles | Tous les enfants autorisés, sélection par enfant et historique filtré. |
| D10 | Invitation PWA Agent et Élève | Après authentification/activation, pas de sollicitation automatique Responsable/Parent. |

**Décisions antérieures conservées [C].** Inscription autonome des écoles, isolation stricte, invitations réservées aux responsables, QR opaque à validité courte, contrôle visuel humain sans saisie de défi ni double scan. Le portrait n'est pas encodé dans le QR. Aucun algorithme de reconnaissance faciale. Une copie avant première utilisation peut rester cryptographiquement valide : le refus dépend de l'agent. Ne jamais présenter ce dispositif comme une preuve cryptographique de possession ni déclarer S3 réussi sans démonstration réelle.

**Règles de présentation [P].** Un message d'erreur compréhensible, état de chargement, état vide, confirmation des opérations irréversibles ; aucune fausse donnée pour remplir un graphique. Boutons accessibles au clavier, libellés explicites, contraste suffisant, états non fondés sur la couleur seule. Le scanner doit privilégier la rapidité, pas les animations. Les données fictives sont exclusivement celles des fixtures de démonstration identifiées comme telles.

---

## 3. F0 — Socle, accueil, Auth et navigation (P0)

Branche proposée : `fix/frontend-foundations`. Dépendances : `main` à jour, contrats backend et CI vérifiés. Commencer par relire App.tsx, main.tsx, vite.config.ts et les types de réponse des API. Réutiliser les écrans existants, introduire des routes clairement séparées.

- Accueil public : `/`, `/connexion`, `/inscription`, `/invitation`, `/badge/activation` [P]. Espaces protégés : `/responsable/*`, `/agent/*`, `/parent/*` ; `/badge` utilise la capacité élève, pas un rôle Auth auto-attribué. Retour sur l'espace autorisé après connexion. Une URL directe n'accorde aucun droit.
- Connexion Auth : validation ergonomique, minimum huit caractères à la création, erreurs génériques, limitation serveur conservée. Inscription : compte confirmé puis `creer_etablissement` ; accepter invitation via `accepter_invitation` après confirmation du compte. Traiter le compte authentifié sans profil (reprise du parcours), expiration, conflit de rôle, erreur réseau. Ne pas boucler entre connexion et profil absent. Mot de passe oublié et confirmation d'adresse via Auth si le flux local fonctionne ; ne pas prétendre qu'un e-mail a été envoyé sans preuve.
- Déconnexion : révoquer la session serveur et supprimer l'accès UI ; traiter explicitement l'échec réseau. Les JWT actuels durent 15 min, la session serveur au maximum 24 h. Ne pas contourner ces contrôles. Ne jamais afficher les données précédentes lors d'un changement de compte.
- Agent hors ligne : reprise de la session locale préparée, bornée, exclusivement pour le même compte/école/terminal. Distinguer une autorisation locale provisoire de l'autorisation serveur ; la révocation distante ne peut être vérifiée sans réseau. Ne pas étendre silencieusement les délais. En cas de session expirée : arrêter les nouveaux contrôles, préserver la file, exiger reconnexion avant transmission.
- Configuration : centraliser URL/clé publique, corriger le proxy selon `supabase status`, exclure clés privées/service_role du bundle, des logs et des fichiers VITE_*. En développement comme en build, vérifier l'accès aux API et le routage direct. React affiche les textes comme texte ; pas d'HTML utilisateur non assaini. Tester XSS et IDOR sur HTTP, y compris rôle incorrect et jeton révoqué.

**Recette du lot.** Connexion des trois rôles, inscription et invitation valides/invalides, profil absent, routes interdites et rechargement, déconnexion vérifiée en ligne, message générique et limitation des essais, accès élève distinct. L'installation locale suit le README ; aucune dépendance payante obligatoire.

---

## 4. F1 — Espace Responsable (P0/P1)

Branche proposée : `feat/responsable-management` ; sous-lots indépendants si nécessaire. Conserver TableauDeBord.tsx et son style, sous réserve des exigences §11–12 ; remplacer les ancres et rubriques futures par des pages fonctionnelles. Ne pas inventer de RPC CRUD : vérifier les contrats existants, compléter le backend par un lot distinct si indispensable.

| Rubrique | Parcours et raccordement |
|---|---|
| Établissement | Élèves et classes : `creer_classe`, `creer_eleve`, `importer_eleves` (aperçu puis application). CSV analysé localement, lots ≤100, référence scolaire stable, erreurs par ligne, pas de doublon. Gérer « Sans classe » comme catégorie technique. |
| Parents / agents | `inviter_utilisateur`, `retirer_lien_parent`, `desactiver_agent`, vue `responsable_parents`. Vérifier le responsable légal avant invitation ; invitation personnelle expirante. Pas de libre sélection de rôle ou d'école. |
| Badges / portraits | `generer_activations_badges` (≤100), `modifier_etat_badge`, `revoquer_acces_eleve`, `enregistrer_photo_controle`, `supprimer_photo_controle`. États actif/suspendu/perdu/révoqué ; réémission confirmée. |
| Contrôles | `creer_point_controle`, `enregistrer_terminal`, `configurer_itineraire`, `desactiver_itineraire`, `creer_exception`. Points ordonnés, jours, fenêtres locales, contrôle des conflits. |
| Rapports | Passages, anomalies, synthèses et notifications : filtres, pagination, détail des heures/statuts, rectification conservée. F5 traite la synthèse. |
| Paramètres | Plafond via `configurer_plafond_notifications` ; activation du contrôle visuel pour écoles existantes après préparation ; profil et déconnexion. |

**Distribution [C].** Une fiche individuelle par élève, avec code ou QR d'activation personnel à usage unique et expiration 24 h ; impression locale, remise en main propre. Pas de QR de passage imprimé, pas de liste publique de secrets, pas de jeton dans des URL/logs. E-mail facultatif seulement si canal sécurisé configuré ; aucun envoi réel revendiqué. Ne pas conserver les fiches dans un cache persistant. En cas de perte, nouvelle activation/révocation selon contrat.

**Portrait [P].** Importer une photo autorisée si l'établissement en dispose, décoder/réencoder en JPEG, supprimer métadonnées, limiter taille à 128 Kio, aperçu et confirmation. Le portrait est facultatif. En son absence, le contrôle d'identité manuel reste obligatoire ; aucun passage automatique n'est accepté. Les nouvelles écoles imposent la vérification d'identité, pas la couverture photographique intégrale. Le générateur QR Responsable existant devient un outil de test restreint, non un parcours de distribution.

**Recette.** Créer école, élèves et classes, importer CSV avec erreur puis réussite, inviter et rattacher, attribuer badge/portrait, créer terminal/point/itinéraire et exception, suspendre/réémettre. Les changements se reflètent après actualisation. Les actions non disponibles restent explicites, jamais des boutons factices.

---

## 5. F2 — Espace Élève et PWA (P1, dépendance des scans P0)

Branche proposée : `feat/student-badge-pwa`. Un parcours minimal et mobile, sans tableau de bord scolaire. L'accès élève est une capacité dédiée, distincte des trois rôles officiels. L'élève ne doit pas dépendre d'un parent ni du responsable pour chaque renouvellement.

**Activation et session.** Appeler `badge_eleve` avec `ACTIVER` et le jeton de la fiche. Le serveur renvoie `sessionToken` et `expiresAt` (30 jours actuellement). Stocker le jeton avec protection adaptée au navigateur et au contexte ; ne jamais le placer dans une URL ou des logs. Ne pas inventer de mécanisme matériel de stockage sécurisé garanti. `FERMER` révoque la session ; effacer localement les QR et secrets de l'élève, traiter échec distant. En cas de perte/expiration, demander une nouvelle activation à l'établissement. Aucun identifiant arbitraire de badge accepté côté client.

**Mon badge.** `BADGE` retourne les QR signés de l'élève uniquement ; afficher le code du créneau actif, ses bornes, un compte à rebours, état actif/indisponible, dernier téléchargement et état réseau. Le QR ne contient ni nom, ni photo, ni classe. Ne jamais afficher un code expiré/annulé comme valide, ni régénérer ou signer localement. L'affichage d'un QR n'est pas la preuve qu'il n'a pas déjà été consommé ailleurs. En cas de deuxième passage dans le même créneau, expliquer la limite et traiter avec le backend si le parcours l'exige ; ne pas réutiliser un code consommé.

**Hors ligne.** Précharger les codes autorisés pendant une connexion, les conserver uniquement jusqu'à leur expiration et sélectionner le créneau valable localement. Le contrat actuel précharge au plus 360 fenêtres de 10 s (une heure, et non une journée). Ne pas promettre une couverture matin/soir sans mesure ni extension contractuelle. Vérifier le comportement réel de génération, renouvellement, annulation et décalage d'heure élève. Si aucun QR valide n'est disponible, état bloquant clair et assistance établissement ; pas de QR statique de secours. La révocation sur un téléphone isolé ne peut être connue instantanément ; l'agent et le serveur arbitrent.

**PWA [C/P].** Invitation proposée aux seuls Agent et Élève après activation de leur espace ; capturer l'événement d'installation suffisamment tôt, différer selon le choix de l'utilisateur, proposer une aide compatible iOS/Android. Ne pas prétendre empêcher l'installation via le menu navigateur pour les autres rôles. Vérifier manifeste/icônes, service worker, rechargement offline des ressources et mises à jour sans interrompre un scan ou perdre la file. Aucun cache automatique d'API privée/portrait. HTTPS ou localhost requis pour caméra/service worker.

**Recette.** Activation unique, jeton expiré/invalide, accès au seul badge, renouvellement en ligne et offline sur créneaux préchargés, épuisement explicite, révocation à la reconnexion, fermeture, installation sur appareils disponibles. Un vrai QR généré est utilisé dans F3.

---

## 6. F3 — Agent : contrôle continu et hors ligne (P0)

Branche proposée : `fix/agent-offline-control`, à découper en préparation/cache, scanner et synchronisation. C'est le lot critique. Il doit passer avant toute finition P2. Les services utilisés sont décrits dans `docs/SYNCHRONISATION_BACKEND.md`, `CONTROLE_MANUEL.md` et `CONTROLE_VISUEL.md`.

**Préparation du service.** Sélection explicite du terminal et du point autorisé ; verrouiller le point pendant un scan. Appeler `preparer_terminal` avec deviceId et clockTime : clé publique, points, référence d'horloge (12 h), révocations et indicateur visualControlRequired. Télécharger `lire_photos_controle` par pages ≤25, version de portrait indexée par badge opaque. Pas de noms/classes dans ce cache. Vérifier complétude, fraîcheur et cohérence avant d'annoncer « prêt hors ligne ». Si révocations incomplètes, photo absente ou référence expirée : ne pas accepter automatiquement. Rafraîchir à chaque préparation/reconnexion. Supprimer l'import JWK manuel du parcours ordinaire.

**Machine d'états [P].** NON PRÊT → SCANNER → QR CONTRÔLÉ → IDENTITÉ (PORTRAIT OU MANUEL) → CONFIRMER/REFUSER → ENREGISTRER → SCANNER. Pause de détection pendant la comparaison, sans fermer inutilement la caméra. Signature, école, validité temporelle corrigée, statut et rejeu vérifiés avant affichage. La fonction actuelle `validerCodeQrHorsLigne` consomme immédiatement : séparer validation sans effet et transaction de confirmation. Après validation humaine seulement, consommer localement le QR et écrire l'événement atomiquement. Refus d'identité tracé sans consommation ; aucune présence. Verrou réinitialisé et anti-double détection ; gérer permission caméra, arrêt du flux, repli lecteur QR compatible si BarcodeDetector absent. Pas d'auto-confirmation ni de code saisi par élève.

**Contrôle manuel [C].** Bouton « Élève sans téléphone » uniquement en ligne : `rechercher_eleve_controle` (≥3 caractères, ≤10 résultats, classe facultative), puis `enregistrer_passage_manuel` avec confirmation d'identité, NO_PHONE et UUID stable. En cas de doute/refus de QR, ne pas utiliser ce parcours comme contournement. Réseau coupé : indiquer indisponibilité, aucune liste nominative locale. Vérifier que le serveur a accepté ; ne pas simuler une validation.

**Statuts opérateur.** Distinguer « QR authentique — vérifier l'identité (portrait si disponible) », « confirmé localement — en attente », « accepté serveur », « refusé », « à vérifier ». Un résultat local n'est jamais une acceptation définitive. Sans portrait, la méthode MANUEL est enregistrée et le serveur la refuse si un portrait existe au moment de la synchronisation. L'agent ne voit ni parents, ni statistiques, ni anomalies administratives. N'afficher que l'information nécessaire au contrôle et la file de son propre service.

**Recette.** Plusieurs scans successifs sans réouvrir la caméra ; refus d'identité différente avec et sans portrait, QR expiré ou étranger, révocation, changement volontaire de point. Mesurer débit réel et erreurs sur une série de contrôles (objectif proposé : limiter au strict scan + confirmation, aucune promesse de cadence avant mesure). Tester téléphone Android et autre navigateur disponible. Enregistrer des preuves et non une simple capture de maquette.

---

## 7. F3 suite — File locale, horloge et données privées (P0)

**Persistance.** Migrer IndexedDB vers des espaces isolés par utilisateur, école et terminal ; scoper requêtes, cache, tentatives et synchronisation. Les UUID d'événement sont générés une fois et immuables ; la transaction locale réunit consommation du QR et événement confirmé. Les refus d'identité sont également transmis, sans marquer le QR consommé. Ne jamais supprimer une file non acquittée lors d'une mise à jour, déconnexion ou changement de compte. Les anciennes files non attribuables sont isolées en quarantaine et réconciliées explicitement, jamais attribuées au nouvel agent. Pas d'export libre de données nominatives.

**Contrat sync.** `synchroniser_passages` : transmettre heureLocale brute, appareil, point, QR signé, UUID, référence d'horloge et offset mesuré, identiteConfirmee, methodeVerification (PHOTO/MANUEL) et versionPhoto si PHOTO. Corriger l'heure utilisée pour les vérifications locales sans écraser l'heure brute. Référence liée à l'appareil/agent, durée 12 h ; réception différée tolérée selon contrat serveur. Ne pas croire un offset inventé. Vérifier les réponses avec Zod et traiter : ACCEPTED/ALREADY_SYNCED = acquittement ; EVENT_CONFLICT, CLOCK_UNRELIABLE, IDENTITY_MISMATCH, VISUAL_CONFIRMATION_REQUIRED, PHOTO_UNAVAILABLE_OR_STALE et autres refus = conserver résultat et motif appropriés ; ERREUR_SERVEUR/réseau = reprise. Une horloge douteuse n'est pas une présence. Adapter les types à la liste effective des codes du serveur, sans traiter un code inconnu comme accepté.

**Reprise.** Lots ≤100, un synchroniseur à la fois (y compris onglets concurrents à tester), acquittements par identifiant, conservation des réponses manquantes, arrêt/réessai borné en cas d'erreur temporaire. Reprise au retour réseau, après redémarrage et à la demande ; `navigator.onLine` est un indice, pas une preuve d'accès API. Compter séparément événements en attente, confirmés, à vérifier/refusés. Historique local reflète l'état serveur ; pas de « En file » permanent après acquittement. Aucun événement attribué à un autre compte.

**Portraits et confidentialité [P].** Cache uniquement au terminal autorisé, limité à la durée du service et au périmètre scolaire. Les portraits et les noms/classes des seuls élèves sans portrait sont chiffrés localement avec la clé du service ; aucun dossier complet, coordonnée ou donnée parentale n'est préchargé. Si l'école n'a aucune photo, le cache minimal peut couvrir tous les élèves actifs, mais seulement avec nom et classe. Effacer ces données à déconnexion, expiration ou réaffectation ; conserver uniquement les événements opaques non acquittés en quarantaine. Pas de prétention qu'IndexedDB est sécurisé par défaut. Vérifier données périmées, suppression/actualisation des portraits, verrouillage de l'appareil et absence de cache HTTP/public. Une machine compromise reste un risque ; aucune donnée réelle avant validation des protections et autorisations.

**Recette.** 20 scans distincts hors ligne, rechargement PWA sans réseau, reconnexion et exactement 20 lignes serveur ; interruption puis reprise ; >100 événements par lots ; +2 h corrigées et référence absente/expirée ; deux utilisateurs sur un terminal, autre école, retrait de session, photo révoquée, cache minimal sans portrait et identité manuelle. Tests Vitest/Dexie et HTTP plus preuves sur appareil. Ne pas déclarer le test caméra réussi sur la seule base d'un pgTAP.

---

## 8. F4 — Parent ; F5 — Rapports, anomalies et IA

**F4 (P0/P1) — `feat/parent-history`.** Conserver la lecture protégée des vues `parent_passages`, `parent_anomalies`, et ajouter `parent_messages`. Un compte regroupe les enfants des différents établissements associés. Sélection enfant, établissement et classe si exposés par un contrat filtré ; détail des passages avec point de contrôle, heure et type, distinction de l'horloge incertaine, états accepté/refusé/à vérifier, mode manuel ou QR si utile. Historique paginé et filtres ; ne pas présenter la limite de dix événements comme un total. Afficher les rectifications et leur historique sans effacer l'alerte précédente. Les notifications restent simulées et consultables : pas de prétention d'envoi SMS réel. Enfant non lié ou relation supprimée : aucune donnée, même par changement d'URL ou requête HTTP directe. Le parent n'a pas accès à la photo de contrôle ni aux autres familles. Ne pas élargir RLS pour obtenir un nom d'école ou de point : créer une vue minimale autorisée si nécessaire.

**F5 (P0) — `fix/reports-ai-integration`.** Responsable : choisir classe et date dans le fuseau de l'école, appeler `generer_synthese`, afficher les faits chiffrés du serveur et le texte exact, origine et motif du repli en langage métier, état « Génération en cours » et relire avec attente bornée. Éviter clics répétés et appels concurrents ; s'appuyer sur le cache serveur. Aucun appel OpenAI direct du navigateur, aucune clé frontend, aucun chiffre généré côté modèle. Les tarifs et le budget sont des paramètres serveur ; aucune dépense réelle sans autorisation et configuration. Vérifier affichage sans clé et sortie non conforme → une relance serveur puis gabarit.

**Sémantique des indicateurs [C/P].** « Élèves avec passage fiable » = élèves distincts avec au moins un passage accepté et heure fiable ; ne signifie pas « présents toute la journée ». Effectif actif, nombre de passages, entrées tardives (point ENTRY), sorties hors fenêtre, anomalies ouvertes et résolues distinguées. Les totaux doivent correspondre aux faits SQL par classe/jour ; pour les périodes, agréger des faits cohérents, sans inventer de présence. Un classement nominatif d'assiduité non exigé reste P2 et doit être supprimé/renommé si sa mesure est ambiguë. Afficher fuseau et période, traiter réception tardive/rectification, éviter les statistiques contradictoires. Les listes Responsable doivent rafraîchir les changements ; affichage du plafond, statuts métier traduits et motif de non-envoi. La détection d'absence reste pg_cron côté serveur, jamais un déclencheur à l'ouverture de l'écran.

**Recette.** Parent A/B et multi-écoles, tentative IDOR, suppression d'un lien, deux parents du même enfant, détails et notifications. Responsable : chiffres UI = base sur fixtures ; synthèse sans clé, budget bloquant, cache, erreurs et actualisation après rectification. Appel OpenAI réel seulement si autorisé et faisable ; signaler sinon la preuve manquante.

---

## 9. F6 — Recette officielle et discipline de réalisation

Branche proposée : `test/frontend-acceptance`. Tests unitaires, contrats API, intégration HTTP et parcours navigateur/appareils. Pour chaque scénario, relever commit, environnement, préconditions, résultat attendu/observé et preuve. « CI verte » ne veut pas dire « scénario réel réussi ».

| Scénario officiel (§3.4, p. 7) | Critère de clôture vérifiable |
|---|---|
| S1 — 20 scans sans réseau | Préparer terminal/QR/portraits, couper réseau, scanner 20 badges avec confirmation ; retour réseau : 20 événements distincts acceptés en base. |
| S2 — Interruption de sync | Interrompre une transmission réelle puis relancer ; aucun passage perdu ou dupliqué. |
| S3 — Badge photographié | Avant première consommation, une autre personne présente la capture depuis un autre appareil. Tester avec portrait (comparaison) et sans portrait (nom/classe ou carte scolaire) ; refuser si l'identité ne correspond pas, tracer le refus et ne pas créer de passage. Ne pas confondre avec rejeu après consommation. Limite humaine documentée. |
| S4 — Absence automatique | Fermer l'application, attendre la clôture d'une fenêtre ; anomalie et outbox apparaissent sans intervention. Passage tardif valide : rectification conservée. |
| S5 — Horloge +2 h | Modifier heure appareil, scanner ; montrer heure brute, réception, correction/résultat serveur, ou revue sans présence si non fiable. |
| S6 — IDOR Parent | Changer identifiant dans URL et requête API ; serveur refuse/renvoie aucune donnée étrangère, même hors école principale. |
| S7 — Sans clé API | Retirer la clé, redémarrer si nécessaire, demander une synthèse ; texte exact, origine TEMPLATE et comparaison automatique à la base. |

**GitHub Flow [C/P].** Nouvelle branche depuis main vérifiée pour chaque lot ; commits atomiques lisibles, tests locaux si disponibles, PR avec description, limites et preuves. Vérifier les trois jobs CI sur le SHA exact avant fusion ; autorisation générale antérieure conditionnée aux tests verts, sauf retrait ou décision majeure. Pas de force-push sur main, pas de fusion rouge, pas de réutilisation d'une branche fusionnée. Vérifier CI post-fusion ; corriger régressions en priorité. Actualiser `docs/SUIVI_FRONTEND.md`, README, DECISIONS et JOURNAL-IA au fil des lots. Aucun changement du backend non justifié : PR séparée, migration et tests si un contrat manque.

**Garde-fous [T].** §2.1–2.4 : séparation, installation reproductible, CI à chaque push, contrôle serveur, validation, anti-XSS, secrets hors historique, IA exacte et mode dégradé. Audit heuristique des secrets ≠ audit exhaustif. Zéro sécurité si mot de passe non sécurisé, secret dans Git, rôle client seul, IDOR ou badge statique réutilisable. Historique mono-commit, incapacité à expliquer le code ou journal IA complaisant : exclusion (§4, p. 9). Le candidat doit relire et comprendre chaque modification.

---

## 10. Clôture, livrables et limites non négociables

**Séquence.** F0 → F1 (référentiel/badges/portraits) → F2 → F3 → F4 → F5 → F6. F1/F2 peuvent être réduits à leur noyau nécessaire pour débloquer F3, puis complétés. Prioriser les sept scénarios, pas la quantité d'écrans. La refonte ciblée Agent/Parent est obligatoire ; préserver la recette et les livrables.

**Définition de « terminé ».** Fonction accessible depuis l'interface, données réelles du backend (fixtures fictives autorisées), succès/échecs contrôlés, autorisation serveur testée, comportement réseau explicite, tests automatisés verts, preuve d'exécution locale, documentation alignée, limites déclarées et recette UI/UX §11–12 réussie. Pour un parcours mobile/offline, preuve sur appareil ; pour S3, démonstration avant consommation. Si un environnement ou un accès manque, statut « à vérifier », jamais « terminé ».

| Livrable officiel (§2.5–2.6) | Critère |
|---|---|
| Dépôt public et CI | Historique régulier ; GitHub Actions verte sur main. |
| README.md | Présentation, technologies justifiées, lancement, comptes de test, tests, Sécurité, Mode dégradé, éléments non terminés. |
| DECISIONS.md | 5 à 10 décisions suffisent : retenu, écarté, raison ; intégrer les choix frontend dans les ADR existants, notamment S3. |
| JOURNAL-IA.md | Outils réels, tâches, ≥2 refus/corrections motivés, outils IA vidéo ; aucune preuve inventée. |
| Démo technique | ≤6 min, écran commenté, sept scénarios ; lien accessible sans demande d'accès. |
| Capsule communication | 60–90 s, titre, voix off, sous-titres incrustés, transition, image finale, outils IA documentés ; lien accessible. |

Envoi des sept livrables en un courriel à J5 avant 23 h 59 selon le sujet ; aucun report présumé. Préparer restitution locale sans Internet (dépendances/images déjà disponibles), questions et modification en direct. Barème officiel : sécurité 20, fonctionnel 20, IA 15, décisions 10, base 10, code/tests 10, vidéos 10, dépôt/docs 5. Ce plan ne garantit aucune note.

**Points techniques encore ouverts [P].** Durée de cache et protection des portraits, seuils de préparation, contrôle de la session offline, capacité de préchargement du badge (360 fenêtres de dix secondes aujourd'hui), cas de deux passages dans cinq minutes, qualité JPEG, légitimité du directeur et du parent, e-mail facultatif, test Auth/cron sur poste candidat et appel OpenAI réel, précision du périmètre de supervision technique. Ces points sont des vérifications et arbitrages de mise en œuvre, pas une remise en cause des dix décisions validées. Ne pas modifier les règles métier sans expliciter l'écart et, si majeur, demander validation.

**État à la rédaction.** Plan établi à partir de l'audit du code et des choix validés ; aucun nouveau code ni commit frontend créé dans ce travail. Le dépôt doit être relu au démarrage. Le plan original backend reste inchangé ; ce document le complète pour la phase frontend. Les versions successives devront conserver la trace des changements, preuves et limites.


---

## 11. Exigences transversales UI/UX et confidentialité [C]

**Statut.** Exigences obligatoires ajoutées en V1.1 par le porteur du projet. Elles s’appliquent à tous les écrans, y compris connexion, dialogues, états vides, erreurs et mode hors ligne. Les dix décisions D01–D10 demeurent inchangées. Ces contraintes priment sur les anciennes recommandations de présentation ; elles ne changent ni les droits serveur ni les preuves techniques exigées.

**Informations strictement utiles au rôle.** Afficher uniquement les informations et actions nécessaires à la mission de l’utilisateur connecté. Masquer ne suffit pas : routes, requêtes et réponses doivent rester limitées par les autorisations serveur. Ne jamais exposer UUID internes, noms de tables/RPC, JSON brut, signatures, clés, jetons de session, traces d’erreur, codes HTTP/SQL, diagnostics réseau détaillés ou journaux techniques dans les interfaces métier. Les codes d’activation remis à leur destinataire et le QR de passage sont des exceptions métier nécessaires, jamais des secrets techniques à afficher ailleurs.

**Responsable.** Élèves, classes, parents autorisés, agents, badges, points, terminaux nommés, itinéraires, anomalies, rapports et paramètres de son seul établissement. Présenter les états de synchronisation, notifications et synthèses en termes métier ; conserver les coûts/plafonds utiles et l’origine de la synthèse sans exposer le modèle, les jetons ou les diagnostics du fournisseur.

**Agent.** Point de contrôle, disponibilité du service, scanner, portrait si disponible, sinon nom/classe ou carte scolaire au moment de la vérification, actions confirmer/refuser, résultat et nombre de passages à transmettre pour son service. Nom/classe pour la recherche manuelle en ligne ; pour un QR sans portrait, le terminal ne voit que le nom/classe des élèves sans portrait, préchargés et chiffrés pour le service. Aucune statistique scolaire, donnée parentale, liste de portraits consultable, anomalie administrative ou détail cryptographique.

**Parent.** Ses seuls enfants rattachés, établissement/classe si autorisés, horaires et points de passage, anomalies, rectifications et notifications pertinentes. Ni photo de contrôle, ni données d’autres familles, ni identifiant d’appareil, ni état interne de la file agent.

**Élève.** Son badge, son état, sa durée de validité, disponibilité sans réseau et aide à l’activation. Ni données scolaires d’autrui, ni identifiants internes, ni informations de signature.

**Messages et diagnostics.** Traduire les codes techniques en français clair avec une action utile : « Connexion nécessaire », « Passage à vérifier », « Portrait indisponible », « Synthèse standard disponible ». Les détails nécessaires aux tests restent dans les outils de développement et preuves autorisées, expurgés de secrets et de données personnelles ; aucun écran technique destiné à l’utilisateur ordinaire.


---

## 12. Qualité visuelle, responsive et recette obligatoire [C/P]

**Direction artistique [C].** Aspect de logiciel professionnel conçu sur mesure, cohérent avec Passage, sans esthétique générique de maquette IA. Conserver l’identité existante et la navigation horizontale Responsable sur grand écran ; la PR 61 introduit un menu compact jusqu'à 1320 px pour éviter les débordements. Hiérarchie typographique nette, alignements précis, espacements réguliers, icônes sobres, composants cohérents et textes courts. Éviter dégradés décoratifs, halos, effets glassmorphism, cartes répétitives sans fonction, illustrations artificielles et surenchère de badges. Aucun élément factice.

**Zéro bordure colorée [C].** Aucune bordure chromatique sur carte, champ, bouton, tableau, dialogue, scanner ou état de succès/erreur, y compris survol, sélection et focus. Utiliser des séparateurs neutres (gris, noir, blanc), ou aucune bordure. Les accents verts de l’identité peuvent rester dans les textes, icônes ou fonds, jamais sur les bordures. Garder un focus clavier clairement visible avec un contour neutre contrasté ; succès, erreur et attente restent compréhensibles sans couleur seule.

**Amélioration majeure Agent [C].** Reconcevoir l’écran opérationnel autour du scanner continu : caméra prioritaire, point confirmé en en-tête compact, portrait lisible, confirmation/refus immédiatement accessibles d’une main, retour automatique au scan. Préparation et file en arrière-plan de l’interface, état réseau simple et aide sans téléphone disponible en ligne. Aucun panneau de diagnostic ni statistiques décoratives. Éprouver la lisibilité en extérieur et la rapidité aux heures de pointe.

**Amélioration majeure Parent [C].** Concevoir un espace familial professionnel, clair et rassurant : sélection intuitive de l’enfant, établissement/classe si autorisés, dernier passage et chronologie détaillée, filtres simples, alertes et rectifications distinctes. Prioriser l’information utile, pas les tableaux de bord décoratifs. Ne jamais faire passer un passage enregistré pour une preuve de présence toute la journée.

**Responsive intégral [C/P].** Tous les rôles, pages et états doivent s’adapter au téléphone, à la tablette, au portable et au grand écran, en portrait et paysage. Vérifier au minimum 320, 375, 768, 1024 et 1440 px [P], sans débordement horizontal global, contenu tronqué ni action inaccessible. Grilles adaptatives, menus accessibles, tableaux adaptés avec défilement local si nécessaire, cibles tactiles d’environ 44 px [P], contraste et zoom 200 % avec navigation utilisable.

**Recette UI/UX bloquante [C/P].** Pour F0–F6, contrôler les droits et le vocabulaire de chaque écran, tous les états réseau/erreur/chargement, l’absence de bordure colorée (y compris focus), les tailles d’écran et les interactions clavier/tactiles. Capturer les interfaces Agent et Parent sur mobile, tablette et desktop ; vérifier les parcours réels, pas uniquement les captures. F3/F4 ne sont pas terminés sans cette amélioration visuelle et ergonomique. F6 vérifie toutes les interfaces. Les seuils et tailles proposés sont des critères de test, pas des obligations supplémentaires du recruteur.
