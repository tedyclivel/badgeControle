-- L0 : aucune consommation d'un QR par une RPC client sans preuve vérifiée.
-- L'ancienne fonction est conservée pour la compatibilité des migrations et
-- les tests internes, mais seul le propriétaire de la fonction peut l'appeler.
revoke execute on function public.consommer_code_qr(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- La préparation des notifications est déclenchée par le serveur uniquement.
revoke execute on function public.preparer_messages_anomalie(uuid)
  from public, anon, authenticated;
revoke execute on function public.notifier_parents_apres_anomalie()
  from public, anon, authenticated;

-- Le point d'entrée de synchronisation n'est accessible qu'au serveur.
revoke execute on function public.synchroniser_passage_serveur(uuid, uuid, uuid, uuid, uuid, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.synchroniser_passage_serveur(uuid, uuid, uuid, uuid, uuid, timestamptz, integer)
  to service_role;
