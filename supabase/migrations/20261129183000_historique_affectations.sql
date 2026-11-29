create function public.historique_affectations(p_eleve uuid,p_offset integer default 0)
returns table(date_modification timestamptz,ancienne_classe text,nouvelle_classe text)
language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if not exists(select 1 from public.students where id=p_eleve and school_id=v_school) then raise exception 'Élève non autorisé ou inexistant' using errcode='42501';end if;
 if p_offset is null or p_offset<0 then raise exception 'Pagination invalide' using errcode='22023';end if;
 return query select a.created_at,c1.name,c2.name from public.audit_logs a
 left join public.classes c1 on c1.id::text=a.metadata->>'previousClass' and c1.school_id=v_school
 left join public.classes c2 on c2.id::text=a.metadata->>'newClass' and c2.school_id=v_school
 where a.school_id=v_school and a.resource_type='student' and a.resource_id=p_eleve and a.action='STUDENT_UPDATED'
 and (a.metadata->>'previousClass') is distinct from (a.metadata->>'newClass')
 order by a.created_at desc,a.id desc limit 50 offset p_offset;
end;
$fn$;
revoke all on function public.historique_affectations(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.historique_affectations(uuid,integer) to authenticated;
create index audit_affectations_idx on public.audit_logs(school_id,resource_id,created_at desc,id desc) where action='STUDENT_UPDATED' and resource_type='student';
