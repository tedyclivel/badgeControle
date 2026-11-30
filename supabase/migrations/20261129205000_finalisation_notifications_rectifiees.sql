create or replace function public.terminer_notification(p_school uuid,p_message uuid,p_claim uuid,p_succes boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;
begin
  if p_succes is null then raise exception 'Résultat invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type='MISSING' and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type='MISSING' and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

