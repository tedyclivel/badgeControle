-- Annuler les alertes de passage manquant non encore transmises.
create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED' and new.type='MISSING' then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED') and claim_token is null;
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;
