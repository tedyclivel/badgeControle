-- Préserver les rattachements multi-établissements dans les fonctions récentes.
create or replace view public.parent_messages with(security_invoker=false) as
select id,student_id,anomaly_id,day,kind,text,status,suppression_reason,created_at,processed_at,read_at
from public.outgoing_messages where parent_id=auth.uid() and public.current_user_is_parent_of(student_id);

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='RECTIFICATION' and (a.type<>'MISSING' or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status in ('PENDING','SIMULATED')))
    order by (select count(*) from public.outgoing_messages m
      where m.school_id=a.school_id and m.student_id=a.student_id and m.parent_id=ps.parent_id
        and m.day=v_day and m.status in ('PENDING','SIMULATED','FAILED')),
      (select max(m.created_at) from public.outgoing_messages m
      where m.school_id=a.school_id and m.student_id=a.student_id and m.parent_id=ps.parent_id
        and m.status in ('PENDING','SIMULATED','FAILED')) asc nulls first, ps.parent_id
  loop
    if exists(select 1 from public.outgoing_messages where anomaly_id=a.id and parent_id=v_parent.parent_id and kind=p_kind) then continue; end if;
    select count(*) into v_total from public.outgoing_messages
      where school_id=a.school_id and student_id=a.student_id and day=v_day
        and status in ('PENDING','SIMULATED','FAILED');
    insert into public.outgoing_messages(school_id,student_id,parent_id,anomaly_id,day,kind,text,status,suppression_reason)
      values(a.school_id,a.student_id,v_parent.parent_id,a.id,v_day,p_kind,
        case when p_kind='RECTIFICATION' then 'Une situation précédemment signalée a été rectifiée. Consultez votre espace ou contactez l’établissement.'
          else 'Une situation nécessite votre attention. Veuillez contacter l’établissement.' end,
        case when v_total<v_limit then 'PENDING'::public.outgoing_message_status else 'SUPPRESSED'::public.outgoing_message_status end,
        case when v_total<v_limit then null else 'Plafond quotidien atteint' end)
      on conflict(anomaly_id,parent_id,kind) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.reserver_notifications(p_school uuid,p_limit integer default 20)
returns table(message_id uuid,recipient_id uuid,claim_id uuid,message_text text)
language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Destinataire non autorisé',claim_token=null,claimed_at=null
    where m.school_id=p_school and m.status in ('PENDING','FAILED') and not exists(
      select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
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

create or replace function public.terminer_notification(p_school uuid,p_message uuid,p_claim uuid,p_succes boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;
begin
  if p_succes is null then raise exception 'Résultat invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type='MISSING' and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type='MISSING' and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

