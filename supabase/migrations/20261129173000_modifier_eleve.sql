create function public.modifier_eleve(p_student uuid,p_nom text,p_classe uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_old public.students%rowtype;v_nom text:=btrim(p_nom);
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if v_nom is null or char_length(v_nom) not between 2 and 160 then
    raise exception 'Nom élève invalide' using errcode='22023';
  end if;
  if not exists(select 1 from public.classes where id=p_classe and school_id=v_school) then
    raise exception 'Classe non autorisée ou inexistante' using errcode='42501';
  end if;
  select * into v_old from public.students where id=p_student and school_id=v_school and active for update;
  if not found then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  if v_old.full_name=v_nom and v_old.class_id is not distinct from p_classe then return false;end if;
  update public.students set full_name=v_nom,class_id=p_classe where id=v_old.id and school_id=v_school;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'STUDENT_UPDATED','student',v_old.id,
      jsonb_build_object('nameChanged',v_old.full_name<>v_nom,'previousClass',v_old.class_id,'newClass',p_classe));
  return true;
end;
$fn$;
revoke all on function public.modifier_eleve(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.modifier_eleve(uuid,text,uuid) to authenticated;
