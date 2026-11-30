create or replace function public.reserver_notifications(p_school uuid,p_limit integer default 20)
returns table(message_id uuid,recipient_id uuid,claim_id uuid,message_text text)
language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Destinataire non autorisé',claim_token=null,claimed_at=null
    where m.school_id=p_school and m.status in ('PENDING','FAILED') and not exists(
      select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT');
  update public.outgoing_messages m set status='FAILED',processed_at=now(),claim_token=null,claimed_at=null,next_attempt_at=null
    where m.school_id=p_school and m.status='PENDING' and m.attempt_count>=3
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes');
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
    where m.school_id=p_school and m.kind='ANOMALY' and m.status in ('PENDING','FAILED')
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes')
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type='MISSING' and a.status='RESOLVED');
  return query with candidates as (
    select m.id from public.outgoing_messages m where m.school_id=p_school and m.attempt_count<3 and (m.status='PENDING' or (m.status='FAILED' and m.attempt_count<3 and m.next_attempt_at<=now()))
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes')
      order by m.created_at,m.id limit p_limit for update skip locked
  )
  update public.outgoing_messages m set status='PENDING',claim_token=gen_random_uuid(),claimed_at=now(),attempt_count=m.attempt_count+1
    from candidates c where m.id=c.id
    returning m.id,m.parent_id,m.claim_token,m.text;
end;
$fn$;
