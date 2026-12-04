-- Corrige les faux doublons, sérialise les exceptions avec la détection
-- et permet de remplacer atomiquement une période d'itinéraire.

-- Un verrou partagé par établissement/jour laisse les élèves indépendants
-- traiter leurs passages en parallèle. Un jour férié prend le verrou exclusif.
create or replace function public.verrouiller_jour_eleve(p_school uuid,p_student uuid,p_day date)
returns void language plpgsql set search_path=pg_catalog as $fn$
begin
  if p_school is null or p_student is null or p_day is null then
    raise exception 'Verrou journalier invalide' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock_shared(
    hashtextextended('school:'||p_school::text||':'||p_day::text,0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended('student:'||p_school::text||':'||p_student::text||':'||p_day::text,0)
  );
end;
$fn$;
revoke execute on function public.verrouiller_jour_eleve(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.verrouiller_jour_eleve(uuid,uuid,date) to service_role;

-- Une fermeture et les versions de remplacement peuvent partager exactement
-- le même instant. Les autres mises à jour restent strictement interdites.
create or replace function public.horodater_version_itineraire()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
begin
  if tg_op='INSERT' then
    return new;
  end if;
  if (new.school_id,new.student_id,new.valid_from,new.valid_until,new.recorded_from)
    is distinct from (old.school_id,old.student_id,old.valid_from,old.valid_until,old.recorded_from)
    then raise exception 'Version itinéraire immuable' using errcode='22023'; end if;
  if old.active and not new.active then
    new.recorded_until:=coalesce(new.recorded_until,clock_timestamp());
  elsif new.active is distinct from old.active or new.recorded_until is distinct from old.recorded_until then
    raise exception 'Version itinéraire immuable' using errcode='22023';
  end if;
  return new;
end;
$fn$;
revoke execute on function public.horodater_version_itineraire() from public,anon,authenticated;

-- Un double scan est lié au même badge, pas seulement au même élève :
-- une réémission de badge ne doit pas créer de faux incident.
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
  if exists(
    select 1 from public.passages p
    where p.school_id=new.school_id and p.student_id=new.student_id
      and (p.badge_id=new.badge_id or p.control_mode='MANUAL' or new.control_mode='MANUAL')
      and p.id<>new.id
      and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
      and p.effective_time is not null
      and abs(extract(epoch from p.effective_time-new.effective_time))<60
  ) then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'DUPLICATE_SCAN','duplicate:'||new.id)
      on conflict do nothing;
  end if;
  -- Les incidents de sécurité sont détectés avant la neutralisation du planning.
  if exists(select 1 from public.schedule_exceptions e where e.school_id=new.school_id
      and e.day=v_day and (e.student_id is null or e.student_id=new.student_id)) then return new; end if;
  v_time := (new.effective_time at time zone v_timezone)::time;
  select w.* into v_window from public.itineraries i
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    where i.school_id=new.school_id and i.student_id=new.student_id
      and new.effective_time>=i.recorded_from
      and (i.recorded_until is null or new.effective_time<i.recorded_until)
      and v_day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      and not exists(
        select 1 from public.itineraries newer
        where newer.school_id=i.school_id and newer.student_id=i.student_id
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
    for v_resolved in update public.anomalies set status='RESOLVED',resolved_at=now(),passage_id=new.id
      where school_id=new.school_id and student_id=new.student_id and day=v_day
        and time_window_id=v_window.id and type='MISSING' and status='OPEN'
      returning id
    loop
      insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
        values(new.school_id,new.agent_id,'MISSING_RESOLVED','anomaly',v_resolved.id,
          jsonb_build_object('reason','LATE_SYNC_VALID_PASSAGE','passage_id',new.id));
    end loop;
  end if;
  return new;
end;
$fn$;

-- Une exception réutilise le même verrou que la détection. Pour un jour férié,
-- le verrou exclusif établissement/jour bloque brièvement toutes les détections
-- de cette journée ; pour une absence, seul l'élève concerné est bloqué.
-- Une déclaration répétée réconcilie aussi les anomalies éventuellement restées ouvertes.
create or replace function public.creer_exception(
  p_student uuid,
  p_day date,
  p_type public.schedule_exception_type,
  p_reason text default null
)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_id uuid;
  v_count integer;
  v_created boolean:=false;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if p_day is null or not isfinite(p_day) or p_type is null or char_length(coalesce(p_reason,''))>500
    or (p_type='HOLIDAY' and p_student is not null)
    or (p_type<>'HOLIDAY' and p_student is null) then
    raise exception 'Exception invalide' using errcode='22023';
  end if;
  if p_student is not null then
    if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then
      raise exception 'Élève non autorisé ou inactif' using errcode='42501';
    end if;
    perform public.verrouiller_jour_eleve(v_school,p_student,p_day);
  else
    perform pg_advisory_xact_lock(
      hashtextextended('school:'||v_school::text||':'||p_day::text,0)
    );
  end if;

  insert into public.schedule_exceptions(school_id,student_id,day,type,reason)
    values(v_school,p_student,p_day,p_type,p_reason)
    on conflict(school_id,student_id,day,type) do nothing
    returning id into v_id;
  v_created:=v_id is not null;
  if v_id is null then
    select id into v_id from public.schedule_exceptions
      where school_id=v_school and student_id is not distinct from p_student
        and day=p_day and type=p_type;
  end if;

  update public.anomalies set status='RESOLVED',resolved_at=now()
    where school_id=v_school and day=p_day and status='OPEN'
      and type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT')
      and (p_student is null or student_id=p_student);
  get diagnostics v_count=row_count;

  if v_created then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
      values(v_school,auth.uid(),'EXCEPTION_CREATED','schedule_exception',v_id,
        jsonb_build_object('resolvedCount',v_count));
  elsif v_count>0 then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
      values(v_school,auth.uid(),'EXCEPTION_RECONCILED','schedule_exception',v_id,
        jsonb_build_object('resolvedCount',v_count));
  end if;
  return v_id;
end;
$fn$;

-- Création interne d'une version avec un instant d'enregistrement fourni par
-- l'opération atomique. La fonction n'est pas exposée à l'API.
create function public.creer_version_itineraire_a_instant(
  p_student uuid,p_start date,p_end date,p_windows jsonb,p_recorded_from timestamptz
)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_id uuid;
  r record;
  v_point uuid;
  v_start time;
  v_end time;
  v_days smallint[];
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;
  if p_start is null or not isfinite(p_start)
    or (p_end is not null and (not isfinite(p_end) or p_end<p_start))
    or p_recorded_from is null or not isfinite(p_recorded_from)
    or p_windows is null or jsonb_typeof(p_windows)<>'array' then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;
  if jsonb_array_length(p_windows) not between 1 and 20 then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;

  insert into public.itineraries(school_id,student_id,valid_from,valid_until,recorded_from)
    values(v_school,p_student,p_start,p_end,p_recorded_from)
    returning id into v_id;

  for r in select value,ordinality from jsonb_array_elements(p_windows) with ordinality loop
    if jsonb_typeof(r.value)<>'object' then
      raise exception 'Fenêtre invalide' using errcode='22023';
    end if;
    if (select count(*) from jsonb_object_keys(r.value))<>4
      or jsonb_typeof(r.value->'pointId') is distinct from 'string'
      or (r.value->>'pointId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(r.value->'start') is distinct from 'string'
      or (r.value->>'start') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or jsonb_typeof(r.value->'end') is distinct from 'string'
      or (r.value->>'end') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or jsonb_typeof(r.value->'weekdays') is distinct from 'array' then
      raise exception 'Fenêtre invalide' using errcode='22023';
    end if;
    if jsonb_array_length(r.value->'weekdays') not between 1 and 7
      or exists(select 1 from jsonb_array_elements(r.value->'weekdays') d
        where jsonb_typeof(d)<>'number' or d::text !~ '^[1-7]$') then
      raise exception 'Jours invalides' using errcode='22023';
    end if;
    select array_agg(d::text::smallint) into v_days
      from jsonb_array_elements(r.value->'weekdays') d;
    if cardinality(v_days)<>(select count(distinct d) from unnest(v_days) d) then
      raise exception 'Jours invalides' using errcode='22023';
    end if;

    v_point:=(r.value->>'pointId')::uuid;
    v_start:=(r.value->>'start')::time;
    v_end:=(r.value->>'end')::time;
    if v_start>=v_end then
      raise exception 'Fenêtre invalide' using errcode='22023';
    end if;
    if not exists(select 1 from public.checkpoints
      where id=v_point and school_id=v_school and active) then
      raise exception 'Point non autorisé ou inactif' using errcode='42501';
    end if;
    if exists(select 1 from public.time_windows
      where itinerary_id=v_id and checkpoint_id=v_point
        and weekdays&&v_days and starts_at<=v_end and ends_at>=v_start) then
      raise exception 'Fenêtres ambiguës au même point' using errcode='22023';
    end if;
    insert into public.time_windows(school_id,itinerary_id,checkpoint_id,position,starts_at,ends_at,weekdays)
      values(v_school,v_id,v_point,r.ordinality::integer,v_start,v_end,v_days);
  end loop;

  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
    values(v_school,auth.uid(),'ITINERARY_CREATED','itinerary',v_id);
  return v_id;
end;
$fn$;
revoke all on function public.creer_version_itineraire_a_instant(uuid,date,date,jsonb,timestamptz)
  from public,anon,authenticated,service_role;

-- Remplace la période sélectionnée en une seule transaction. Les segments
-- avant/après sont recopiés pour conserver le planning actif et son historique.
create function public.remplacer_itineraires_lot(
  p_eleves uuid[],p_start date,p_end date,p_windows jsonb
)
returns uuid[] language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_student uuid;
  v_today date;
  v_transition timestamptz;
  v_ids uuid[]:=array[]::uuid[];
  v_replaced_ids uuid[];
  v_preserved_ids uuid[];
  v_new_id uuid;
  v_copy_id uuid;
  v_count integer;
  r public.itineraries%rowtype;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if p_eleves is null or cardinality(p_eleves) not between 1 and 100
    or cardinality(p_eleves)<>(select count(distinct x) from unnest(p_eleves) x) then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  if p_start is null or not isfinite(p_start)
    or (p_end is not null and (not isfinite(p_end) or p_end<p_start)) then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;
  if p_windows is null or jsonb_typeof(p_windows)<>'array' then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;
  if jsonb_array_length(p_windows) not between 1 and 20 then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;
  if (select count(*) from public.students s
      where s.school_id=v_school and s.active and s.id=any(p_eleves))<>cardinality(p_eleves) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;
  select (clock_timestamp() at time zone timezone)::date into v_today
    from public.schools where id=v_school;

  -- Même ordre de verrouillage que la détection des passages et exceptions.
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform public.verrouiller_jour_eleve(v_school,v_student,v_today);
  end loop;
  perform s.id from public.students s
    where s.school_id=v_school and s.active and s.id=any(p_eleves)
    order by s.id for update;
  get diagnostics v_count=row_count;
  if v_count<>cardinality(p_eleves) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;

  -- Verrouiller les versions qui seront découpées avant de choisir l'instant commun.
  perform i.id from public.itineraries i
    where i.school_id=v_school and i.student_id=any(p_eleves) and i.active
      and i.valid_from<=coalesce(p_end,'infinity'::date)
      and coalesce(i.valid_until,'infinity'::date)>=p_start
    order by i.student_id,i.valid_from,i.id for update;
  v_transition:=clock_timestamp();

  for v_student in select x from unnest(p_eleves) x order by x loop
    v_replaced_ids:=array[]::uuid[];
    v_preserved_ids:=array[]::uuid[];

    for r in
      select i.* from public.itineraries i
      where i.school_id=v_school and i.student_id=v_student and i.active
        and i.valid_from<=coalesce(p_end,'infinity'::date)
        and coalesce(i.valid_until,'infinity'::date)>=p_start
      order by i.valid_from,i.id for update
    loop
      update public.itineraries set active=false,recorded_until=v_transition
        where id=r.id and school_id=v_school;
      v_replaced_ids:=array_append(v_replaced_ids,r.id);

      if r.valid_from<p_start then
        insert into public.itineraries(
          school_id,student_id,valid_from,valid_until,active,recorded_from,
          inherited_class_id,inherited_template_version
        ) values(
          v_school,v_student,r.valid_from,p_start-1,true,v_transition,
          r.inherited_class_id,r.inherited_template_version
        ) returning id into v_copy_id;
        insert into public.time_windows(
          school_id,itinerary_id,checkpoint_id,position,starts_at,ends_at,weekdays
        )
        select w.school_id,v_copy_id,w.checkpoint_id,w.position,w.starts_at,w.ends_at,w.weekdays
          from public.time_windows w where w.itinerary_id=r.id order by w.position;
        v_preserved_ids:=array_append(v_preserved_ids,v_copy_id);
      end if;

      if p_end is not null
        and (r.valid_until is null or r.valid_until>p_end)
        and p_end<'5874897-12-31'::date then
        insert into public.itineraries(
          school_id,student_id,valid_from,valid_until,active,recorded_from,
          inherited_class_id,inherited_template_version
        ) values(
          v_school,v_student,p_end+1,r.valid_until,true,v_transition,
          r.inherited_class_id,r.inherited_template_version
        ) returning id into v_copy_id;
        insert into public.time_windows(
          school_id,itinerary_id,checkpoint_id,position,starts_at,ends_at,weekdays
        )
        select w.school_id,v_copy_id,w.checkpoint_id,w.position,w.starts_at,w.ends_at,w.weekdays
          from public.time_windows w where w.itinerary_id=r.id order by w.position;
        v_preserved_ids:=array_append(v_preserved_ids,v_copy_id);
      end if;
    end loop;

    v_new_id:=public.creer_version_itineraire_a_instant(
      v_student,p_start,p_end,p_windows,v_transition
    );
    v_ids:=array_append(v_ids,v_new_id);
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
      values(v_school,auth.uid(),'ITINERARY_REPLACED','itinerary',v_new_id,
        jsonb_build_object(
          'replacedItineraries',v_replaced_ids,
          'preservedSegments',v_preserved_ids,
          'recordedAt',v_transition
        ));
  end loop;
  return v_ids;
end;
$fn$;
revoke all on function public.remplacer_itineraires_lot(uuid[],date,date,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.remplacer_itineraires_lot(uuid[],date,date,jsonb) to authenticated;
