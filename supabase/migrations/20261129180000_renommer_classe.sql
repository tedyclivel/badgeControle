create function public.renommer_classe(p_classe uuid,p_nom text)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_nom text:=btrim(p_nom);v_old text;
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if v_nom is null or char_length(v_nom) not between 1 and 80 then raise exception 'Nom de classe invalide' using errcode='22023';end if;
 select name into v_old from public.classes where id=p_classe and school_id=v_school for update;
 if not found then raise exception 'Classe non autorisée ou inexistante' using errcode='42501';end if;
 if v_old=v_nom then return false;end if;
 update public.classes set name=v_nom where id=p_classe and school_id=v_school;
 insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(v_school,auth.uid(),'CLASS_RENAMED','class',p_classe);
 return true;
end;
$fn$;
revoke all on function public.renommer_classe(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.renommer_classe(uuid,text) to authenticated;
