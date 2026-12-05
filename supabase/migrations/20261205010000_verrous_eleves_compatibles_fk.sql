-- Les lecteurs du planning insèrent des anomalies/passages qui prennent KEY SHARE
-- sur students via les clés étrangères. Ne pas prendre FOR UPDATE sur un élève
-- avant d'attendre le planning exclusif : ce serait une inversion avec le lecteur.
-- NO KEY UPDATE sérialise les écrivains et reste compatible avec KEY SHARE.
-- Ces fonctions ne modifient pas les clés de l'élève ; les verrous d'itinéraires
-- et les verrous journaliers restent inchangés.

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
      where s.id=v_student and s.school_id=v_school and s.active for no key update;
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
    where s.id=v_student and s.school_id=v_school for no key update;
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
    order by s.id for no key update;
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
    order by s.id for no key update;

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

create or replace function public.appliquer_modele_classe(p_student uuid)
returns text language plpgsql security definer set search_path=pg_catalog as $fn$
declare st public.students%rowtype;m public.class_schedule_templates%rowtype;v_day date;v_route uuid;
begin
 select * into st from public.students where id=p_student for no key update;
 if not found or not st.active then return 'INACTIVE';end if;
 select * into m from public.class_schedule_templates where class_id=st.class_id and school_id=st.school_id for share;
 select (clock_timestamp() at time zone timezone)::date into v_day from public.schools where id=st.school_id;
 update public.itineraries set active=false where student_id=st.id and school_id=st.school_id and active and inherited_class_id is not null
   and (inherited_class_id is distinct from m.class_id or inherited_template_version is distinct from m.version);
 if m.class_id is null then return 'NO_TEMPLATE';end if;
 if exists(select 1 from public.itineraries where student_id=st.id and school_id=st.school_id and active and inherited_class_id is null and coalesce(valid_until,'infinity'::date)>=v_day) then return 'CUSTOM';end if;
 if exists(select 1 from public.itineraries where student_id=st.id and school_id=st.school_id and active and inherited_class_id=m.class_id and inherited_template_version=m.version) then return 'UNCHANGED';end if;
 -- La même RPC individuelle valide les fenêtres et produit l'audit.
 v_route:=public.configurer_itineraire(st.id,v_day,null,m.windows);
 update public.itineraries set inherited_class_id=m.class_id,inherited_template_version=m.version where id=v_route;
 return 'APPLIED';
end;
$fn$;
