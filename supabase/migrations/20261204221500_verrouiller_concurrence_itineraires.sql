-- Sérialiser les lectures du planning avec ses modifications.
-- Les lecteurs prennent un verrou partagé par élève avant de lire les versions.
-- Les écritures verrouillent d'abord les lignes d'élève dans l'ordre UUID, puis le planning exclusif et les jours.

create function public.verrouiller_planning_eleve(p_school uuid,p_student uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_school is null or p_student is null then
    raise exception 'Verrou planning invalide' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock_shared(
    hashtextextended('itinerary:'||p_school::text||':'||p_student::text,0)
  );
end;
$fn$;

create function public.verrouiller_planning_eleve_ecriture(p_school uuid,p_student uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_school is null or p_student is null then
    raise exception 'Verrou planning invalide' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('itinerary:'||p_school::text||':'||p_student::text,0)
  );
end;
$fn$;

revoke all on function public.verrouiller_planning_eleve(uuid,uuid),
  public.verrouiller_planning_eleve_ecriture(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.verrouiller_planning_eleve(uuid,uuid),
  public.verrouiller_planning_eleve_ecriture(uuid,uuid) to service_role;

-- Lectures : planning partagé, puis établissement/jour, puis élève/jour.
-- Écritures : lignes d'élève (UUID), planning exclusif, puis verrous journaliers.
create or replace function public.verrouiller_jour_eleve(p_school uuid,p_student uuid,p_day date)
returns void language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if p_school is null or p_student is null or p_day is null then
    raise exception 'Verrou journalier invalide' using errcode='22023';
  end if;
  perform public.verrouiller_planning_eleve(p_school,p_student);
  perform pg_advisory_xact_lock_shared(
    hashtextextended('school:'||p_school::text||':'||p_day::text,0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended('student:'||p_school::text||':'||p_student::text||':'||p_day::text,0)
  );
end;
$fn$;
revoke execute on function public.verrouiller_jour_eleve(uuid,uuid,date)
  from public,anon,authenticated;
grant execute on function public.verrouiller_jour_eleve(uuid,uuid,date) to service_role;

-- Garde-fou au niveau table : aucune écriture sur une version d'itinéraire
-- ne peut contourner le verrou exclusif utilisé par les RPC métier.
create function public.verrouiller_ecriture_itineraire()
returns trigger language plpgsql security definer set search_path=pg_catalog as $fn$
begin
  if tg_op='DELETE' then
    perform public.verrouiller_planning_eleve_ecriture(old.school_id,old.student_id);
    return old;
  elsif tg_op='UPDATE'
    and (new.school_id,new.student_id) is distinct from (old.school_id,old.student_id) then
    -- Deux clés éventuelles sont toujours prises dans le même ordre.
    if (old.school_id,old.student_id)<(new.school_id,new.student_id) then
      perform public.verrouiller_planning_eleve_ecriture(old.school_id,old.student_id);
      perform public.verrouiller_planning_eleve_ecriture(new.school_id,new.student_id);
    else
      perform public.verrouiller_planning_eleve_ecriture(new.school_id,new.student_id);
      perform public.verrouiller_planning_eleve_ecriture(old.school_id,old.student_id);
    end if;
    return new;
  else
    perform public.verrouiller_planning_eleve_ecriture(new.school_id,new.student_id);
    return new;
  end if;
end;
$fn$;
revoke all on function public.verrouiller_ecriture_itineraire()
  from public,anon,authenticated,service_role;
drop trigger if exists itineraries_verrouiller_ecriture on public.itineraries;
create trigger itineraries_verrouiller_ecriture
before insert or update or delete on public.itineraries
for each row execute function public.verrouiller_ecriture_itineraire();

-- Les RPC de création prennent le verrou avant leur première écriture.
create or replace function public.configurer_itineraire(
  p_student uuid,p_start date,p_end date,p_windows jsonb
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
  perform 1 from public.students
    where id=p_student and school_id=v_school and active for key share;
  if not found then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;
  if p_start is null or not isfinite(p_start)
    or (p_end is not null and (not isfinite(p_end) or p_end<p_start))
    or p_windows is null or jsonb_typeof(p_windows)<>'array' then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;
  if jsonb_array_length(p_windows) not between 1 and 20 then
    raise exception 'Itinéraire invalide' using errcode='22023';
  end if;

  perform public.verrouiller_planning_eleve_ecriture(v_school,p_student);
  insert into public.itineraries(school_id,student_id,valid_from,valid_until,recorded_from)
    values(v_school,p_student,p_start,p_end,clock_timestamp())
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

-- Le lot historique de création suit le même ordre de verrouillage avant
-- de prendre les verrous de lignes des élèves.
create or replace function public.configurer_itineraires_lot(
  p_eleves uuid[],p_start date,p_end date,p_windows jsonb
)
returns uuid[] language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_student uuid;
  v_ids uuid[]:=array[]::uuid[];
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if p_eleves is null or cardinality(p_eleves) not between 1 and 100
    or cardinality(p_eleves)<>(select count(distinct x) from unnest(p_eleves) x) then
    raise exception 'Lot invalide' using errcode='22023';
  end if;
  if (select count(*) from public.students s
    where s.school_id=v_school and s.active and s.id=any(p_eleves))<>cardinality(p_eleves) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;

  -- Même ordre que les remplacements et les héritages de classe : lignes d'élève,
  -- puis verrous exclusifs de planning, tous deux triés par UUID.
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform 1 from public.students s
      where s.id=v_student and s.school_id=v_school and s.active for update;
    if not found then
      raise exception 'Élève non autorisé ou inactif' using errcode='42501';
    end if;
  end loop;
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform public.verrouiller_planning_eleve_ecriture(v_school,v_student);
  end loop;
  for v_student in select x from unnest(p_eleves) x order by x loop
    v_ids:=array_append(v_ids,
      public.configurer_itineraire(v_student,p_start,p_end,p_windows));
  end loop;
  return v_ids;
end;
$fn$;

-- La désactivation prend le verrou avant le verrou de ligne implicite de UPDATE.
create or replace function public.desactiver_itineraire(p_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_student uuid;
  v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  select i.student_id into v_student
    from public.itineraries i
    where i.id=p_id and i.school_id=v_school and i.active;
  if not found then
    return false;
  end if;

  perform 1 from public.students s
    where s.id=v_student and s.school_id=v_school for update;
  if not found then
    return false;
  end if;
  perform public.verrouiller_planning_eleve_ecriture(v_school,v_student);
  update public.itineraries set active=false
    where id=p_id and school_id=v_school and active;
  get diagnostics v_count=row_count;
  if v_count>0 then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_school,auth.uid(),'ITINERARY_DISABLED','itinerary',p_id);
  end if;
  return v_count>0;
end;
$fn$;

-- Remplacement atomique : tous les verrous exclusifs d'élèves sont pris,
-- dans l'ordre UUID, avant les verrous journaliers et les verrous de lignes.
create or replace function public.remplacer_itineraires_lot(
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

  -- Prendre d'abord les lignes d'élève, dans l'ordre UUID, comme les
  -- héritages de classe et les créations par lot. Aucun verrou de planning
  -- n'est conservé en attendant un verrou de ligne.
  perform s.id from public.students s
    where s.school_id=v_school and s.active and s.id=any(p_eleves)
    order by s.id for update;
  get diagnostics v_count=row_count;
  if v_count<>cardinality(p_eleves) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';
  end if;
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform public.verrouiller_planning_eleve_ecriture(v_school,v_student);
  end loop;
  for v_student in select x from unnest(p_eleves) x order by x loop
    perform public.verrouiller_jour_eleve(v_school,v_student,v_today);
  end loop;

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


-- Un itinéraire manuel futur ne doit pas supprimer le planning de classe
-- entre aujourd'hui et sa date de début : le modèle couvre le segment libre.
create or replace function public.appliquer_modele_classe(p_student uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  st public.students%rowtype;
  m public.class_schedule_templates%rowtype;
  v_day date;
  v_next_start date;
  v_end date;
  v_route uuid;
begin
  select * into st from public.students where id=p_student for update;
  if not found or not st.active then
    return 'INACTIVE';
  end if;
  select * into m from public.class_schedule_templates
    where class_id=st.class_id and school_id=st.school_id for share;
  select (clock_timestamp() at time zone timezone)::date into v_day
    from public.schools where id=st.school_id;

  update public.itineraries set active=false
    where student_id=st.id and school_id=st.school_id and active
      and inherited_class_id is not null
      and (inherited_class_id is distinct from m.class_id
        or inherited_template_version is distinct from m.version);

  if m.class_id is null then
    return 'NO_TEMPLATE';
  end if;

  -- Un itinéraire manuel qui couvre aujourd'hui reste prioritaire.
  if exists(
    select 1 from public.itineraries
    where student_id=st.id and school_id=st.school_id and active
      and inherited_class_id is null
      and valid_from<=v_day and coalesce(valid_until,'infinity'::date)>=v_day
  ) then
    return 'CUSTOM';
  end if;

  -- Ne pas chevaucher un itinéraire déjà programmé dans le futur.
  select min(valid_from) into v_next_start
    from public.itineraries
    where student_id=st.id and school_id=st.school_id and active
      and valid_from>v_day;
  if v_next_start is not null then
    v_end:=v_next_start-1;
  else
    v_end:=null;
  end if;

  if exists(
    select 1 from public.itineraries
    where student_id=st.id and school_id=st.school_id and active
      and inherited_class_id=m.class_id
      and inherited_template_version=m.version
      and valid_from<=v_day and coalesce(valid_until,'infinity'::date)>=v_day
  ) then
    return 'UNCHANGED';
  end if;

  v_route:=public.configurer_itineraire(st.id,v_day,v_end,m.windows);
  update public.itineraries
    set inherited_class_id=m.class_id,inherited_template_version=m.version
    where id=v_route;
  return 'APPLIED';
end;
$fn$;

-- Les modèles de classe suivent aussi l'ordre ligne d'élève -> planning.
-- Sans ce pré-verrouillage, un changement de classe et un remplacement de
-- parcours pourraient s'attendre mutuellement sur la ligne élève et le planning.
create or replace function public.configurer_horaires_classe(p_class uuid,p_windows jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_school uuid:=public.current_user_school_id();
  v_id uuid;
  v_result text;
  v_applied integer:=0;
  v_custom integer:=0;
  v_unchanged integer:=0;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if not exists(select 1 from public.classes where id=p_class and school_id=v_school) then
    raise exception 'Classe non autorisée ou inexistante' using errcode='42501';
  end if;
  perform public.valider_modele_classe(v_school,p_windows);

  -- Tous les élèves concernés sont verrouillés avant la ligne du modèle.
  perform s.id from public.students s
    where s.school_id=v_school and s.class_id=p_class and s.active
    order by s.id for update;

  insert into public.class_schedule_templates as t(class_id,school_id,windows)
    values(p_class,v_school,p_windows)
    on conflict(class_id) do update
      set windows=excluded.windows,version=gen_random_uuid(),updated_at=clock_timestamp()
      where t.windows is distinct from excluded.windows;

  for v_id in
    select id from public.students
    where school_id=v_school and class_id=p_class and active
    order by id
  loop
    v_result:=public.appliquer_modele_classe(v_id);
    if v_result='APPLIED' then
      v_applied:=v_applied+1;
    elsif v_result='CUSTOM' then
      v_custom:=v_custom+1;
    elsif v_result='UNCHANGED' then
      v_unchanged:=v_unchanged+1;
    end if;
  end loop;

  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'CLASS_SCHEDULE_CONFIGURED','class',p_class,
      jsonb_build_object('applied',v_applied,'custom',v_custom,'unchanged',v_unchanged));
  return jsonb_build_object('applied',v_applied,'custom',v_custom,'unchanged',v_unchanged);
end;
$fn$;

-- La détection verrouille chaque élève AVANT de lire ses versions d'itinéraire.
-- La requête interne est volontairement exécutée après le verrou : elle voit
-- donc l'état validé si une modification était en cours au début du cycle.
create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare
  v_scope record;
  c record;
  v_count integer:=0;
  v_inserted integer;
begin
  if moment_detection is null then
    raise exception 'Instant requis' using errcode='22023';
  end if;

  for v_scope in
    select distinct i.school_id,i.student_id
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.schools scope_school on scope_school.id=i.school_id
    where i.valid_from<=(moment_detection at time zone scope_school.timezone)::date
      and coalesce(i.valid_until,'infinity'::date)>=
        (moment_detection at time zone scope_school.timezone)::date-2
    order by i.school_id,i.student_id
  loop
    perform public.verrouiller_planning_eleve(v_scope.school_id,v_scope.student_id);

    for c in
      select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,
        w.starts_at,w.ends_at,d.day,s.timezone
      from public.itineraries i
      join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
      join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
      join public.schools s on s.id=i.school_id
      cross join lateral (
        select (moment_detection at time zone s.timezone)::date-n as day
        from generate_series(0,2) n
      ) d
      where i.school_id=v_scope.school_id and i.student_id=v_scope.student_id
        and (d.day+w.ends_at) at time zone s.timezone>=i.recorded_from
        and (i.recorded_until is null
          or (d.day+w.ends_at) at time zone s.timezone<i.recorded_until)
        and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
        and not exists (
          select 1 from public.itineraries newer
          where newer.school_id=i.school_id and newer.student_id=i.student_id
            and (newer.recorded_from,newer.id)>(i.recorded_from,i.id)
            and (d.day+w.ends_at) at time zone s.timezone>=newer.recorded_from
            and (newer.recorded_until is null
              or (d.day+w.ends_at) at time zone s.timezone<newer.recorded_until)
            and d.day between newer.valid_from and coalesce(newer.valid_until,'infinity'::date)
        )
        and extract(isodow from d.day)::smallint=any(w.weekdays)
        and (
          d.day<(moment_detection at time zone s.timezone)::date
          or (moment_detection at time zone s.timezone)::time>=w.ends_at
        )
      order by i.school_id,i.student_id,d.day,w.position
    loop
      perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
      if exists(select 1 from public.schedule_exceptions e
          where e.school_id=c.school_id and e.day=c.day
            and (e.student_id is null or e.student_id=c.student_id))
        or exists(select 1 from public.anomalies a
          where a.school_id=c.school_id and a.student_id=c.student_id
            and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
        or exists(select 1 from public.passages p
          where p.school_id=c.school_id and p.student_id=c.student_id
            and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED'
            and p.clock_status<>'UNRELIABLE'
            and (p.effective_time at time zone c.timezone)::date=c.day
            and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
        then
          continue;
      end if;

      insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
        values(c.school_id,c.student_id,c.window_id,c.day,'MISSING',
          'missing:'||c.student_id||':'||c.window_id||':'||c.day)
        on conflict(school_id,dedup_key) do nothing;
      get diagnostics v_inserted=row_count;
      v_count:=v_count+v_inserted;
    end loop;
  end loop;
  return v_count;
end;
$fn$;
revoke execute on function public.detecter_passages_manquants(timestamptz)
  from public,anon,authenticated;
grant execute on function public.detecter_passages_manquants(timestamptz) to service_role;
