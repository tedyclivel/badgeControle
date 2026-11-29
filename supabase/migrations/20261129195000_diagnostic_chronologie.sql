-- Diagnostic chronologique non bloquant, recalculé sur les heures effectives.
create function public.verifier_chronologie_eleve(p_student uuid,p_day date)
returns table(passage_id uuid,heure timestamptz,point public.checkpoint_type,precedent public.checkpoint_type)
language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_zone text;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then
    raise exception 'Action réservée au responsable' using errcode='42501';
  end if;
  if p_day is null or not isfinite(p_day) then raise exception 'Date invalide' using errcode='22023';end if;
  if not exists(select 1 from public.students s where s.id=p_student and s.school_id=v_school) then
    raise exception 'Élève non autorisé' using errcode='42501';
  end if;
  select timezone into v_zone from public.schools where id=v_school;
  return query with ordonnes as (
    select p.id,p.effective_time,c.type,lag(c.type) over(order by p.effective_time,p.id) as avant
    from public.passages p join public.checkpoints c on c.id=p.checkpoint_id and c.school_id=p.school_id
    where p.school_id=v_school and p.student_id=p_student and p.validation_status='ACCEPTED'
      and p.clock_status<>'UNRELIABLE' and c.type in ('ENTRY','EXIT')
      and p.effective_time >= (p_day::timestamp at time zone v_zone)
      and p.effective_time < ((p_day+1)::timestamp at time zone v_zone)
  ) select o.id,o.effective_time,o.type,o.avant from ordonnes o
    where o.type=o.avant order by o.effective_time,o.id;
end;
$fn$;
revoke all on function public.verifier_chronologie_eleve(uuid,date) from public,anon,authenticated;
grant execute on function public.verifier_chronologie_eleve(uuid,date) to authenticated;
