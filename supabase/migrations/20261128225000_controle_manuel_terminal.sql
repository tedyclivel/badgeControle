-- Contrôle manuel distinct : ne jamais fabriquer un QR ni un badge consommé.
alter table public.passages add column control_mode text not null default 'QR' check(control_mode in ('QR','MANUAL'));
alter table public.passages add column manual_reason text;
alter table public.passages add column identity_confirmed boolean;
alter table public.passages alter column badge_id drop not null;
alter table public.passages alter column qr_code_id drop not null;
alter table public.passages alter column challenge_id drop not null;
alter table public.passages add constraint passages_mode_integrity check(
  (control_mode='QR' and badge_id is not null and qr_code_id is not null and challenge_id is not null and manual_reason is null and identity_confirmed is null)
  or (control_mode='MANUAL' and badge_id is null and qr_code_id is null and challenge_id is null and manual_reason='NO_PHONE' and identity_confirmed is true)
);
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
  if exists(select 1 from public.schedule_exceptions e where e.school_id=new.school_id
      and e.day=v_day and (e.student_id is null or e.student_id=new.student_id)) then return new; end if;
  if new.clock_status='UNRELIABLE' or new.effective_time is null then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNRELIABLE_CLOCK','clock:'||new.id)
      on conflict do nothing;
    return new;
  end if;
  v_time := (new.effective_time at time zone v_timezone)::time;
  -- Privilégier une fenêtre applicable et effectivement respectée.
  select w.* into v_window from public.itineraries i join public.time_windows w
    on w.itinerary_id=i.id and w.school_id=i.school_id
    where i.school_id=new.school_id and i.student_id=new.student_id and i.active
    and v_day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
    and extract(isodow from v_day)::smallint=any(w.weekdays)
    and w.checkpoint_id=new.checkpoint_id
    order by (v_time between w.starts_at and w.ends_at) desc,w.position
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
  if exists(select 1 from public.passages p where p.school_id=new.school_id
      and p.student_id=new.student_id and (p.badge_id=new.badge_id or p.control_mode='MANUAL' or new.control_mode='MANUAL') and p.id<>new.id and p.validation_status='ACCEPTED'
      and p.clock_status<>'UNRELIABLE'
      and abs(extract(epoch from p.effective_time-new.effective_time))<60) then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'DUPLICATE_SCAN','duplicate:'||new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$fn$;


create or replace view public.parent_passages with(security_invoker=false) as
  select id,student_id,checkpoint_id,local_time,server_received_at,effective_time,clock_status,validation_status,control_mode
  from public.passages where public.current_user_is_parent_of(student_id);

create function public.rechercher_eleve_controle(p_device uuid,p_query text,p_class uuid default null)
returns table(student_id uuid,full_name text,class_name text)
language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_query text:=lower(btrim(p_query));
begin
  if not public.current_user_has_role_in_school('AGENT',v_school) then raise exception 'Agent non autorisé' using errcode='42501';end if;
  perform 1 from public.devices where id=p_device and school_id=v_school and agent_id=auth.uid() and active for update;
  if not found then raise exception 'Appareil non autorisé' using errcode='42501';end if;
  if v_query is null or char_length(v_query) not between 3 and 80 then raise exception 'Recherche invalide' using errcode='22023';end if;
  if (select count(*) from public.audit_logs where actor_id=auth.uid() and school_id=v_school and action='MANUAL_STUDENT_SEARCH' and created_at>now()-interval '1 minute')>=60 then
    raise exception 'Limite de recherche atteinte' using errcode='22023';end if;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'MANUAL_STUDENT_SEARCH','device',p_device);
  return query select s.id,s.full_name,c.name from public.students s left join public.classes c on c.id=s.class_id and c.school_id=s.school_id
    where s.school_id=v_school and s.active and (p_class is null or s.class_id=p_class)
      and strpos(lower(s.full_name),v_query)>0 order by s.full_name,s.id limit 10;
end;
$fn$;

create function public.enregistrer_passage_manuel(p_local_event_id uuid,p_device uuid,p_checkpoint uuid,p_student uuid,p_identity_confirmed boolean,p_reason text)
returns public.sync_result language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_hash text;v_old public.passages%rowtype;v_passage uuid;v_now timestamptz:=clock_timestamp();
begin
  if not public.current_user_has_role_in_school('AGENT',v_school) then return 'DEVICE_UNAUTHORIZED';end if;
  perform 1 from public.devices where id=p_device and school_id=v_school and agent_id=auth.uid() and active for update;
  if not found then return 'DEVICE_UNAUTHORIZED';end if;
  if not exists(select 1 from public.checkpoints where id=p_checkpoint and school_id=v_school and active) then return 'CHECKPOINT_INVALID';end if;
  if p_local_event_id is null or p_identity_confirmed is distinct from true or p_reason is distinct from 'NO_PHONE' then
    raise exception 'Contrôle manuel non confirmé' using errcode='22023';end if;
  if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  v_hash:=encode(extensions.digest(jsonb_build_object('mode','MANUAL','event',p_local_event_id,'device',p_device,
    'checkpoint',p_checkpoint,'student',p_student,'agent',auth.uid(),'reason',p_reason,'confirmed',p_identity_confirmed)::text,'sha256'),'hex');
  select * into v_old from public.passages where device_id=p_device and local_event_id=p_local_event_id;
  if found then
    if v_old.payload_hash=v_hash and v_old.control_mode='MANUAL' and v_old.sync_result_code='ACCEPTED' then return 'ALREADY_SYNCED';end if;
    return 'EVENT_CONFLICT';
  end if;
  insert into public.passages(school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,local_event_id,challenge_id,
    local_time,server_received_at,effective_time,clock_status,validation_status,sync_status,payload_hash,sync_result_code,control_mode,manual_reason,identity_confirmed)
    values(v_school,p_student,null,null,p_checkpoint,p_device,auth.uid(),p_local_event_id,null,v_now,v_now,v_now,'TRUSTED','ACCEPTED','PROCESSED',v_hash,'ACCEPTED','MANUAL',p_reason,true)
    returning id into v_passage;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'MANUAL_PASSAGE_CONFIRMED','passage',v_passage,jsonb_build_object('reason',p_reason));
  return 'ACCEPTED';
end;
$fn$;

create function public.preparer_terminal_agent(p_device uuid,p_clock_time timestamptz)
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
    'revocations',v_revocations,'revocationsComplete',v_count<=2000,'preparedAt',now());
end;
$fn$;
revoke all on function public.rechercher_eleve_controle(uuid,text,uuid),public.enregistrer_passage_manuel(uuid,uuid,uuid,uuid,boolean,text),
  public.preparer_terminal_agent(uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.rechercher_eleve_controle(uuid,text,uuid),public.enregistrer_passage_manuel(uuid,uuid,uuid,uuid,boolean,text),
  public.preparer_terminal_agent(uuid,timestamptz) to authenticated;
