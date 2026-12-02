-- Un matricule absent est NULL, jamais une chaîne vide ni un identifiant inventé.
-- L'index unique partiel existant protège toujours les matricules renseignés.
-- Sans matricule, chaque inscription crée un dossier distinct : les homonymes
-- ne doivent pas être fusionnés et un import répété ne peut pas être dédupliqué.
create or replace function public.creer_eleve(p_reference text,p_nom text,p_classe uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_ecole uuid := public.current_user_school_id();
  v_eleve public.students%rowtype;
  v_nom text := btrim(p_nom);
  v_reference text := nullif(btrim(p_reference),'');
begin
  if not public.current_user_has_role_in_school('MANAGER',v_ecole) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 160
    or char_length(v_reference)>80 then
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

create or replace function public.importer_eleves(p_rows jsonb,p_preview boolean default true)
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
      or jsonb_typeof(r.value->'reference') not in ('string','null')
      or not (r.value ? 'reference')
      or jsonb_typeof(r.value->'nom') is distinct from 'string'
      or jsonb_typeof(r.value->'classe') is distinct from 'string' then v_error:='FORMAT';
    else
      v_reference:=nullif(btrim(r.value->>'reference'),'');v_name:=btrim(r.value->>'nom');v_class:=btrim(r.value->>'classe');
      if char_length(v_reference)>80 or char_length(v_name) not between 2 and 160
        or char_length(v_class)>80 then v_error:='VALEURS_INVALIDES';
      elsif v_reference is not null and v_reference=any(v_seen) then v_error:='REFERENCE_DUPLIQUEE';
      else
        v_class:=coalesce(nullif(v_class,''),'Sans classe');
        if v_reference is not null then v_seen:=array_append(v_seen,v_reference);end if;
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

revoke all on function public.creer_eleve(text,text,uuid),public.importer_eleves(jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.creer_eleve(text,text,uuid),public.importer_eleves(jsonb,boolean) to authenticated;
