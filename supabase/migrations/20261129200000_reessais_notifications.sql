-- Réessais bornés, sans créer un nouveau message ni consommer un second quota.
alter table public.outgoing_messages add column attempt_count integer not null default 0 check(attempt_count>=0);
alter table public.outgoing_messages add column next_attempt_at timestamptz;
update public.outgoing_messages set next_attempt_at=now() where status='FAILED';
create or replace function public.reserver_notifications(p_school uuid,p_limit integer default 20)
returns table(message_id uuid,recipient_id uuid,claim_id uuid,message_text text)
language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Destinataire non autorisé',claim_token=null,claimed_at=null
    where m.school_id=p_school and m.status in ('PENDING','FAILED') and not exists(
      select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT');
  return query with candidates as (
    select m.id from public.outgoing_messages m where m.school_id=p_school and (m.status='PENDING' or (m.status='FAILED' and m.attempt_count<3 and m.next_attempt_at<=now()))
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes')
      order by m.created_at,m.id limit p_limit for update skip locked
  )
  update public.outgoing_messages m set status='PENDING',claim_token=gen_random_uuid(),claimed_at=now(),attempt_count=m.attempt_count+1
    from candidates c where m.id=c.id
    returning m.id,m.parent_id,m.claim_token,m.text;
end;
$fn$;
create or replace function public.terminer_notification(p_school uuid,p_message uuid,p_claim uuid,p_succes boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;
begin
  if p_succes is null then raise exception 'Résultat invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set
    status=case when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

