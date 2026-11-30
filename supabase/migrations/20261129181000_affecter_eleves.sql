create function public.affecter_eleves(p_eleves uuid[],p_classe uuid)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_count integer:=0;r record;
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if p_eleves is null or cardinality(p_eleves) not between 1 and 100 or cardinality(p_eleves)<>(select count(distinct x) from unnest(p_eleves) x) then raise exception 'Lot invalide' using errcode='22023';end if;
 if not exists(select 1 from public.classes where id=p_classe and school_id=v_school) then raise exception 'Classe non autorisée ou inexistante' using errcode='42501';end if;
 perform id from public.students where id=any(p_eleves) and school_id=v_school and active order by id for update;
 get diagnostics v_count=row_count;
 if v_count<>cardinality(p_eleves) then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
 v_count:=0;
 for r in select id,class_id from public.students where id=any(p_eleves) and school_id=v_school and class_id is distinct from p_classe order by id loop
   update public.students set class_id=p_classe where id=r.id and school_id=v_school;
   insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
   values(v_school,auth.uid(),'STUDENT_UPDATED','student',r.id,jsonb_build_object('nameChanged',false,'previousClass',r.class_id,'newClass',p_classe));
   v_count:=v_count+1;
 end loop;
 return v_count;
end;
$fn$;
revoke all on function public.affecter_eleves(uuid[],uuid) from public,anon,authenticated,service_role;
grant execute on function public.affecter_eleves(uuid[],uuid) to authenticated;
