-- QR courts (10 s) et contrôle d'identité obligatoire, portrait facultatif.
-- Les anciens QR préparés à 5 minutes sont invalidés ; les QR consommés restent audités.
update public.qr_codes
set status='CANCELLED'
where status='PREPARED' and valid_until>valid_from+interval '10 seconds';

-- Une heure de fonctionnement hors ligne au maximum par lot (360 fenêtres de 10 s).
create or replace function public.enregistrer_lot_qr(p_badge uuid,p_school uuid,p_codes jsonb,p_token text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_count integer;v_rows jsonb;
begin
  if p_codes is null or jsonb_typeof(p_codes)<>'array' then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  v_count:=jsonb_array_length(p_codes);
  if v_count not between 1 and 360 then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  perform 1 from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
    where b.id=p_badge and b.school_id=p_school and b.status='ACTIVE' and s.active for update of b;
  if not found then raise exception 'Badge indisponible' using errcode='42501';end if;
  if p_token is not null then
    if p_token !~ '^[0-9a-f]{64}$' then raise exception 'Accès badge indisponible' using errcode='42501';end if;
    perform 1 from public.student_badge_sessions s where s.badge_id=p_badge and s.school_id=p_school
      and s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
      and s.revoked_at is null and s.expires_at>now() for update;
    if not found then raise exception 'Accès badge indisponible' using errcode='42501';end if;
  end if;
  if (select count(distinct c.sequence_number) from jsonb_to_recordset(p_codes) as c(sequence_number integer))<>v_count then
    raise exception 'Séquences invalides' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_codes) as c(id uuid,school_id uuid,badge_id uuid,sequence_number integer,
      signed_payload jsonb,signature_base64 text,valid_from timestamptz,valid_until timestamptz)
    where c.id is null or c.school_id is distinct from p_school or c.badge_id is distinct from p_badge
      or c.sequence_number is null or c.sequence_number<=0
      or c.signature_base64 is null or c.signature_base64 !~ '^[A-Za-z0-9_-]{86}$'
      or c.valid_from is null or c.valid_until is null or not isfinite(c.valid_from) or not isfinite(c.valid_until)
      or c.valid_until<>c.valid_from+interval '10 seconds'
      or extract(epoch from c.valid_from)<>c.sequence_number::bigint*10
      or c.signed_payload is null or jsonb_typeof(c.signed_payload)<>'object'
      or c.signed_payload->>'version' is distinct from '1'
      or c.signed_payload->>'identifiantCodeQr' is distinct from c.id::text
      or c.signed_payload->>'identifiantBadge' is distinct from p_badge::text
      or c.signed_payload->>'identifiantEcole' is distinct from p_school::text
      or c.signed_payload->>'numeroSequence' is distinct from c.sequence_number::text
      or (c.signed_payload->>'valableDepuis')::timestamptz is distinct from c.valid_from
      or (c.signed_payload->>'valableJusqua')::timestamptz is distinct from c.valid_until) then
    raise exception 'Lot incohérent' using errcode='22023';
  end if;
  insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
    select c.id,c.school_id,c.badge_id,c.sequence_number,c.signed_payload,c.signature_base64,c.valid_from,c.valid_until
    from jsonb_to_recordset(p_codes) as c(id uuid,school_id uuid,badge_id uuid,sequence_number integer,
      signed_payload jsonb,signature_base64 text,valid_from timestamptz,valid_until timestamptz)
    on conflict(badge_id,sequence_number) where status<>'CANCELLED'::public.qr_code_status do nothing;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'donnees_signees',q.signed_payload,
    'signature_base64',q.signature_base64,'valable_depuis',q.valid_from,'valable_jusqu_a',q.valid_until,
    'status',q.status) order by q.sequence_number),'[]'::jsonb) into v_rows
    from public.qr_codes q where q.badge_id=p_badge and q.school_id=p_school and q.status<>'CANCELLED'
    and q.sequence_number in(select c.sequence_number from jsonb_to_recordset(p_codes) as c(sequence_number integer));
  return v_rows;
end;
$fn$;
revoke all on function public.enregistrer_lot_qr(uuid,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.enregistrer_lot_qr(uuid,uuid,jsonb,text) to service_role;

-- La photo est un complément, jamais une condition d'accès au badge.
-- En l'absence de photo, l'agent vérifie l'identité en personne et atteste MANUEL.
alter table public.visual_control_events add column verification_method text;
update public.visual_control_events
set verification_method=case when photo_version is null then 'MANUEL' else 'PHOTO' end
where verification_method is null;
alter table public.visual_control_events alter column verification_method set not null;
alter table public.visual_control_events add constraint visual_control_events_verification_method_check
  check(verification_method in ('PHOTO','MANUEL'));

-- L'identité canonique n'est révélée qu'à la demande, pour un badge scanné,
-- par un agent autorisé de la même école. Aucun annuaire nominatif n'est préchargé.
create or replace function public.lire_identite_badge_controle(p_device uuid,p_badge uuid)
returns table(full_name text,class_name text,photo_available boolean)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('AGENT',v_school)
    or not exists(select 1 from public.devices d where d.id=p_device and d.school_id=v_school
      and d.agent_id=auth.uid() and d.active) then
    raise exception 'Appareil non autorisé' using errcode='42501';
  end if;
  return query
    select s.full_name,c.name,exists(select 1 from public.student_control_photos p where p.school_id=b.school_id and p.student_id=s.id)
    from public.badges b
    join public.students s on s.id=b.student_id and s.school_id=b.school_id
    left join public.classes c on c.id=s.class_id and c.school_id=s.school_id
    where b.id=p_badge and b.school_id=v_school and b.status='ACTIVE' and s.active;
end;
$fn$;

-- Le terminal ne précharge que le nom/la classe des élèves sans portrait.
-- Les données sont chiffrées dans IndexedDB et effacées à la fin du service.
create or replace function public.lire_identites_sans_portrait_controle(p_device uuid,p_after uuid default null,p_limit integer default 25)
returns table(badge_id uuid,full_name text,class_name text)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('AGENT',v_school)
    or not exists(select 1 from public.devices d where d.id=p_device and d.school_id=v_school
      and d.agent_id=auth.uid() and d.active) then
    raise exception 'Appareil non autorisé' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 25 then raise exception 'Limite invalide' using errcode='22023';end if;
  return query
    select b.id,s.full_name,c.name
    from public.badges b
    join public.students s on s.id=b.student_id and s.school_id=b.school_id
    left join public.classes c on c.id=s.class_id and c.school_id=s.school_id
    where b.school_id=v_school and b.status='ACTIVE' and s.active
      and not exists(select 1 from public.student_control_photos p where p.school_id=b.school_id and p.student_id=s.id)
      and (p_after is null or b.id>p_after)
    order by b.id limit p_limit;
end;
$fn$;

drop function public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid);
create function public.synchroniser_passage_visuel(
  p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,
  p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid,
  p_confirmed boolean,p_verification_method text,p_photo_version uuid
)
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
  if p_verification_method is null or p_verification_method not in ('PHOTO','MANUEL') then return 'VISUAL_CONFIRMATION_REQUIRED';end if;
  if p_confirmed is null then return 'VISUAL_CONFIRMATION_REQUIRED';end if;
  if p_verification_method='PHOTO' and p_photo_version is null then return 'PHOTO_UNAVAILABLE_OR_STALE';end if;
  if p_verification_method='MANUEL' and p_photo_version is not null then return 'FORMAT_INVALIDE';end if;
  v_hash:=encode(extensions.digest(jsonb_build_array(p_qr_code_id,p_checkpoint_id,p_agent_id,
    extract(epoch from p_local_time),p_clock_offset_seconds,p_reference_id,p_confirmed,
    p_verification_method,p_photo_version)::text,'sha256'),'hex');
  select * into v_old from public.visual_control_events where device_id=p_device_id and local_event_id=p_local_event_id;
  if found then
    if v_old.payload_hash<>v_hash then return 'EVENT_CONFLICT';end if;
    if v_old.result='ACCEPTED' then return 'ALREADY_SYNCED';end if;
    return v_old.result;
  end if;
  if exists(select 1 from public.passages where device_id=p_device_id and local_event_id=p_local_event_id) then return 'EVENT_CONFLICT';end if;
  if p_confirmed=false then
    v_result:='IDENTITY_MISMATCH';
  elsif p_verification_method='PHOTO' then
    select version into v_current from public.student_control_photos where school_id=v_school and student_id=v_student for share;
    if not found or p_photo_version is distinct from v_current then v_result:='PHOTO_UNAVAILABLE_OR_STALE';
    else v_result:=public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
    end if;
  else
    if exists(select 1 from public.student_control_photos p where p.school_id=v_school and p.student_id=v_student) then
      v_result:='PHOTO_UNAVAILABLE_OR_STALE';
    else
      v_result:=public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
    end if;
  end if;
  insert into public.visual_control_events(device_id,school_id,local_event_id,agent_id,qr_id,photo_version,confirmed,
    verification_method,payload_hash,result)
  values(p_device_id,v_school,p_local_event_id,p_agent_id,p_qr_code_id,p_photo_version,p_confirmed,
    p_verification_method,v_hash,v_result);
  return v_result;
end;
$fn$;

revoke all on function public.lire_identite_badge_controle(uuid,uuid),public.lire_identites_sans_portrait_controle(uuid,uuid,integer),
  public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.lire_identite_badge_controle(uuid,uuid),public.lire_identites_sans_portrait_controle(uuid,uuid,integer) to authenticated;
grant execute on function public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,text,uuid)
  to service_role;
