-- Le nom et la classe restent disponibles pour chaque badge préparé.
-- Un portrait complète le contrôle humain lorsqu'il a été fourni.
drop function public.lire_photos_controle(uuid,uuid,integer);
create function public.lire_photos_controle(p_device uuid,p_after uuid default null,p_limit integer default 25)
returns table(badge_id uuid,full_name text,class_name text,photo_version uuid,jpeg_base64 text)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('AGENT',v_school)
    or not exists(select 1 from public.devices where id=p_device and school_id=v_school and agent_id=auth.uid() and active) then raise exception 'Appareil non autorisé' using errcode='42501';end if;
  if p_limit is null or p_limit not between 1 and 25 then raise exception 'Limite invalide' using errcode='22023';end if;
  return query select b.id,s.full_name,c.name,p.version,
    case when p.jpeg is null then null else replace(encode(p.jpeg,'base64'),chr(10),'') end
    from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
    join public.classes c on c.id=s.class_id and c.school_id=s.school_id
    left join public.student_control_photos p on p.student_id=s.id and p.school_id=s.school_id
    where b.school_id=v_school and b.status='ACTIVE' and s.active and (p_after is null or b.id>p_after)
    order by b.id limit p_limit;
end;
$fn$;

create or replace function public.synchroniser_passage_visuel(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid,p_confirmed boolean,p_photo_version uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid;v_student uuid;v_current uuid;v_hash text;v_result text;v_old public.visual_control_events%rowtype;
begin
  select d.school_id into v_school from public.devices d join public.profiles p on p.id=d.agent_id and p.school_id=d.school_id
    where d.id=p_device_id and d.agent_id=p_agent_id and d.active and p.active and p.role='AGENT' for update of d;
  if not found then return 'DEVICE_UNAUTHORIZED';end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint_id and school_id=v_school and active) then return 'CHECKPOINT_INVALID';end if;
  select b.student_id into v_student from public.qr_codes q join public.badges b on b.id=q.badge_id and b.school_id=q.school_id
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
  elsif p_photo_version is null then
    v_result:=public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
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

revoke all on function public.lire_photos_controle(uuid,uuid,integer),public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.lire_photos_controle(uuid,uuid,integer) to authenticated;
grant execute on function public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid) to service_role;
