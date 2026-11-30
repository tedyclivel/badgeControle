create function public.desactiver_eleve(p_eleve uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_active boolean;
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 select active into v_active from public.students where id=p_eleve and school_id=v_school for update;
 if not found then raise exception 'Élève non autorisé ou inexistant' using errcode='42501';end if;
 if not v_active then return false;end if;
 perform public.revoquer_acces_eleve(p_eleve);
 update public.badges set status='REVOKED',revoked_at=coalesce(revoked_at,now()),updated_at=now()
 where school_id=v_school and student_id=p_eleve and status<>'REVOKED';
 update public.students set active=false where id=p_eleve and school_id=v_school;
 insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id)
 values(v_school,auth.uid(),'STUDENT_DISABLED','student',p_eleve);
 return true;
end;
$fn$;
revoke all on function public.desactiver_eleve(uuid) from public,anon,authenticated,service_role;
grant execute on function public.desactiver_eleve(uuid) to authenticated;
