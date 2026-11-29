-- Correctifs issus de l'audit de conformité : aucune acceptation sans contrôle visuel.
update public.schools set visual_control_required=true where not visual_control_required;
alter table public.schools add constraint schools_visual_control_required_check check(visual_control_required);

create or replace function public.synchroniser_passage_visuel(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid,p_confirmed boolean,p_photo_version uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid;v_student uuid;v_current uuid;v_hash text;v_result text;v_old public.visual_control_events%rowtype;
begin
  select d.school_id into v_school from public.devices d join public.profiles p on p.id=d.agent_id and p.school_id=d.school_id
    where d.id=p_device_id and d.agent_id=p_agent_id and d.active and p.active and p.role='AGENT' for update of d;
  if not found then return 'DEVICE_UNAUTHORIZED';end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint_id and school_id=v_school and active) then return 'CHECKPOINT_INVALID';end if;
  select q.badge_id,b.student_id into v_current,v_student from public.qr_codes q join public.badges b on b.id=q.badge_id and b.school_id=q.school_id
    where q.id=p_qr_code_id and q.school_id=v_school;
  if not found then return 'QR_NOT_FOUND';end if;
  if p_local_event_id is null or p_local_time is null or not isfinite(p_local_time) then raise exception 'Événement invalide' using errcode='22023';end if;
  v_hash:=encode(extensions.digest(jsonb_build_array(p_qr_code_id,p_checkpoint_id,p_agent_id,extract(epoch from p_local_time),p_clock_offset_seconds,p_reference_id,p_confirmed,p_photo_version)::text,'sha256'),'hex');
  select * into v_old from public.visual_control_events where device_id=p_device_id and local_event_id=p_local_event_id;
  if found then
    if v_old.payload_hash<>v_hash then return 'EVENT_CONFLICT';end if;
    if v_old.result='ACCEPTED' then return 'ALREADY_SYNCED';end if;
    return v_old.result;
  end if;
  if exists(select 1 from public.passages where device_id=p_device_id and local_event_id=p_local_event_id) then return 'EVENT_CONFLICT';end if;
  if p_confirmed is null then return 'VISUAL_CONFIRMATION_REQUIRED';end if;
  if p_confirmed=false then v_result:='IDENTITY_MISMATCH';
  else
    select version into v_current from public.student_control_photos where school_id=v_school and student_id=v_student for share;
    if not found or p_photo_version is distinct from v_current then v_result:='PHOTO_UNAVAILABLE_OR_STALE';
    else v_result:=public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
    end if;
  end if;
  insert into public.visual_control_events(device_id,school_id,local_event_id,agent_id,qr_id,photo_version,confirmed,payload_hash,result)
    values(p_device_id,v_school,p_local_event_id,p_agent_id,p_qr_code_id,p_photo_version,p_confirmed,v_hash,v_result);
  return v_result;
end;
$fn$;

-- Un rejeu local signé peut être enregistré comme refus, jamais comme passage accepté.
-- Même ordre de verrouillage que la synchronisation normale (terminal, badge, QR).
create function public.synchroniser_rejeu_local(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid;v_badge uuid;v_status public.qr_code_status;
begin
  if p_local_event_id is null or p_local_time is null or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null and abs(p_clock_offset_seconds::bigint)>86400)
    then raise exception 'Événement invalide' using errcode='22023';end if;
  select d.school_id into v_school from public.devices d join public.profiles p
    on p.id=d.agent_id and p.school_id=d.school_id
    where d.id=p_device_id and d.agent_id=p_agent_id and d.active and p.active and p.role='AGENT'
    for update of d;
  if not found then return 'DEVICE_UNAUTHORIZED';end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint_id and school_id=v_school and active)
    then return 'CHECKPOINT_INVALID';end if;
  if exists(select 1 from public.visual_control_events where device_id=p_device_id and local_event_id=p_local_event_id)
    or exists(select 1 from public.passages where device_id=p_device_id and local_event_id=p_local_event_id and validation_status='ACCEPTED')
    then return 'EVENT_CONFLICT';end if;
  select badge_id into v_badge from public.qr_codes where id=p_qr_code_id and school_id=v_school;
  if not found then return 'QR_NOT_FOUND';end if;
  perform 1 from public.badges where id=v_badge and school_id=v_school for update;
  select status into v_status from public.qr_codes where id=p_qr_code_id and school_id=v_school for update;
  if v_status is distinct from 'CONSUMED'::public.qr_code_status then return 'REPLAY_NOT_CONFIRMED';end if;
  return public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
end;
$fn$;
revoke all on function public.synchroniser_rejeu_local(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.synchroniser_rejeu_local(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid) to service_role;

-- Messages compréhensibles sans donnée nominative, lieu exact ni diagnostic sensible.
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
    order by ps.parent_id
  loop
    if exists(select 1 from public.outgoing_messages where anomaly_id=a.id and parent_id=v_parent.parent_id and kind=p_kind) then continue; end if;
    select count(*) into v_total from public.outgoing_messages
      where school_id=a.school_id and student_id=a.student_id and day=v_day
        and status in ('PENDING','SIMULATED','FAILED');
    insert into public.outgoing_messages(school_id,student_id,parent_id,anomaly_id,day,kind,text,status,suppression_reason)
      values(a.school_id,a.student_id,v_parent.parent_id,a.id,v_day,p_kind,
        case when p_kind='RECTIFICATION' then 'Une situation précédemment signalée a été rectifiée. Consultez votre espace ou contactez l’établissement.'
          else case a.type::text
          when 'MISSING' then 'Un passage attendu de votre enfant n’a pas été enregistré. Contactez l’établissement si nécessaire.'
          when 'OUTSIDE_WINDOW' then 'Un passage de votre enfant a été enregistré en dehors du créneau prévu.'
          when 'UNEXPECTED_CHECKPOINT' then 'Un passage de votre enfant a été enregistré à un point de contrôle non prévu.'
          when 'DUPLICATE_SCAN' then 'Le badge de votre enfant a été présenté plusieurs fois à bref intervalle.'
          when 'UNRELIABLE_CLOCK' then 'L’heure d’un passage de votre enfant doit être vérifiée par l’établissement.'
          when 'QR_DUPLICATION' then 'Le badge de votre enfant a fait l’objet d’une nouvelle présentation après utilisation.'
          else 'Un passage de votre enfant nécessite une vérification par l’établissement.' end end,
        case when v_total<v_limit then 'PENDING'::public.outgoing_message_status else 'SUPPRESSED'::public.outgoing_message_status end,
        case when v_total<v_limit then null else 'Plafond quotidien atteint' end)
      on conflict(anomaly_id,parent_id,kind) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;
