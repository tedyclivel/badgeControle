-- Traitement automatique du fournisseur simulé uniquement.
create function public.traiter_notifications_simulees()
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare s record; m record; n integer:=0;
begin
  if not pg_try_advisory_xact_lock(741902,7) then return 0; end if;
  for s in select distinct school_id from public.outgoing_messages
    where status='PENDING' or (status='FAILED' and attempt_count<3 and next_attempt_at<=now())
    order by school_id
  loop
    for m in select * from public.reserver_notifications(s.school_id,100)
    loop
      if public.terminer_notification(s.school_id,m.message_id,m.claim_id,true) then n:=n+1; end if;
    end loop;
  end loop;
  return n;
end;
$fn$;
revoke all on function public.traiter_notifications_simulees() from public,anon,authenticated;
grant execute on function public.traiter_notifications_simulees() to service_role;
select cron.schedule('passage-notifications-simulation','* * * * *','select public.traiter_notifications_simulees()');
