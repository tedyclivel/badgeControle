-- Contrat QR court : une fenêtre doit durer exactement dix secondes
-- sur tous les chemins d'acceptation, y compris l'ancien chemin interne.
--
-- Une fenêtre mal formée est traitée comme un QR expiré : c'est un rejet
-- définitif connu du client, et non une erreur serveur à réessayer.

create or replace function public.consommer_code_qr(
  identifiant_code uuid,
  identifiant_appareil uuid,
  identifiant_point uuid
)
returns public.qr_attempt_result
language plpgsql
security definer
set search_path=pg_catalog
as $fn$
declare
  code public.qr_codes%rowtype;
  resultat public.qr_attempt_result;
  agent_connecte uuid := auth.uid();
begin
  select * into code
  from public.qr_codes
  where id = identifiant_code
  for update;

  if code.id is null then
    return 'CODE_NOT_FOUND';
  end if;

  if not public.current_user_has_role_in_school('AGENT', code.school_id)
    or not exists (
      select 1
      from public.devices
      where id = identifiant_appareil
        and school_id = code.school_id
        and agent_id = agent_connecte
        and active
    ) then
    return 'DEVICE_UNAUTHORIZED';
  end if;

  if not exists (
    select 1
    from public.checkpoints
    where id = identifiant_point
      and school_id = code.school_id
      and active
  ) then
    return 'CHECKPOINT_INVALID';
  end if;

  if not exists (
    select 1
    from public.badges
    where id = code.badge_id
      and school_id = code.school_id
      and status = 'ACTIVE'
  ) then
    resultat := 'BADGE_INACTIVE';
  elsif code.status = 'CONSUMED' then
    resultat := 'ALREADY_CONSUMED';
  elsif code.status <> 'PREPARED'
    or code.valid_from is null
    or code.valid_until is null
    or not isfinite(code.valid_from)
    or not isfinite(code.valid_until)
    or code.valid_until <> code.valid_from + interval '10 seconds'
    or now() < code.valid_from
    or now() >= code.valid_until then
    resultat := 'EXPIRED';
  else
    update public.qr_codes
    set status = 'CONSUMED',
        consumed_at = now(),
        consumer_device_id = identifiant_appareil,
        consumer_checkpoint_id = identifiant_point
    where id = code.id;

    resultat := 'ACCEPTED';
  end if;

  insert into public.qr_attempts (
    school_id, qr_code_id, badge_id, device_id, checkpoint_id, agent_id, result
  )
  values (
    code.school_id, code.id, code.badge_id, identifiant_appareil,
    identifiant_point, agent_connecte, resultat
  );

  return resultat;
end;
$fn$;

-- La fonction historique reste réservée aux appels internes.
revoke all on function public.consommer_code_qr(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- Point central de synchronisation : le serveur ne consomme jamais un QR
-- dont la fenêtre stockée ne dure pas exactement dix secondes.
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

  if not exists (
    select 1
    from public.schedule_exceptions e
    where e.school_id = v_school
      and e.day = v_day
      and (e.student_id is null or e.student_id = b.student_id)
  ) then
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
  end if;

  return v_result;
end;
$fn$;

-- Conserver les droits du point d'entrée serveur et de son ancien wrapper.
revoke all on function public.synchroniser_passage_serveur(
  uuid, uuid, uuid, uuid, uuid, timestamptz, integer
), public.synchroniser_passage_serveur(
  uuid, uuid, uuid, uuid, uuid, timestamptz, integer, uuid
) from public, anon, authenticated;

grant execute on function public.synchroniser_passage_serveur(
  uuid, uuid, uuid, uuid, uuid, timestamptz, integer
), public.synchroniser_passage_serveur(
  uuid, uuid, uuid, uuid, uuid, timestamptz, integer, uuid
) to service_role;
