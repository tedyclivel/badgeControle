-- Administration du référentiel par le responsable, jamais de school_id client.
create function public.importer_eleves(p_rows jsonb,p_preview boolean default true)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();r record;v_reference text;v_name text;v_class text;
  v_error text;v_errors jsonb:='[]';v_seen text[]:=array[]::text[];v_existing public.students%rowtype;
  v_existing_class text;v_valid integer:=0;v_new integer:=0;v_class_id uuid;v_total integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or p_preview is null then raise exception 'Lot invalide' using errcode='22023';end if;
  v_total:=jsonb_array_length(p_rows);
  if v_total not between 1 and 100 then raise exception 'Lot invalide' using errcode='22023';end if;
  for r in select value,ordinality from jsonb_array_elements(p_rows) with ordinality loop
    v_error:=null;v_reference:=null;v_name:=null;v_class:=null;
    if jsonb_typeof(r.value)<>'object' then v_error:='FORMAT';
    elsif (select count(*) from jsonb_object_keys(r.value))<>3
      or jsonb_typeof(r.value->'reference') is distinct from 'string'
      or jsonb_typeof(r.value->'nom') is distinct from 'string'
      or jsonb_typeof(r.value->'classe') is distinct from 'string' then v_error:='FORMAT';
    else
      v_reference:=btrim(r.value->>'reference');v_name:=btrim(r.value->>'nom');v_class:=btrim(r.value->>'classe');
      if char_length(v_reference) not between 1 and 80 or char_length(v_name) not between 2 and 160
        or char_length(v_class)>80 then v_error:='VALEURS_INVALIDES';
      elsif v_reference=any(v_seen) then v_error:='REFERENCE_DUPLIQUEE';
      else
        v_class:=coalesce(nullif(v_class,''),'Sans classe');
        v_seen:=array_append(v_seen,v_reference);
        select * into v_existing from public.students where school_id=v_school and school_reference=v_reference;
        if found then
          select name into v_existing_class from public.classes where id=v_existing.class_id and school_id=v_school;
          if not v_existing.active or v_existing.full_name<>v_name or v_existing_class is distinct from v_class then v_error:='REFERENCE_EN_CONFLIT';end if;
        else v_new:=v_new+1;end if;
      end if;
    end if;
    if v_error is not null then v_errors:=v_errors||jsonb_build_array(jsonb_build_object('ligne',r.ordinality,'code',v_error));
    else v_valid:=v_valid+1;end if;
  end loop;
  if p_preview or jsonb_array_length(v_errors)>0 then
    return jsonb_build_object('applique',false,'total',v_total,'valides',v_valid,'nouveaux',v_new,'erreurs',v_errors);
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    v_class_id:=public.creer_classe(coalesce(nullif(btrim(r.value->>'classe'),''),'Sans classe'));
    perform public.creer_eleve(btrim(r.value->>'reference'),btrim(r.value->>'nom'),v_class_id);
  end loop;
  return jsonb_build_object('applique',true,'total',v_total,'valides',v_valid,'nouveaux',v_new,'erreurs',v_errors);
end;
$fn$;

create function public.creer_point_controle(p_label text,p_type public.checkpoint_type)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;v_existing public.checkpoints%rowtype;v_label text:=btrim(p_label);
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if v_label is null or char_length(v_label) not between 2 and 120 or p_type is null then raise exception 'Point invalide' using errcode='22023';end if;
  insert into public.checkpoints(school_id,label,type) values(v_school,v_label,p_type)
    on conflict(school_id,label) do nothing returning id into v_id;
  if v_id is null then
    select * into v_existing from public.checkpoints where school_id=v_school and label=v_label;
    if not v_existing.active or v_existing.type<>p_type then raise exception 'Point en conflit' using errcode='22023';end if;
    return v_existing.id;
  end if;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'CHECKPOINT_CREATED','checkpoint',v_id);
  return v_id;
end;
$fn$;

create function public.enregistrer_terminal(p_agent uuid,p_label text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;v_existing public.devices%rowtype;v_label text:=btrim(p_label);
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if v_label is null or char_length(v_label) not between 2 and 120 then raise exception 'Terminal invalide' using errcode='22023';end if;
  if not exists(select 1 from public.profiles where id=p_agent and school_id=v_school and role='AGENT' and active) then
    raise exception 'Agent non autorisé ou inactif' using errcode='42501';end if;
  insert into public.devices(school_id,agent_id,label) values(v_school,p_agent,v_label)
    on conflict(school_id,label) do nothing returning id into v_id;
  if v_id is null then
    select * into v_existing from public.devices where school_id=v_school and label=v_label;
    if not v_existing.active or v_existing.agent_id<>p_agent then raise exception 'Terminal en conflit' using errcode='22023';end if;
    return v_existing.id;
  end if;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'DEVICE_REGISTERED','device',v_id);
  return v_id;
end;
$fn$;

create function public.configurer_itineraire(p_student uuid,p_start date,p_end date,p_windows jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;r record;v_point uuid;v_start time;v_end time;v_days smallint[];
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  if p_start is null or not isfinite(p_start) or (p_end is not null and (not isfinite(p_end) or p_end<p_start))
    or p_windows is null or jsonb_typeof(p_windows)<>'array' then raise exception 'Itinéraire invalide' using errcode='22023';end if;
  if jsonb_array_length(p_windows) not between 1 and 20 then raise exception 'Itinéraire invalide' using errcode='22023';end if;
  insert into public.itineraries(school_id,student_id,valid_from,valid_until) values(v_school,p_student,p_start,p_end) returning id into v_id;
  for r in select value,ordinality from jsonb_array_elements(p_windows) with ordinality loop
    if jsonb_typeof(r.value)<>'object' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
    if (select count(*) from jsonb_object_keys(r.value))<>4
      or jsonb_typeof(r.value->'pointId') is distinct from 'string'
      or (r.value->>'pointId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(r.value->'start') is distinct from 'string' or (r.value->>'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or jsonb_typeof(r.value->'end') is distinct from 'string' or (r.value->>'end') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or jsonb_typeof(r.value->'weekdays') is distinct from 'array' then raise exception 'Fenêtre invalide' using errcode='22023';end if;
    if jsonb_array_length(r.value->'weekdays') not between 1 and 7
      or exists(select 1 from jsonb_array_elements(r.value->'weekdays') d where jsonb_typeof(d)<>'number' or d::text !~ '^[1-7]$')
      then raise exception 'Jours invalides' using errcode='22023';end if;
    select array_agg(d::text::smallint) into v_days from jsonb_array_elements(r.value->'weekdays') d;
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

create function public.desactiver_itineraire(p_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  update public.itineraries set active=false where id=p_id and school_id=v_school and active;
  get diagnostics v_count=row_count;
  if v_count>0 then insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'ITINERARY_DISABLED','itinerary',p_id);end if;
  return v_count>0;
end;
$fn$;

create function public.creer_exception(p_student uuid,p_day date,p_type public.schedule_exception_type,p_reason text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if p_day is null or not isfinite(p_day) or p_type is null or char_length(coalesce(p_reason,''))>500
    or (p_type='HOLIDAY' and p_student is not null) or (p_type<>'HOLIDAY' and p_student is null) then
    raise exception 'Exception invalide' using errcode='22023';end if;
  if p_student is not null and not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  insert into public.schedule_exceptions(school_id,student_id,day,type,reason) values(v_school,p_student,p_day,p_type,p_reason)
    on conflict(school_id,student_id,day,type) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.schedule_exceptions where school_id=v_school and student_id is not distinct from p_student and day=p_day and type=p_type;
    return v_id;
  end if;
  update public.anomalies set status='RESOLVED',resolved_at=now() where school_id=v_school and day=p_day
    and status='OPEN' and (p_student is null or student_id=p_student);
  get diagnostics v_count=row_count;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'EXCEPTION_CREATED','schedule_exception',v_id,jsonb_build_object('resolvedCount',v_count));
  return v_id;
end;
$fn$;

create function public.desactiver_agent(p_agent uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  update public.profiles set active=false where id=p_agent and school_id=v_school and role='AGENT' and active;
  get diagnostics v_count=row_count;
  if v_count>0 then
    update public.devices set active=false,updated_at=now() where agent_id=p_agent and school_id=v_school;
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'AGENT_DISABLED','profile',p_agent);
  end if;
  return v_count>0;
end;
$fn$;
create function public.configurer_plafond_notifications(p_limit integer)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if p_limit is null or p_limit not between 0 and 1000 then raise exception 'Plafond invalide' using errcode='22023';end if;
  update public.schools set daily_message_limit=p_limit where id=v_school;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'MESSAGE_LIMIT_CHANGED','school',v_school,jsonb_build_object('limit',p_limit));
end;
$fn$;

revoke all on function public.importer_eleves(jsonb,boolean),public.creer_point_controle(text,public.checkpoint_type),
  public.enregistrer_terminal(uuid,text),public.configurer_itineraire(uuid,date,date,jsonb),public.desactiver_itineraire(uuid),
  public.creer_exception(uuid,date,public.schedule_exception_type,text),public.desactiver_agent(uuid),public.configurer_plafond_notifications(integer)
  from public,anon,authenticated,service_role;
grant execute on function public.importer_eleves(jsonb,boolean),public.creer_point_controle(text,public.checkpoint_type),
  public.enregistrer_terminal(uuid,text),public.configurer_itineraire(uuid,date,date,jsonb),public.desactiver_itineraire(uuid),
  public.creer_exception(uuid,date,public.schedule_exception_type,text),public.desactiver_agent(uuid),public.configurer_plafond_notifications(integer)
  to authenticated;
