-- Réutilise les validations et l'audit du cas d'usage individuel.
-- Transaction atomique : aucun itinéraire partiellement créé si un élève est en conflit.
create function public.configurer_itineraires_lot(p_eleves uuid[],p_start date,p_end date,p_windows jsonb)
returns uuid[] language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_student uuid;v_ids uuid[]:=array[]::uuid[];
begin
 if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
 if p_eleves is null or cardinality(p_eleves) not between 1 and 100 or cardinality(p_eleves)<>(select count(distinct x) from unnest(p_eleves) x) then raise exception 'Lot invalide' using errcode='22023';end if;
 if (select count(*) from public.students s where s.school_id=v_school and s.active and s.id=any(p_eleves))<>cardinality(p_eleves) then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
 for v_student in select x from unnest(p_eleves) x order by x loop
   perform 1 from public.students s where s.id=v_student and s.school_id=v_school and s.active for update;
   if not found then raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
   v_ids:=array_append(v_ids,public.configurer_itineraire(v_student,p_start,p_end,p_windows));
 end loop;
 return v_ids;
end;
$fn$;
revoke all on function public.configurer_itineraires_lot(uuid[],date,date,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.configurer_itineraires_lot(uuid[],date,date,jsonb) to authenticated;
