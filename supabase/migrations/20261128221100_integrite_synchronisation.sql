-- Référence d'horloge mesurée en ligne, liée au compte et à l'appareil.
create table public.device_clock_references (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  device_id uuid not null,
  agent_id uuid not null,
  measured_at timestamptz not null,
  reported_at timestamptz not null,
  offset_seconds integer not null check(abs(offset_seconds)<=86400),
  valid_until timestamptz not null,
  foreign key(device_id,school_id) references public.devices(id,school_id),
  foreign key(agent_id,school_id) references public.profiles(id,school_id)
);
alter table public.device_clock_references enable row level security;
revoke all on public.device_clock_references from public,anon,authenticated;

alter table public.passages add column clock_reference_id uuid references public.device_clock_references(id);
alter table public.passages add column clock_offset_seconds integer;
alter table public.passages add column sync_result_code public.sync_result;
-- Le même QR peut être présenté deux fois : conserver la tentative rejetée
-- sans empêcher l'unicité de l'événement local ni celle des acceptations.
alter table public.passages drop constraint passages_device_id_challenge_id_key;
create unique index passages_one_accepted_qr on public.passages(qr_code_id) where validation_status='ACCEPTED';

create function public.preparer_horloge_terminal(p_device_id uuid,p_clock_time timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_now timestamptz:=clock_timestamp();
  v_offset numeric;
  v_id uuid;
begin
  if not public.current_user_has_role_in_school('AGENT',v_school)
    or not exists(select 1 from public.devices where id=p_device_id and school_id=v_school and agent_id=auth.uid() and active) then
    raise exception 'Appareil non autorisé' using errcode='42501';
  end if;
  if p_clock_time is null or not isfinite(p_clock_time) then raise exception 'Heure invalide' using errcode='22023'; end if;
  v_offset:=round(extract(epoch from p_clock_time-v_now));
  if abs(v_offset)>86400 then raise exception 'Décalage hors limites' using errcode='22023'; end if;
  insert into public.device_clock_references(school_id,device_id,agent_id,measured_at,reported_at,offset_seconds,valid_until)
    values(v_school,p_device_id,auth.uid(),v_now,p_clock_time,v_offset::integer,v_now+interval '12 hours')
    returning id into v_id;
  return jsonb_build_object('identifiantReferenceHorloge',v_id,'heureServeur',v_now,
    'decalageHorlogeSecondes',v_offset,'valableJusqua',v_now+interval '12 hours');
end;
$fn$;
revoke all on function public.preparer_horloge_terminal(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.preparer_horloge_terminal(uuid,timestamptz) to authenticated;

create function public.synchroniser_passage_serveur(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid)
returns public.sync_result language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid; c public.qr_codes%rowtype; b public.badges%rowtype;
  v_old public.passages%rowtype; v_ref public.device_clock_references%rowtype;
  v_result public.sync_result; v_status public.passage_validation_status;
  v_clock public.clock_status:='UNRELIABLE'; v_effective timestamptz;
  v_received timestamptz:=clock_timestamp(); v_offset integer;
  v_hash text; v_passage uuid; v_timezone text; v_day date;
begin
  if p_local_event_id is null or p_qr_code_id is null or p_local_time is null or not isfinite(p_local_time)
    or (p_clock_offset_seconds is not null and abs(p_clock_offset_seconds::bigint)>86400) then
    raise exception 'Événement invalide' using errcode='22023';
  end if;
  -- Verrou terminal : les requêtes concurrentes du même appareil sont
  -- sérialisées, et les droits sont vérifiés AVANT l'acquittement d'un rejeu.
  select d.school_id into v_school from public.devices d join public.profiles p
    on p.id=d.agent_id and p.school_id=d.school_id
    where d.id=p_device_id and d.agent_id=p_agent_id and d.active and p.active and p.role='AGENT'
    for update of d;
  if not found then return 'DEVICE_UNAUTHORIZED'; end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint_id and school_id=v_school and active)
    then return 'CHECKPOINT_INVALID'; end if;

  v_hash:=encode(extensions.digest(jsonb_build_object('version',1,'event',p_local_event_id,'qr',p_qr_code_id,
    'device',p_device_id,'checkpoint',p_checkpoint_id,'agent',p_agent_id,
    'local_epoch',extract(epoch from p_local_time),'offset_claim',p_clock_offset_seconds,'reference',p_reference_id)::text,'sha256'),'hex');
  select * into v_old from public.passages where device_id=p_device_id and local_event_id=p_local_event_id;
  if found then
    if v_old.payload_hash<>v_hash or v_old.sync_result_code is null then return 'EVENT_CONFLICT'; end if;
    if v_old.sync_result_code='ACCEPTED' then return 'ALREADY_SYNCED'; end if;
    return v_old.sync_result_code;
  end if;

  select * into c from public.qr_codes where id=p_qr_code_id and school_id=v_school;
  if not found then return 'QR_NOT_FOUND'; end if;
  -- Même ordre de verrouillage que le cycle de vie des badges.
  select * into b from public.badges where id=c.badge_id and school_id=v_school for update;
  select * into c from public.qr_codes where id=p_qr_code_id and school_id=v_school for update;

  if p_reference_id is not null then
    select * into v_ref from public.device_clock_references where id=p_reference_id
      and device_id=p_device_id and school_id=v_school and agent_id=p_agent_id;
    if found then
      v_effective:=p_local_time-make_interval(secs=>v_ref.offset_seconds);
      if v_effective>=v_ref.measured_at-interval '30 seconds' and v_effective<=v_ref.valid_until
        and v_effective<=v_received+interval '30 seconds' and v_received<=v_ref.valid_until+interval '7 days' then
        v_offset:=v_ref.offset_seconds;
        v_clock:=case when v_offset=0 then 'TRUSTED'::public.clock_status else 'CORRECTED'::public.clock_status end;
      else v_effective:=null; end if;
    end if;
  elsif abs(extract(epoch from p_local_time-v_received))<=30 then
    -- Compatibilité en ligne : l'horodatage serveur fait foi. Une heure
    -- locale lointaine, ou un simple offset déclaré, ne suffit pas.
    v_effective:=v_received;
    v_clock:='TRUSTED';
  end if;

  if b.status<>'ACTIVE' or c.status='CANCELLED' or not exists(select 1 from public.students where id=b.student_id and active)
    then v_result:='BADGE_INACTIVE';v_status:='REJECTED';
  elsif c.status='CONSUMED' then v_result:='QR_ALREADY_CONSUMED';v_status:='REJECTED';
  elsif v_clock='UNRELIABLE' then v_result:='CLOCK_UNRELIABLE';v_status:='REVIEW';
  elsif v_effective<c.valid_from or v_effective>=c.valid_until then v_result:='QR_EXPIRED';v_status:='REVIEW';
  else
    update public.qr_codes set status='CONSUMED',consumed_at=v_received,consumer_device_id=p_device_id,
      consumer_checkpoint_id=p_checkpoint_id where id=c.id;
    v_result:='ACCEPTED';v_status:='ACCEPTED';
  end if;

  insert into public.passages(school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
    local_event_id,challenge_id,local_time,server_received_at,effective_time,clock_status,validation_status,
    sync_status,payload_hash,clock_reference_id,clock_offset_seconds,sync_result_code)
  values(v_school,b.student_id,b.id,c.id,p_checkpoint_id,p_device_id,p_agent_id,p_local_event_id,c.id,
    p_local_time,v_received,v_effective,v_clock,v_status,'PROCESSED',v_hash,
    case when v_offset is not null then v_ref.id else null end,v_offset,v_result)
  returning id into v_passage;

  -- Les tentatives rejetées / à vérifier ne sont jamais comptées comme présences.
  -- L'absence d'heure fiable reste visible indépendamment d'une acceptation.
  select timezone into v_timezone from public.schools where id=v_school;
  v_day:=(coalesce(v_effective,v_received) at time zone v_timezone)::date;
  if not exists(select 1 from public.schedule_exceptions e where e.school_id=v_school and e.day=v_day
      and (e.student_id is null or e.student_id=b.student_id)) then
    if v_result='CLOCK_UNRELIABLE' then
      insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
        values(v_school,b.student_id,v_passage,v_day,'UNRELIABLE_CLOCK','clock:'||v_passage) on conflict do nothing;
    elsif v_result='QR_ALREADY_CONSUMED' then
      insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
        values(v_school,b.student_id,v_passage,v_day,
          case when v_effective is not null and exists(select 1 from public.passages p where p.badge_id=b.id
            and p.validation_status='ACCEPTED' and abs(extract(epoch from p.effective_time-v_effective))<60)
          then 'DUPLICATE_SCAN'::public.anomaly_type else 'QR_DUPLICATION'::public.anomaly_type end,
          'replay:'||v_passage) on conflict do nothing;
    end if;
  end if;
  return v_result;
end;
$fn$;

-- Ancien contrat : pas de référence, l'offset déclaré n'est pas cru.
create or replace function public.synchroniser_passage_serveur(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer default null)
returns public.sync_result language sql security definer set search_path=pg_catalog as $fn$
  select public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,null::uuid);
$fn$;
revoke all on function public.synchroniser_passage_serveur(uuid,uuid,uuid,uuid,uuid,timestamptz,integer),
  public.synchroniser_passage_serveur(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid) from public,anon,authenticated;
grant execute on function public.synchroniser_passage_serveur(uuid,uuid,uuid,uuid,uuid,timestamptz,integer),
  public.synchroniser_passage_serveur(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid) to service_role;
