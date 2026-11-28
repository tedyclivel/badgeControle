-- Alertes et rectifications sont des messages distincts et idempotents.
alter table public.outgoing_messages add column kind text not null default 'ANOMALY'
  check(kind in ('ANOMALY','RECTIFICATION'));
alter table public.outgoing_messages drop constraint outgoing_messages_anomaly_id_parent_id_key;
alter table public.outgoing_messages add unique(anomaly_id,parent_id,kind);
alter table public.outgoing_messages add column claim_token uuid;
alter table public.outgoing_messages add column claimed_at timestamptz;
alter table public.outgoing_messages add column processed_at timestamptz;

create function public.preparer_notification(p_anomaly uuid,p_kind text)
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
    join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status in ('PENDING','SIMULATED')))
    order by ps.parent_id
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
create or replace function public.preparer_messages_anomalie(anomaly_uuid uuid)
returns integer language sql security definer set search_path=pg_catalog as $fn$
  select public.preparer_notification(anomaly_uuid,'ANOMALY');
$fn$;
create function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED' and new.type='MISSING' then
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;
create trigger anomalies_notifier_rectification after update of status on public.anomalies
  for each row execute function public.notifier_parents_apres_rectification();

-- Contrat de worker : réservation atomique, bail court et identifiant stable.
-- Aucune donnée de contact réelle n'est nécessaire au fournisseur simulé.
create function public.reserver_notifications(p_school uuid,p_limit integer default 20)
returns table(message_id uuid,recipient_id uuid,claim_id uuid,message_text text)
language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Limite invalide' using errcode='22023'; end if;
  update public.outgoing_messages m set status='SUPPRESSED',suppression_reason='Destinataire non autorisé',claim_token=null,claimed_at=null
    where m.school_id=p_school and m.status='PENDING' and not exists(
      select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT');
  return query with candidates as (
    select m.id from public.outgoing_messages m where m.school_id=p_school and m.status='PENDING'
      and (m.claimed_at is null or m.claimed_at<now()-interval '5 minutes')
      order by m.created_at,m.id limit p_limit for update skip locked
  )
  update public.outgoing_messages m set claim_token=gen_random_uuid(),claimed_at=now()
    from candidates c where m.id=c.id
    returning m.id,m.parent_id,m.claim_token,m.text;
end;
$fn$;
create function public.terminer_notification(p_school uuid,p_message uuid,p_claim uuid,p_succes boolean)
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
    processed_at=now(),claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

create view public.parent_messages with(security_invoker=false) as
  select id,student_id,anomaly_id,day,kind,text,status,suppression_reason,created_at,processed_at
    from public.outgoing_messages where parent_id=auth.uid() and public.current_user_is_parent_of(student_id);
revoke all on public.parent_messages from public,anon,authenticated;
grant select on public.parent_messages to authenticated;

revoke execute on function public.preparer_notification(uuid,text),public.preparer_messages_anomalie(uuid),
  public.notifier_parents_apres_rectification(),public.reserver_notifications(uuid,integer),
  public.terminer_notification(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.reserver_notifications(uuid,integer),public.terminer_notification(uuid,uuid,uuid,boolean) to service_role;
