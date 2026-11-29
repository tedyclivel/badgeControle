# Restitution Afric’Éduc — Passage

## Avant l'entretien
- Installer les dépendances et images Docker avec Internet, puis vérifier le lancement local sans Internet selon README.
- Utiliser uniquement les fixtures fictives. Préparer deux appareils, portraits de démonstration et comptes des trois rôles.
- Vérifier la CI du commit livré, relire DECISIONS.md et JOURNAL-IA.md. Ne pas présenter les tests simulés comme des essais physiques.

## 0–10 min : démonstration
- 0–2 : besoin, rôles et architecture React/Supabase.
- 2–5 : responsable, badge dynamique, agent, contrôle visuel, file locale et reprise.
- 5–8 : anomalies, cron, parent et isolation.
- 8–10 : synthèse sans clé, limites et résultats vérifiés.
Préparer les sept scénarios du sujet (voir DEMONSTRATION.md), sans prétendre les avoir exécutés. Préparer les fenêtres de cron à l'avance.

## 10–20 min : questions techniques
- Pourquoi Supabase ? Auth, PostgreSQL, RLS et migrations reproductibles.
- Pourquoi le QR signé ? Authenticité, expiration et usage unique ; une photo avant consommation reste valide, d'où le portrait et la confirmation humaine.
- Pourquoi un UUID local stable ? Idempotence même après perte de l'acquittement.
- Comment gérer +2 h ? Conserver l'heure brute, la réception et la référence de correction ; signaler l'heure non fiable.
- Pourquoi pg_cron ? Détecter un événement absent sans écran ouvert.
- Comment éviter les chiffres inventés ? Calcul SQL, sortie contrainte, validation, repli déterministe.
- Comment isoler les parents ? RLS et rattachements vérifiés côté serveur.
- Expliquer les contributions réelles du candidat et de ChatGPT à partir du journal, sans inventer d'attribution.

## 20–30 min : modification en direct
S'entraîner personnellement à modifier un plafond de notifications, ajouter un cas de test QR expiré ou modifier un libellé d'erreur. Localiser la règle, expliquer l'invariant, écrire le test, modifier le code, relancer le test ciblé. Ces exercices ne préjugent pas de la demande réelle du recruteur.

## Remise
- [ ] Dépôt public et historique
- [ ] CI verte sur la révision remise
- [ ] README, DECISIONS, JOURNAL-IA relus
- [ ] Vidéo technique <= 6 min : lien à fournir
- [ ] Capsule 60–90 s : lien à fournir
- [ ] Tester les deux liens en navigation privée sans connexion au compte
- [ ] Envoyer les sept livrables dans un seul courriel avant l'échéance

Les liens vidéo n'ont pas été fournis : leur accessibilité n'est pas vérifiable. Aucun envoi au recruteur n'est attesté.
