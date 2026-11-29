create or replace function public.creer_exception(p_student uuid,p_day date,p_type public.schedule_exception_type,p_reason text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_id uuid;v_count integer;
begin
  if not public.current_user_has_role_in_school('MANAGER',v_school) then raise exception 'Action réservée au responsable' using errcode='42501';end if;
  if p_day is null or not isfinite(p_day) or p_type is null or char_length(coalesce(p_reason,''))>500
    or (p_type='HOLIDAY' and p_student is not null) or (p_type<>'HOLIDAY' and p_student is null) then
    raise exception 'Exception invalide' using errcode='22023';end if;
  if p_student is not null and not exists(select 1 from public.students where id=p_student and school_id=v_school and active) then
    raise exception 'Élève non autorisé ou inactif' using errcode='42501';end if;
  insert into public.schedule_exceptions(school_id,student_id,day,type,reason) values(v_school,p_student,p_day,p_type,p_reason)
    on conflict(school_id,student_id,day,type) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.schedule_exceptions where school_id=v_school and student_id is not distinct from p_student and day=p_day and type=p_type;
    return v_id;
  end if;
  update public.anomalies set status='RESOLVED',resolved_at=now() where school_id=v_school and day=p_day
    and status='OPEN' and type in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT') and (p_student is null or student_id=p_student);
  get diagnostics v_count=row_count;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
    values(v_school,auth.uid(),'EXCEPTION_CREATED','schedule_exception',v_id,jsonb_build_object('resolvedCount',v_count));
  return v_id;
end;
$fn$;
