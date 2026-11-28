-- Les élèves historiques restent compatibles. Les nouveaux élèves saisis
-- via RPC disposent d'une référence scolaire stable, unique dans leur école.
alter table public.students add column school_reference text
  check (school_reference is null or char_length(school_reference) between 1 and 80);
create unique index students_school_reference_unique
  on public.students(school_id,school_reference) where school_reference is not null;

create function public.creer_classe(p_nom text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_ecole uuid := public.current_user_school_id();
  v_id uuid;
  v_nom text := btrim(p_nom);
begin
  if not public.current_user_has_role_in_school('MANAGER',v_ecole) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if v_nom is null or char_length(v_nom) not between 1 and 80 then
    raise exception 'Nom de classe invalide' using errcode='22023';
  end if;
  insert into public.classes(school_id,name) values(v_ecole,v_nom)
    on conflict(school_id,name) do nothing returning id into v_id;
  if v_id is not null then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_ecole,auth.uid(),'CLASS_CREATED','class',v_id);
  else
    select id into v_id from public.classes where school_id=v_ecole and name=v_nom;
  end if;
  return v_id;
end;
$fn$;

create function public.creer_eleve(p_reference text,p_nom text,p_classe uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_ecole uuid := public.current_user_school_id();
  v_eleve public.students%rowtype;
  v_nom text := btrim(p_nom);
  v_reference text := btrim(p_reference);
begin
  if not public.current_user_has_role_in_school('MANAGER',v_ecole) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 160
    or v_reference is null or char_length(v_reference) not between 1 and 80 then
    raise exception 'Informations élève invalides' using errcode='22023';
  end if;
  if not exists(select 1 from public.classes where id=p_classe and school_id=v_ecole) then
    raise exception 'Classe non autorisée ou inexistante' using errcode='42501';
  end if;
  insert into public.students(school_id,class_id,full_name,school_reference)
    values(v_ecole,p_classe,v_nom,v_reference)
    on conflict(school_id,school_reference) where school_reference is not null
    do nothing returning * into v_eleve;
  if found then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
      values(v_ecole,auth.uid(),'STUDENT_CREATED','student',v_eleve.id);
  else
    select * into v_eleve from public.students
      where school_id=v_ecole and school_reference=v_reference;
    if not found or v_eleve.full_name<>v_nom or v_eleve.class_id<>p_classe or not v_eleve.active then
      raise exception 'Référence scolaire déjà utilisée' using errcode='22023';
    end if;
  end if;
  return v_eleve.id;
end;
$fn$;
revoke all on function public.creer_classe(text),public.creer_eleve(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.creer_classe(text),public.creer_eleve(text,text,uuid) to authenticated;
