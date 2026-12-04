-- Corriger les interactions entre versions d'itinéraires, exceptions et notifications.
-- Les exceptions suspendent le planning ; elles ne masquent pas les incidents de sécurité.

create or replace function public.detecter_anomalies_passage()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
declare
  v_timezone text; v_day date; v_time time;
  v_window public.time_windows%rowtype;
  v_resolved record;
begin
  if new.validation_status<>'ACCEPTED' then return new; end if;
  select timezone into v_timezone from public.schools where id=new.school_id;
  v_day := (case when new.clock_status='UNRELIABLE' or new.effective_time is null
    then new.server_received_at else new.effective_time end at time zone v_timezone)::date;
  perform public.verrouiller_jour_eleve(new.school_id,new.student_id,v_day);
  if new.clock_status='UNRELIABLE' or new.effective_time is null then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNRELIABLE_CLOCK','clock:'||new.id)
      on conflict do nothing;
    return new;
  end if;
  if exists(select 1 from public.passages p where p.school_id=new.school_id
      and p.student_id=new.student_id and p.id<>new.id and p.validation_status='ACCEPTED'
      and p.clock_status<>'UNRELIABLE'
      and abs(extract(epoch from p.effective_time-new.effective_time))<60) then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'DUPLICATE_SCAN','duplicate:'||new.id)
      on conflict do nothing;
  end if;
  if exists(select 1 from public.schedule_exceptions e where e.school_id=new.school_id
      and e.day=v_day and (e.student_id is null or e.student_id=new.student_id)) then return new; end if;
  v_time := (new.effective_time at time zone v_timezone)::time;
  -- Privilégier une fenêtre applicable et effectivement respectée.
  select w.* into v_window from public.itineraries i join public.time_windows w
    on w.itinerary_id=i.id and w.school_id=i.school_id
    where i.school_id=new.school_id and i.student_id=new.student_id
    and new.effective_time>=i.recorded_from and (i.recorded_until is null or new.effective_time<i.recorded_until)
    and v_day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
    and not exists (
      select 1
      from public.itineraries newer
      where newer.school_id=i.school_id
        and newer.student_id=i.student_id
        and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
        and new.effective_time>=newer.recorded_from
        and (newer.recorded_until is null or new.effective_time<newer.recorded_until)
        and v_day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
    )
    and extract(isodow from v_day)::smallint=any(w.weekdays)
    and w.checkpoint_id=new.checkpoint_id
    order by (v_time between w.starts_at and w.ends_at) desc,
      least(abs(extract(epoch from (v_time-w.starts_at))),abs(extract(epoch from (v_time-w.ends_at)))),
      i.recorded_from desc,i.id desc,w.position
    limit 1;
  if not found then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNEXPECTED_CHECKPOINT','unexpected:'||new.id)
      on conflict do nothing;
  elsif v_time not between v_window.starts_at and v_window.ends_at then
    insert into public.anomalies(school_id,student_id,passage_id,time_window_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_window.id,v_day,'OUTSIDE_WINDOW','outside:'||new.id)
      on conflict do nothing;
  else
    -- Ne jamais effacer une anomalie déjà notifiée : conserver son identité,
    -- l'heure de résolution, le passage justificatif et le motif d'audit.
    for v_resolved in update public.anomalies set status='RESOLVED',resolved_at=now(),passage_id=new.id
      where school_id=new.school_id and student_id=new.student_id and day=v_day
        and time_window_id=v_window.id and type='MISSING' and status='OPEN'
      returning id loop
      insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
        values(new.school_id,new.agent_id,'MISSING_RESOLVED','anomaly',v_resolved.id,
          jsonb_build_object('reason','LATE_SYNC_VALID_PASSAGE','passage_id',new.id));
    end loop;
  end if;
  return new;
end;
$fn$;

create or replace function public.configurer_itineraire(p_student uuid,p_start date,p_end date,p_windows jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;r record;v_point uuid;v_start time;v_end time;v_days smallint[];
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  if p_start is null or not isfinite(p_start) or (p_end is not null and (not isfinite(p_end) or p_end<p_start))
    or p_windows is null or jsonb_typeof(p_windows)<>'array' then raise exception 'Itinéraire invalide' using errcode='22023';end if;
  if jsonb_array_length(p_windows) not between 1 and 20 then raise exception 'Itinéraire invalide' using errcode='22023';end if;
  insert into public.itineraries(school_id,student_id,valid_from,valid_until,recorded_from) values(v_school,p_student,p_start,p_end,clock_timestamp()) returning id into v_id;
  for r in select value,ordinality from jsonb_array_elements(p_windows) with ordinality loop
    if jsonb_typeof(r.value)<>'object' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
    if (select count(*) from jsonb_object_keys(r.value))<>4
      or jsonb_typeof(r.value->'pointId') is distinct from 'string'
      or (r.value->>'pointId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}create or replace function public.synchroniser_passage_serveur(
  p_local_event_id uuid,
  p_qr_code_id uuid,
  p_device_id uuid,
  p_checkpoint_id uuid,
  p_agent_id uuid,
  p_local_time timestamptz,
  p_clock_offset_seconds integer,
  p_reference_id uuid
)
returns public.sync_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  v_school uuid;
  c public.qr_codes%rowtype;
  b public.badges%rowtype;
  v_old public.passages%rowtype;
  v_ref public.device_clock_references%rowtype;
  v_result public.sync_result;
  v_status public.passage_validation_status;
  v_clock public.clock_status := 'UNRELIABLE';
  v_effective timestamptz;
  v_received timestamptz := clock_timestamp();
  v_offset integer;
  v_hash text;
  v_passage uuid;
  v_timezone text;
  v_day date;
begin
  if p_local_event_id is null
    or p_qr_code_id is null
    or p_local_time is null
    or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null
      and abs(p_clock_offset_seconds::bigint) > 86400) then
    raise exception 'Événement invalide' using errcode = '22023';
  end if;

  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés avant l'acquittement d'un rejeu.
  select d.school_id
  into v_school
  from public.devices d
  join public.profiles p
    on p.id = d.agent_id
   and p.school_id = d.school_id
  where d.id = p_device_id
    and d.agent_id = p_agent_id
    and d.active
    and p.active
    and p.role = 'AGENT'
  for update of d;

  if not found then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = p_checkpoint_id
      and school_id = v_school
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  v_hash := encode(
    extensions.digest(
      jsonb_build_object(
        'version', 1,
        'event', p_local_event_id,
        'qr', p_qr_code_id,
        'device', p_device_id,
        'checkpoint', p_checkpoint_id,
        'agent', p_agent_id,
        'local_epoch', extract(epoch from p_local_time),
        'offset_claim', p_clock_offset_seconds,
        'reference', p_reference_id
      )::text,
      'sha256'
    ),
    'hex'
  );

  select *
  into v_old
  from public.passages
  where device_id = p_device_id
    and local_event_id = p_local_event_id;

  if found then
    if v_old.payload_hash <> v_hash or v_old.sync_result_code is null then
      return 'EVENT_CONFLICT';
    end if;
    if v_old.sync_result_code = 'ACCEPTED' then
      return 'ALREADY_SYNCED';
    end if;
    return v_old.sync_result_code;
  end if;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school;

  if not found then
    return 'QR_NOT_FOUND';
  end if;

  -- Même ordre de verrouillage que le cycle de vie des badges.
  select *
  into b
  from public.badges
  where id = c.badge_id
    and school_id = v_school
  for update;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school
  for update;

  if p_reference_id is not null then
    select *
    into v_ref
    from public.device_clock_references
    where id = p_reference_id
      and device_id = p_device_id
      and school_id = v_school
      and agent_id = p_agent_id;

    if found then
      v_effective := p_local_time - make_interval(secs => v_ref.offset_seconds);
      if v_effective >= v_ref.measured_at - interval '30 seconds'
        and v_effective <= v_ref.valid_until
        and v_effective <= v_received + interval '30 seconds'
        and v_received <= v_ref.valid_until + interval '7 days' then
        v_offset := v_ref.offset_seconds;
        v_clock := case
          when v_offset = 0 then 'TRUSTED'::public.clock_status
          else 'CORRECTED'::public.clock_status
        end;
      else
        v_effective := null;
      end if;
    end if;
  elsif abs(extract(epoch from p_local_time - v_received)) <= 30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective := v_received;
    v_clock := 'TRUSTED';
  end if;

  if b.status <> 'ACTIVE'
    or c.status = 'CANCELLED'
    or not exists (
      select 1
      from public.students
      where id = b.student_id
        and active
    ) then
    v_result := 'BADGE_INACTIVE';
    v_status := 'REJECTED';
  elsif c.status = 'CONSUMED' then
    v_result := 'QR_ALREADY_CONSUMED';
    v_status := 'REJECTED';
  elsif c.valid_from is null
    or c.valid_until is null
    or not isfinite(c.valid_from)
    or not isfinite(c.valid_until)
    or c.valid_until <> c.valid_from + interval '10 seconds' then
    -- QR_EXPIRED est un rejet définitif déjà compris par le client.
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  elsif v_clock = 'UNRELIABLE' then
    v_result := 'CLOCK_UNRELIABLE';
    v_status := 'REVIEW';
  elsif v_effective < c.valid_from or v_effective >= c.valid_until then
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = v_received,
        consumer_device_id = p_device_id,
        consumer_checkpoint_id = p_checkpoint_id
    where id = c.id;

    v_result := 'ACCEPTED';
    v_status := 'ACCEPTED';
  end if;

  insert into public.passages (
    school_id, student_id, badge_id, qr_code_id, checkpoint_id, device_id,
    agent_id, local_event_id, challenge_id, local_time, server_received_at,
    effective_time, clock_status, validation_status, sync_status, payload_hash,
    clock_reference_id, clock_offset_seconds, sync_result_code
  )
  values (
    v_school, b.student_id, b.id, c.id, p_checkpoint_id, p_device_id,
    p_agent_id, p_local_event_id, c.id, p_local_time, v_received,
    v_effective, v_clock, v_status, 'PROCESSED', v_hash,
    case when v_offset is not null then v_ref.id else null end,
    v_offset, v_result
  )
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone
  into v_timezone
  from public.schools
  where id = v_school;

  v_day := (coalesce(v_effective, v_received) at time zone v_timezone)::date;

  -- Les exceptions neutralisent le planning, pas les contrôles de sécurité.
  if v_result = 'CLOCK_UNRELIABLE' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school, b.student_id, v_passage, v_day,
      'UNRELIABLE_CLOCK', 'clock:' || v_passage
    )
    on conflict do nothing;
  elsif v_result = 'QR_ALREADY_CONSUMED' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school,
      b.student_id,
      v_passage,
      v_day,
      case
        when v_effective is not null
          and exists (
            select 1
            from public.passages p
            where p.badge_id = b.id
              and p.validation_status = 'ACCEPTED'
              and abs(extract(epoch from p.effective_time - v_effective)) < 60
          )
        then 'DUPLICATE_SCAN'::public.anomaly_type
        else 'QR_DUPLICATION'::public.anomaly_type
      end,
      'replay:' || v_passage
    )
    on conflict do nothing;
  end if;

  return v_result;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where (d.day+w.ends_at) at time zone s.timezone >= i.recorded_from
      and (i.recorded_until is null or (d.day+w.ends_at) at time zone s.timezone < i.recorded_until)
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      -- Une version plus récente remplace l'ancienne pour les instants qu'elle couvre.
      and not exists (
        select 1
        from public.itineraries newer
        where newer.school_id=i.school_id
          and newer.student_id=i.student_id
          and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
          and (d.day+w.ends_at) at time zone s.timezone >= newer.recorded_from
          and (newer.recorded_until is null
            or (d.day+w.ends_at) at time zone s.timezone < newer.recorded_until)
          and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
      )
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then return 0; end if;
  if p_kind='RECTIFICATION' and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status='SIMULATED'))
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

create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED'
    and new.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED');
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;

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
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED');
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
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

      or jsonb_typeof(r.value->'start') is distinct from 'string' or (r.value->>'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]create or replace function public.synchroniser_passage_serveur(
  p_local_event_id uuid,
  p_qr_code_id uuid,
  p_device_id uuid,
  p_checkpoint_id uuid,
  p_agent_id uuid,
  p_local_time timestamptz,
  p_clock_offset_seconds integer,
  p_reference_id uuid
)
returns public.sync_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  v_school uuid;
  c public.qr_codes%rowtype;
  b public.badges%rowtype;
  v_old public.passages%rowtype;
  v_ref public.device_clock_references%rowtype;
  v_result public.sync_result;
  v_status public.passage_validation_status;
  v_clock public.clock_status := 'UNRELIABLE';
  v_effective timestamptz;
  v_received timestamptz := clock_timestamp();
  v_offset integer;
  v_hash text;
  v_passage uuid;
  v_timezone text;
  v_day date;
begin
  if p_local_event_id is null
    or p_qr_code_id is null
    or p_local_time is null
    or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null
      and abs(p_clock_offset_seconds::bigint) > 86400) then
    raise exception 'Événement invalide' using errcode = '22023';
  end if;

  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés avant l'acquittement d'un rejeu.
  select d.school_id
  into v_school
  from public.devices d
  join public.profiles p
    on p.id = d.agent_id
   and p.school_id = d.school_id
  where d.id = p_device_id
    and d.agent_id = p_agent_id
    and d.active
    and p.active
    and p.role = 'AGENT'
  for update of d;

  if not found then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = p_checkpoint_id
      and school_id = v_school
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  v_hash := encode(
    extensions.digest(
      jsonb_build_object(
        'version', 1,
        'event', p_local_event_id,
        'qr', p_qr_code_id,
        'device', p_device_id,
        'checkpoint', p_checkpoint_id,
        'agent', p_agent_id,
        'local_epoch', extract(epoch from p_local_time),
        'offset_claim', p_clock_offset_seconds,
        'reference', p_reference_id
      )::text,
      'sha256'
    ),
    'hex'
  );

  select *
  into v_old
  from public.passages
  where device_id = p_device_id
    and local_event_id = p_local_event_id;

  if found then
    if v_old.payload_hash <> v_hash or v_old.sync_result_code is null then
      return 'EVENT_CONFLICT';
    end if;
    if v_old.sync_result_code = 'ACCEPTED' then
      return 'ALREADY_SYNCED';
    end if;
    return v_old.sync_result_code;
  end if;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school;

  if not found then
    return 'QR_NOT_FOUND';
  end if;

  -- Même ordre de verrouillage que le cycle de vie des badges.
  select *
  into b
  from public.badges
  where id = c.badge_id
    and school_id = v_school
  for update;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school
  for update;

  if p_reference_id is not null then
    select *
    into v_ref
    from public.device_clock_references
    where id = p_reference_id
      and device_id = p_device_id
      and school_id = v_school
      and agent_id = p_agent_id;

    if found then
      v_effective := p_local_time - make_interval(secs => v_ref.offset_seconds);
      if v_effective >= v_ref.measured_at - interval '30 seconds'
        and v_effective <= v_ref.valid_until
        and v_effective <= v_received + interval '30 seconds'
        and v_received <= v_ref.valid_until + interval '7 days' then
        v_offset := v_ref.offset_seconds;
        v_clock := case
          when v_offset = 0 then 'TRUSTED'::public.clock_status
          else 'CORRECTED'::public.clock_status
        end;
      else
        v_effective := null;
      end if;
    end if;
  elsif abs(extract(epoch from p_local_time - v_received)) <= 30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective := v_received;
    v_clock := 'TRUSTED';
  end if;

  if b.status <> 'ACTIVE'
    or c.status = 'CANCELLED'
    or not exists (
      select 1
      from public.students
      where id = b.student_id
        and active
    ) then
    v_result := 'BADGE_INACTIVE';
    v_status := 'REJECTED';
  elsif c.status = 'CONSUMED' then
    v_result := 'QR_ALREADY_CONSUMED';
    v_status := 'REJECTED';
  elsif c.valid_from is null
    or c.valid_until is null
    or not isfinite(c.valid_from)
    or not isfinite(c.valid_until)
    or c.valid_until <> c.valid_from + interval '10 seconds' then
    -- QR_EXPIRED est un rejet définitif déjà compris par le client.
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  elsif v_clock = 'UNRELIABLE' then
    v_result := 'CLOCK_UNRELIABLE';
    v_status := 'REVIEW';
  elsif v_effective < c.valid_from or v_effective >= c.valid_until then
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = v_received,
        consumer_device_id = p_device_id,
        consumer_checkpoint_id = p_checkpoint_id
    where id = c.id;

    v_result := 'ACCEPTED';
    v_status := 'ACCEPTED';
  end if;

  insert into public.passages (
    school_id, student_id, badge_id, qr_code_id, checkpoint_id, device_id,
    agent_id, local_event_id, challenge_id, local_time, server_received_at,
    effective_time, clock_status, validation_status, sync_status, payload_hash,
    clock_reference_id, clock_offset_seconds, sync_result_code
  )
  values (
    v_school, b.student_id, b.id, c.id, p_checkpoint_id, p_device_id,
    p_agent_id, p_local_event_id, c.id, p_local_time, v_received,
    v_effective, v_clock, v_status, 'PROCESSED', v_hash,
    case when v_offset is not null then v_ref.id else null end,
    v_offset, v_result
  )
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone
  into v_timezone
  from public.schools
  where id = v_school;

  v_day := (coalesce(v_effective, v_received) at time zone v_timezone)::date;

  -- Les exceptions neutralisent le planning, pas les contrôles de sécurité.
  if v_result = 'CLOCK_UNRELIABLE' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school, b.student_id, v_passage, v_day,
      'UNRELIABLE_CLOCK', 'clock:' || v_passage
    )
    on conflict do nothing;
  elsif v_result = 'QR_ALREADY_CONSUMED' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school,
      b.student_id,
      v_passage,
      v_day,
      case
        when v_effective is not null
          and exists (
            select 1
            from public.passages p
            where p.badge_id = b.id
              and p.validation_status = 'ACCEPTED'
              and abs(extract(epoch from p.effective_time - v_effective)) < 60
          )
        then 'DUPLICATE_SCAN'::public.anomaly_type
        else 'QR_DUPLICATION'::public.anomaly_type
      end,
      'replay:' || v_passage
    )
    on conflict do nothing;
  end if;

  return v_result;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where (d.day+w.ends_at) at time zone s.timezone >= i.recorded_from
      and (i.recorded_until is null or (d.day+w.ends_at) at time zone s.timezone < i.recorded_until)
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      -- Une version plus récente remplace l'ancienne pour les instants qu'elle couvre.
      and not exists (
        select 1
        from public.itineraries newer
        where newer.school_id=i.school_id
          and newer.student_id=i.student_id
          and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
          and (d.day+w.ends_at) at time zone s.timezone >= newer.recorded_from
          and (newer.recorded_until is null
            or (d.day+w.ends_at) at time zone s.timezone < newer.recorded_until)
          and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
      )
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then return 0; end if;
  if p_kind='RECTIFICATION' and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status='SIMULATED'))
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

create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED'
    and new.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED');
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;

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
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED');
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
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

      or jsonb_typeof(r.value->'end') is distinct from 'string' or (r.value->>'end') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]create or replace function public.synchroniser_passage_serveur(
  p_local_event_id uuid,
  p_qr_code_id uuid,
  p_device_id uuid,
  p_checkpoint_id uuid,
  p_agent_id uuid,
  p_local_time timestamptz,
  p_clock_offset_seconds integer,
  p_reference_id uuid
)
returns public.sync_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  v_school uuid;
  c public.qr_codes%rowtype;
  b public.badges%rowtype;
  v_old public.passages%rowtype;
  v_ref public.device_clock_references%rowtype;
  v_result public.sync_result;
  v_status public.passage_validation_status;
  v_clock public.clock_status := 'UNRELIABLE';
  v_effective timestamptz;
  v_received timestamptz := clock_timestamp();
  v_offset integer;
  v_hash text;
  v_passage uuid;
  v_timezone text;
  v_day date;
begin
  if p_local_event_id is null
    or p_qr_code_id is null
    or p_local_time is null
    or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null
      and abs(p_clock_offset_seconds::bigint) > 86400) then
    raise exception 'Événement invalide' using errcode = '22023';
  end if;

  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés avant l'acquittement d'un rejeu.
  select d.school_id
  into v_school
  from public.devices d
  join public.profiles p
    on p.id = d.agent_id
   and p.school_id = d.school_id
  where d.id = p_device_id
    and d.agent_id = p_agent_id
    and d.active
    and p.active
    and p.role = 'AGENT'
  for update of d;

  if not found then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = p_checkpoint_id
      and school_id = v_school
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  v_hash := encode(
    extensions.digest(
      jsonb_build_object(
        'version', 1,
        'event', p_local_event_id,
        'qr', p_qr_code_id,
        'device', p_device_id,
        'checkpoint', p_checkpoint_id,
        'agent', p_agent_id,
        'local_epoch', extract(epoch from p_local_time),
        'offset_claim', p_clock_offset_seconds,
        'reference', p_reference_id
      )::text,
      'sha256'
    ),
    'hex'
  );

  select *
  into v_old
  from public.passages
  where device_id = p_device_id
    and local_event_id = p_local_event_id;

  if found then
    if v_old.payload_hash <> v_hash or v_old.sync_result_code is null then
      return 'EVENT_CONFLICT';
    end if;
    if v_old.sync_result_code = 'ACCEPTED' then
      return 'ALREADY_SYNCED';
    end if;
    return v_old.sync_result_code;
  end if;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school;

  if not found then
    return 'QR_NOT_FOUND';
  end if;

  -- Même ordre de verrouillage que le cycle de vie des badges.
  select *
  into b
  from public.badges
  where id = c.badge_id
    and school_id = v_school
  for update;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school
  for update;

  if p_reference_id is not null then
    select *
    into v_ref
    from public.device_clock_references
    where id = p_reference_id
      and device_id = p_device_id
      and school_id = v_school
      and agent_id = p_agent_id;

    if found then
      v_effective := p_local_time - make_interval(secs => v_ref.offset_seconds);
      if v_effective >= v_ref.measured_at - interval '30 seconds'
        and v_effective <= v_ref.valid_until
        and v_effective <= v_received + interval '30 seconds'
        and v_received <= v_ref.valid_until + interval '7 days' then
        v_offset := v_ref.offset_seconds;
        v_clock := case
          when v_offset = 0 then 'TRUSTED'::public.clock_status
          else 'CORRECTED'::public.clock_status
        end;
      else
        v_effective := null;
      end if;
    end if;
  elsif abs(extract(epoch from p_local_time - v_received)) <= 30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective := v_received;
    v_clock := 'TRUSTED';
  end if;

  if b.status <> 'ACTIVE'
    or c.status = 'CANCELLED'
    or not exists (
      select 1
      from public.students
      where id = b.student_id
        and active
    ) then
    v_result := 'BADGE_INACTIVE';
    v_status := 'REJECTED';
  elsif c.status = 'CONSUMED' then
    v_result := 'QR_ALREADY_CONSUMED';
    v_status := 'REJECTED';
  elsif c.valid_from is null
    or c.valid_until is null
    or not isfinite(c.valid_from)
    or not isfinite(c.valid_until)
    or c.valid_until <> c.valid_from + interval '10 seconds' then
    -- QR_EXPIRED est un rejet définitif déjà compris par le client.
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  elsif v_clock = 'UNRELIABLE' then
    v_result := 'CLOCK_UNRELIABLE';
    v_status := 'REVIEW';
  elsif v_effective < c.valid_from or v_effective >= c.valid_until then
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = v_received,
        consumer_device_id = p_device_id,
        consumer_checkpoint_id = p_checkpoint_id
    where id = c.id;

    v_result := 'ACCEPTED';
    v_status := 'ACCEPTED';
  end if;

  insert into public.passages (
    school_id, student_id, badge_id, qr_code_id, checkpoint_id, device_id,
    agent_id, local_event_id, challenge_id, local_time, server_received_at,
    effective_time, clock_status, validation_status, sync_status, payload_hash,
    clock_reference_id, clock_offset_seconds, sync_result_code
  )
  values (
    v_school, b.student_id, b.id, c.id, p_checkpoint_id, p_device_id,
    p_agent_id, p_local_event_id, c.id, p_local_time, v_received,
    v_effective, v_clock, v_status, 'PROCESSED', v_hash,
    case when v_offset is not null then v_ref.id else null end,
    v_offset, v_result
  )
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone
  into v_timezone
  from public.schools
  where id = v_school;

  v_day := (coalesce(v_effective, v_received) at time zone v_timezone)::date;

  -- Les exceptions neutralisent le planning, pas les contrôles de sécurité.
  if v_result = 'CLOCK_UNRELIABLE' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school, b.student_id, v_passage, v_day,
      'UNRELIABLE_CLOCK', 'clock:' || v_passage
    )
    on conflict do nothing;
  elsif v_result = 'QR_ALREADY_CONSUMED' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school,
      b.student_id,
      v_passage,
      v_day,
      case
        when v_effective is not null
          and exists (
            select 1
            from public.passages p
            where p.badge_id = b.id
              and p.validation_status = 'ACCEPTED'
              and abs(extract(epoch from p.effective_time - v_effective)) < 60
          )
        then 'DUPLICATE_SCAN'::public.anomaly_type
        else 'QR_DUPLICATION'::public.anomaly_type
      end,
      'replay:' || v_passage
    )
    on conflict do nothing;
  end if;

  return v_result;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where (d.day+w.ends_at) at time zone s.timezone >= i.recorded_from
      and (i.recorded_until is null or (d.day+w.ends_at) at time zone s.timezone < i.recorded_until)
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      -- Une version plus récente remplace l'ancienne pour les instants qu'elle couvre.
      and not exists (
        select 1
        from public.itineraries newer
        where newer.school_id=i.school_id
          and newer.student_id=i.student_id
          and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
          and (d.day+w.ends_at) at time zone s.timezone >= newer.recorded_from
          and (newer.recorded_until is null
            or (d.day+w.ends_at) at time zone s.timezone < newer.recorded_until)
          and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
      )
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then return 0; end if;
  if p_kind='RECTIFICATION' and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status='SIMULATED'))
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

create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED'
    and new.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED');
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;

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
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED');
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
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;

      or jsonb_typeof(r.value->'weekdays') is distinct from 'array' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
    if jsonb_array_length(r.value->'weekdays') not between 1 and 7
      or exists(select 1 from jsonb_array_elements(r.value->'weekdays') d where jsonb_typeof(d)<>'number' or d::text !~ '^[1-7]create or replace function public.synchroniser_passage_serveur(
  p_local_event_id uuid,
  p_qr_code_id uuid,
  p_device_id uuid,
  p_checkpoint_id uuid,
  p_agent_id uuid,
  p_local_time timestamptz,
  p_clock_offset_seconds integer,
  p_reference_id uuid
)
returns public.sync_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  v_school uuid;
  c public.qr_codes%rowtype;
  b public.badges%rowtype;
  v_old public.passages%rowtype;
  v_ref public.device_clock_references%rowtype;
  v_result public.sync_result;
  v_status public.passage_validation_status;
  v_clock public.clock_status := 'UNRELIABLE';
  v_effective timestamptz;
  v_received timestamptz := clock_timestamp();
  v_offset integer;
  v_hash text;
  v_passage uuid;
  v_timezone text;
  v_day date;
begin
  if p_local_event_id is null
    or p_qr_code_id is null
    or p_local_time is null
    or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null
      and abs(p_clock_offset_seconds::bigint) > 86400) then
    raise exception 'Événement invalide' using errcode = '22023';
  end if;

  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés avant l'acquittement d'un rejeu.
  select d.school_id
  into v_school
  from public.devices d
  join public.profiles p
    on p.id = d.agent_id
   and p.school_id = d.school_id
  where d.id = p_device_id
    and d.agent_id = p_agent_id
    and d.active
    and p.active
    and p.role = 'AGENT'
  for update of d;

  if not found then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = p_checkpoint_id
      and school_id = v_school
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  v_hash := encode(
    extensions.digest(
      jsonb_build_object(
        'version', 1,
        'event', p_local_event_id,
        'qr', p_qr_code_id,
        'device', p_device_id,
        'checkpoint', p_checkpoint_id,
        'agent', p_agent_id,
        'local_epoch', extract(epoch from p_local_time),
        'offset_claim', p_clock_offset_seconds,
        'reference', p_reference_id
      )::text,
      'sha256'
    ),
    'hex'
  );

  select *
  into v_old
  from public.passages
  where device_id = p_device_id
    and local_event_id = p_local_event_id;

  if found then
    if v_old.payload_hash <> v_hash or v_old.sync_result_code is null then
      return 'EVENT_CONFLICT';
    end if;
    if v_old.sync_result_code = 'ACCEPTED' then
      return 'ALREADY_SYNCED';
    end if;
    return v_old.sync_result_code;
  end if;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school;

  if not found then
    return 'QR_NOT_FOUND';
  end if;

  -- Même ordre de verrouillage que le cycle de vie des badges.
  select *
  into b
  from public.badges
  where id = c.badge_id
    and school_id = v_school
  for update;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school
  for update;

  if p_reference_id is not null then
    select *
    into v_ref
    from public.device_clock_references
    where id = p_reference_id
      and device_id = p_device_id
      and school_id = v_school
      and agent_id = p_agent_id;

    if found then
      v_effective := p_local_time - make_interval(secs => v_ref.offset_seconds);
      if v_effective >= v_ref.measured_at - interval '30 seconds'
        and v_effective <= v_ref.valid_until
        and v_effective <= v_received + interval '30 seconds'
        and v_received <= v_ref.valid_until + interval '7 days' then
        v_offset := v_ref.offset_seconds;
        v_clock := case
          when v_offset = 0 then 'TRUSTED'::public.clock_status
          else 'CORRECTED'::public.clock_status
        end;
      else
        v_effective := null;
      end if;
    end if;
  elsif abs(extract(epoch from p_local_time - v_received)) <= 30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective := v_received;
    v_clock := 'TRUSTED';
  end if;

  if b.status <> 'ACTIVE'
    or c.status = 'CANCELLED'
    or not exists (
      select 1
      from public.students
      where id = b.student_id
        and active
    ) then
    v_result := 'BADGE_INACTIVE';
    v_status := 'REJECTED';
  elsif c.status = 'CONSUMED' then
    v_result := 'QR_ALREADY_CONSUMED';
    v_status := 'REJECTED';
  elsif c.valid_from is null
    or c.valid_until is null
    or not isfinite(c.valid_from)
    or not isfinite(c.valid_until)
    or c.valid_until <> c.valid_from + interval '10 seconds' then
    -- QR_EXPIRED est un rejet définitif déjà compris par le client.
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  elsif v_clock = 'UNRELIABLE' then
    v_result := 'CLOCK_UNRELIABLE';
    v_status := 'REVIEW';
  elsif v_effective < c.valid_from or v_effective >= c.valid_until then
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = v_received,
        consumer_device_id = p_device_id,
        consumer_checkpoint_id = p_checkpoint_id
    where id = c.id;

    v_result := 'ACCEPTED';
    v_status := 'ACCEPTED';
  end if;

  insert into public.passages (
    school_id, student_id, badge_id, qr_code_id, checkpoint_id, device_id,
    agent_id, local_event_id, challenge_id, local_time, server_received_at,
    effective_time, clock_status, validation_status, sync_status, payload_hash,
    clock_reference_id, clock_offset_seconds, sync_result_code
  )
  values (
    v_school, b.student_id, b.id, c.id, p_checkpoint_id, p_device_id,
    p_agent_id, p_local_event_id, c.id, p_local_time, v_received,
    v_effective, v_clock, v_status, 'PROCESSED', v_hash,
    case when v_offset is not null then v_ref.id else null end,
    v_offset, v_result
  )
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone
  into v_timezone
  from public.schools
  where id = v_school;

  v_day := (coalesce(v_effective, v_received) at time zone v_timezone)::date;

  -- Les exceptions neutralisent le planning, pas les contrôles de sécurité.
  if v_result = 'CLOCK_UNRELIABLE' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school, b.student_id, v_passage, v_day,
      'UNRELIABLE_CLOCK', 'clock:' || v_passage
    )
    on conflict do nothing;
  elsif v_result = 'QR_ALREADY_CONSUMED' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school,
      b.student_id,
      v_passage,
      v_day,
      case
        when v_effective is not null
          and exists (
            select 1
            from public.passages p
            where p.badge_id = b.id
              and p.validation_status = 'ACCEPTED'
              and abs(extract(epoch from p.effective_time - v_effective)) < 60
          )
        then 'DUPLICATE_SCAN'::public.anomaly_type
        else 'QR_DUPLICATION'::public.anomaly_type
      end,
      'replay:' || v_passage
    )
    on conflict do nothing;
  end if;

  return v_result;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where (d.day+w.ends_at) at time zone s.timezone >= i.recorded_from
      and (i.recorded_until is null or (d.day+w.ends_at) at time zone s.timezone < i.recorded_until)
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      -- Une version plus récente remplace l'ancienne pour les instants qu'elle couvre.
      and not exists (
        select 1
        from public.itineraries newer
        where newer.school_id=i.school_id
          and newer.student_id=i.student_id
          and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
          and (d.day+w.ends_at) at time zone s.timezone >= newer.recorded_from
          and (newer.recorded_until is null
            or (d.day+w.ends_at) at time zone s.timezone < newer.recorded_until)
          and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
      )
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then return 0; end if;
  if p_kind='RECTIFICATION' and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status='SIMULATED'))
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

create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED'
    and new.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED');
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;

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
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED');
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
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;
)
      then raise exception 'Jours invalides' using errcode='22023';end if;
    select array_agg(d::text::smallint) into v_days from jsonb_array_elements(r.value->'weekdays') d;
    if cardinality(v_days)<>(select count(distinct d) from unnest(v_days) d) then raise exception 'Jours invalides' using errcode='22023';end if;
    if cardinality(v_days)<>(select count(distinct d) from unnest(v_days) d) then raise exception 'Jours invalides' using errcode='22023';end if;
    v_point:=(r.value->>'pointId')::uuid;v_start:=(r.value->>'start')::time;v_end:=(r.value->>'end')::time;
    if v_start>=v_end then raise exception 'Fenêtre invalide' using errcode='22023';end if;
    if not exists(select 1 from public.checkpoints where id=v_point and school_id=v_school and active) then raise exception 'Point non autorisé ou inactif' using errcode='42501';end if;
    if exists(select 1 from public.time_windows where itinerary_id=v_id and checkpoint_id=v_point
      and weekdays&&v_days and starts_at<=v_end and ends_at>=v_start) then raise exception 'Fenêtres ambiguës au même point' using errcode='22023';end if;
    insert into public.time_windows(school_id,itinerary_id,checkpoint_id,position,starts_at,ends_at,weekdays)
      values(v_school,v_id,v_point,r.ordinality::integer,v_start,v_end,v_days);
  end loop;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'ITINERARY_CREATED','itinerary',v_id);
  return v_id;
end;
$fn$;

create or replace function public.synchroniser_passage_serveur(
  p_local_event_id uuid,
  p_qr_code_id uuid,
  p_device_id uuid,
  p_checkpoint_id uuid,
  p_agent_id uuid,
  p_local_time timestamptz,
  p_clock_offset_seconds integer,
  p_reference_id uuid
)
returns public.sync_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  v_school uuid;
  c public.qr_codes%rowtype;
  b public.badges%rowtype;
  v_old public.passages%rowtype;
  v_ref public.device_clock_references%rowtype;
  v_result public.sync_result;
  v_status public.passage_validation_status;
  v_clock public.clock_status := 'UNRELIABLE';
  v_effective timestamptz;
  v_received timestamptz := clock_timestamp();
  v_offset integer;
  v_hash text;
  v_passage uuid;
  v_timezone text;
  v_day date;
begin
  if p_local_event_id is null
    or p_qr_code_id is null
    or p_local_time is null
    or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null
      and abs(p_clock_offset_seconds::bigint) > 86400) then
    raise exception 'Événement invalide' using errcode = '22023';
  end if;

  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés avant l'acquittement d'un rejeu.
  select d.school_id
  into v_school
  from public.devices d
  join public.profiles p
    on p.id = d.agent_id
   and p.school_id = d.school_id
  where d.id = p_device_id
    and d.agent_id = p_agent_id
    and d.active
    and p.active
    and p.role = 'AGENT'
  for update of d;

  if not found then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = p_checkpoint_id
      and school_id = v_school
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  v_hash := encode(
    extensions.digest(
      jsonb_build_object(
        'version', 1,
        'event', p_local_event_id,
        'qr', p_qr_code_id,
        'device', p_device_id,
        'checkpoint', p_checkpoint_id,
        'agent', p_agent_id,
        'local_epoch', extract(epoch from p_local_time),
        'offset_claim', p_clock_offset_seconds,
        'reference', p_reference_id
      )::text,
      'sha256'
    ),
    'hex'
  );

  select *
  into v_old
  from public.passages
  where device_id = p_device_id
    and local_event_id = p_local_event_id;

  if found then
    if v_old.payload_hash <> v_hash or v_old.sync_result_code is null then
      return 'EVENT_CONFLICT';
    end if;
    if v_old.sync_result_code = 'ACCEPTED' then
      return 'ALREADY_SYNCED';
    end if;
    return v_old.sync_result_code;
  end if;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school;

  if not found then
    return 'QR_NOT_FOUND';
  end if;

  -- Même ordre de verrouillage que le cycle de vie des badges.
  select *
  into b
  from public.badges
  where id = c.badge_id
    and school_id = v_school
  for update;

  select *
  into c
  from public.qr_codes
  where id = p_qr_code_id
    and school_id = v_school
  for update;

  if p_reference_id is not null then
    select *
    into v_ref
    from public.device_clock_references
    where id = p_reference_id
      and device_id = p_device_id
      and school_id = v_school
      and agent_id = p_agent_id;

    if found then
      v_effective := p_local_time - make_interval(secs => v_ref.offset_seconds);
      if v_effective >= v_ref.measured_at - interval '30 seconds'
        and v_effective <= v_ref.valid_until
        and v_effective <= v_received + interval '30 seconds'
        and v_received <= v_ref.valid_until + interval '7 days' then
        v_offset := v_ref.offset_seconds;
        v_clock := case
          when v_offset = 0 then 'TRUSTED'::public.clock_status
          else 'CORRECTED'::public.clock_status
        end;
      else
        v_effective := null;
      end if;
    end if;
  elsif abs(extract(epoch from p_local_time - v_received)) <= 30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective := v_received;
    v_clock := 'TRUSTED';
  end if;

  if b.status <> 'ACTIVE'
    or c.status = 'CANCELLED'
    or not exists (
      select 1
      from public.students
      where id = b.student_id
        and active
    ) then
    v_result := 'BADGE_INACTIVE';
    v_status := 'REJECTED';
  elsif c.status = 'CONSUMED' then
    v_result := 'QR_ALREADY_CONSUMED';
    v_status := 'REJECTED';
  elsif c.valid_from is null
    or c.valid_until is null
    or not isfinite(c.valid_from)
    or not isfinite(c.valid_until)
    or c.valid_until <> c.valid_from + interval '10 seconds' then
    -- QR_EXPIRED est un rejet définitif déjà compris par le client.
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  elsif v_clock = 'UNRELIABLE' then
    v_result := 'CLOCK_UNRELIABLE';
    v_status := 'REVIEW';
  elsif v_effective < c.valid_from or v_effective >= c.valid_until then
    v_result := 'QR_EXPIRED';
    v_status := 'REVIEW';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = v_received,
        consumer_device_id = p_device_id,
        consumer_checkpoint_id = p_checkpoint_id
    where id = c.id;

    v_result := 'ACCEPTED';
    v_status := 'ACCEPTED';
  end if;

  insert into public.passages (
    school_id, student_id, badge_id, qr_code_id, checkpoint_id, device_id,
    agent_id, local_event_id, challenge_id, local_time, server_received_at,
    effective_time, clock_status, validation_status, sync_status, payload_hash,
    clock_reference_id, clock_offset_seconds, sync_result_code
  )
  values (
    v_school, b.student_id, b.id, c.id, p_checkpoint_id, p_device_id,
    p_agent_id, p_local_event_id, c.id, p_local_time, v_received,
    v_effective, v_clock, v_status, 'PROCESSED', v_hash,
    case when v_offset is not null then v_ref.id else null end,
    v_offset, v_result
  )
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone
  into v_timezone
  from public.schools
  where id = v_school;

  v_day := (coalesce(v_effective, v_received) at time zone v_timezone)::date;

  -- Les exceptions neutralisent le planning, pas les contrôles de sécurité.
  if v_result = 'CLOCK_UNRELIABLE' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school, b.student_id, v_passage, v_day,
      'UNRELIABLE_CLOCK', 'clock:' || v_passage
    )
    on conflict do nothing;
  elsif v_result = 'QR_ALREADY_CONSUMED' then
    insert into public.anomalies (
      school_id, student_id, passage_id, day, type, dedup_key
    )
    values (
      v_school,
      b.student_id,
      v_passage,
      v_day,
      case
        when v_effective is not null
          and exists (
            select 1
            from public.passages p
            where p.badge_id = b.id
              and p.validation_status = 'ACCEPTED'
              and abs(extract(epoch from p.effective_time - v_effective)) < 60
          )
        then 'DUPLICATE_SCAN'::public.anomaly_type
        else 'QR_DUPLICATION'::public.anomaly_type
      end,
      'replay:' || v_passage
    )
    on conflict do nothing;
  end if;

  return v_result;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where (d.day+w.ends_at) at time zone s.timezone >= i.recorded_from
      and (i.recorded_until is null or (d.day+w.ends_at) at time zone s.timezone < i.recorded_until)
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      -- Une version plus récente remplace l'ancienne pour les instants qu'elle couvre.
      and not exists (
        select 1
        from public.itineraries newer
        where newer.school_id=i.school_id
          and newer.student_id=i.student_id
          and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
          and (d.day+w.ends_at) at time zone s.timezone >= newer.recorded_from
          and (newer.recorded_until is null
            or (d.day+w.ends_at) at time zone s.timezone < newer.recorded_until)
          and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
      )
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;

create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare a public.anomalies%rowtype; v_limit integer; v_total integer; v_day date;
  v_parent record; v_inserted integer; v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then return 0; end if;
  if p_kind='RECTIFICATION' and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') or a.status<>'RESOLVED') then return 0; end if;
  select daily_message_limit,(now() at time zone timezone)::date into v_limit,v_day
    from public.schools where id=a.school_id;
  -- Même verrou que la détection : le plafond est réservé atomiquement.
  perform public.verrouiller_jour_eleve(a.school_id,a.student_id,v_day);
  for v_parent in select ps.parent_id from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id and m.kind='ANOMALY' and m.status='SIMULATED'))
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

create or replace function public.notifier_parents_apres_rectification()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if old.status='OPEN' and new.status='RESOLVED'
    and new.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') then
    update public.outgoing_messages
      set status='SUPPRESSED',suppression_reason='Situation rectifiée avant envoi',
          claim_token=null,claimed_at=null,next_attempt_at=null,processed_at=now()
      where school_id=new.school_id and anomaly_id=new.id and kind='ANOMALY'
        and status in ('PENDING','FAILED');
    perform public.preparer_notification(new.id,'RECTIFICATION');
  end if;
  return new;
end;
$fn$;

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
      and exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED');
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
    status=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'SUPPRESSED'::public.outgoing_message_status when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'SUPPRESSED'::public.outgoing_message_status
      when p_succes then 'SIMULATED'::public.outgoing_message_status else 'FAILED'::public.outgoing_message_status end,
    suppression_reason=case when exists(select 1 from public.anomalies a where a.id=m.anomaly_id and a.school_id=m.school_id and a.type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and a.status='RESOLVED') and m.kind='ANOMALY' then 'Situation rectifiée avant envoi' when not exists(select 1 from public.parent_students ps join public.profiles p on p.id=ps.parent_id and p.school_id=ps.school_id
      where ps.school_id=m.school_id and ps.student_id=m.student_id and ps.parent_id=m.parent_id and p.active and p.role='PARENT')
      then 'Destinataire non autorisé' else null end,
    processed_at=now(),next_attempt_at=case when p_succes then null else now()+make_interval(secs=>60*power(2,least(m.attempt_count,3)-1)::integer) end,claim_token=null,claimed_at=null
  where m.id=p_message and m.school_id=p_school and m.claim_token=p_claim and m.status='PENDING';
  get diagnostics v_count=row_count;
  return v_count=1;
end;
$fn$;
