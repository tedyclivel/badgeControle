-- Photos minimales privées, pour comparaison humaine uniquement.
-- Migration progressive : anciennes écoles à activer après préparation des agents.
alter table public.schools add column visual_control_required boolean not null default false;
alter table public.schools alter column visual_control_required set default true;
create table public.student_control_photos (
  student_id uuid primary key,
  school_id uuid not null,
  version uuid not null default gen_random_uuid(),
  jpeg bytea not null check(octet_length(jpeg) between 4 and 131072),
  updated_at timestamptz not null default now(),
  foreign key(student_id,school_id) references public.students(id,school_id) on delete cascade
);
alter table public.student_control_photos enable row level security;
revoke all on public.student_control_photos from public,anon,authenticated;
create table public.visual_control_events (
  device_id uuid not null,
  school_id uuid not null,
  local_event_id uuid not null,
  agent_id uuid not null,
  qr_id uuid not null references public.qr_codes(id),
  photo_version uuid,
  confirmed boolean,
  payload_hash text not null,
  result text not null,
  created_at timestamptz not null default now(),
  primary key(device_id,local_event_id),
  foreign key(device_id,school_id) references public.devices(id,school_id),
  foreign key(agent_id,school_id) references public.profiles(id,school_id)
);
alter table public.visual_control_events enable row level security;
revoke all on public.visual_control_events from public,anon,authenticated;

create function public.enregistrer_photo_controle(p_student uuid,p_jpeg_base64 text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_bytes bytea;v_version uuid;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then raise exception 'Élève non autorisé' using errcode='42501';end if;
  if p_jpeg_base64 is null or char_length(p_jpeg_base64)>174764 or p_jpeg_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Photo invalide' using errcode='22023';end if;
  begin v_bytes:=decode(p_jpeg_base64,'base64'); exception when others then raise exception 'Photo invalide' using errcode='22023';end;
  if octet_length(v_bytes) not between 4 and 131072 or substring(v_bytes from 1 for 2)<>decode('ffd8','hex')
    or substring(v_bytes from octet_length(v_bytes)-1 for 2)<>decode('ffd9','hex') then raise exception 'Photo invalide' using errcode='22023';end if;
  insert into public.student_control_photos(student_id,school_id,jpeg) values(p_student,v_school,v_bytes)
    on conflict(student_id) do update set jpeg=excluded.jpeg,version=gen_random_uuid(),updated_at=now() returning version into v_version;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'CONTROL_PHOTO_UPDATED','student',p_student);
  return v_version;
end;
$fn$;
create function public.supprimer_photo_controle(p_student uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  delete from public.student_control_photos where school_id=v_school and student_id=p_student;
  get diagnostics v_count=row_count;
  if v_count>0 then insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'CONTROL_PHOTO_REMOVED','student',p_student);end if;
  return v_count>0;
end;
$fn$;
create function public.activer_controle_visuel()
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  update public.schools set visual_control_required=true where id=v_school;
end;
$fn$;

-- Pagination par badge opaque. Le cache client ne doit contenir ni nom ni classe.
create function public.lire_photos_controle(p_device uuid,p_after uuid default null,p_limit integer default 25)
returns table(badge_id uuid,photo_version uuid,jpeg_base64 text)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('AGENT',v_school)
    or not exists(select 1 from public.devices where id=p_device and school_id=v_school and agent_id=auth.uid() and active) then raise exception 'Appareil non autorisé' using errcode='42501';end if;
  if p_limit is null or p_limit not between 1 and 25 then raise exception 'Limite invalide' using errcode='22023';end if;
  return query select b.id,p.version,replace(encode(p.jpeg,'base64'),chr(10),'')
    from public.badges b join public.student_control_photos p on p.student_id=b.student_id and p.school_id=b.school_id
    join public.students s on s.id=b.student_id and s.school_id=b.school_id
    where b.school_id=v_school and b.status='ACTIVE' and s.active and (p_after is null or b.id>p_after)
    order by b.id limit p_limit;
end;
$fn$;

-- Seule l'Edge Function, après vérification cryptographique, appelle ce point.
-- Le terminal authentifié atteste la comparaison humaine, pas une biométrie.
create function public.synchroniser_passage_visuel(p_local_event_id uuid,p_qr_code_id uuid,p_device_id uuid,p_checkpoint_id uuid,p_agent_id uuid,p_local_time timestamptz,p_clock_offset_seconds integer,p_reference_id uuid,p_confirmed boolean,p_photo_version uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid;v_required boolean;v_student uuid;v_current uuid;v_hash text;v_result text;v_old public.visual_control_events%rowtype;
begin
  select d.school_id into v_school from public.devices d join public.profiles p on p.id=d.agent_id and p.school_id=d.school_id
    where d.id=p_device_id and d.agent_id=p_agent_id and d.active and p.active and p.role='AGENT' for update of d;
  if not found then return 'DEVICE_UNAUTHORIZED';end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint_id and school_id=v_school and active) then return 'CHECKPOINT_INVALID';end if;
  select q.badge_id,b.student_id into v_current,v_student from public.qr_codes q join public.badges b on b.id=q.badge_id and b.school_id=q.school_id
    where q.id=p_qr_code_id and q.school_id=v_school;
  if not found then return 'QR_NOT_FOUND';end if;
  select visual_control_required into v_required from public.schools where id=v_school;
  if p_local_event_id is null or p_local_time is null or not isfinite(p_local_time) then raise exception 'Événement invalide' using errcode='22023';end if;
  v_hash:=encode(extensions.digest(jsonb_build_array(p_qr_code_id,p_checkpoint_id,p_agent_id,extract(epoch from p_local_time),p_clock_offset_seconds,p_reference_id,p_confirmed,p_photo_version)::text,'sha256'),'hex');
  select * into v_old from public.visual_control_events where device_id=p_device_id and local_event_id=p_local_event_id;
  if found then
    if v_old.payload_hash<>v_hash then return 'EVENT_CONFLICT';end if;
    if v_old.result='ACCEPTED' then return 'ALREADY_SYNCED';end if;
    return v_old.result;
  end if;
  if not v_required and p_confirmed is null and p_photo_version is null then
    return public.synchroniser_passage_serveur(p_local_event_id,p_qr_code_id,p_device_id,p_checkpoint_id,p_agent_id,p_local_time,p_clock_offset_seconds,p_reference_id)::text;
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
revoke all on function public.enregistrer_photo_controle(uuid,text),public.supprimer_photo_controle(uuid),public.activer_controle_visuel(),public.lire_photos_controle(uuid,uuid,integer),public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.enregistrer_photo_controle(uuid,text),public.supprimer_photo_controle(uuid),public.activer_controle_visuel(),public.lire_photos_controle(uuid,uuid,integer) to authenticated;
grant execute on function public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid) to service_role;

create or replace function public.preparer_terminal_agent(p_device uuid,p_clock_time timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_clock jsonb;v_points jsonb;v_revocations jsonb;v_count integer;
begin
  v_clock:=public.preparer_horloge_terminal(p_device,p_clock_time);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'type',type) order by id),'[]'::jsonb)
    into v_points from public.checkpoints where school_id=v_school and active;
  select count(*) into v_count from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
    where b.school_id=v_school and (b.status<>'ACTIVE' or not s.active);
  if v_count<=2000 then
    select coalesce(jsonb_agg(jsonb_build_object('badgeId',b.id,'status',b.status,'studentActive',s.active) order by b.id),'[]'::jsonb)
      into v_revocations from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
      where b.school_id=v_school and (b.status<>'ACTIVE' or not s.active);
  else v_revocations:='[]'::jsonb; end if;
  return jsonb_build_object('schoolId',v_school,'deviceId',p_device,'clock',v_clock,'checkpoints',v_points,
    'revocations',v_revocations,'revocationsComplete',v_count<=2000,'preparedAt',now(),'visualControlRequired',(select visual_control_required from public.schools where id=v_school));
end;
$fn$;
