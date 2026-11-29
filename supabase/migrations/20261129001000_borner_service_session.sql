create or replace function public.preparer_terminal_agent(p_device uuid,p_clock_time timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare v_school uuid:=public.current_user_school_id();v_clock jsonb;v_points jsonb;v_revocations jsonb;v_count integer;v_session_expires timestamptz;
begin
  v_clock:=public.preparer_horloge_terminal(p_device,p_clock_time);
  select least(created_at+interval '24 hours',coalesce(not_after,'infinity'::timestamptz)) into v_session_expires from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid();
  if v_session_expires is null or v_session_expires<=now() then raise exception 'Session indisponible' using errcode='42501';end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'type',type) order by id),'[]'::jsonb)
    into v_points from public.checkpoints where school_id=v_school and active;
  select count(*) into v_count from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
    where b.school_id=v_school and (b.status<>'ACTIVE' or not s.active);
  if v_count<=2000 then
    select coalesce(jsonb_agg(jsonb_build_object('badgeId',b.id,'status',b.status,'studentActive',s.active) order by b.id),'[]'::jsonb)
      into v_revocations from public.badges b join public.students s on s.id=b.student_id and s.school_id=b.school_id
      where b.school_id=v_school and (b.status<>'ACTIVE' or not s.active);
  else v_revocations:='[]'::jsonb; end if;
  return jsonb_build_object('schoolId',v_school,'deviceId',p_device,'clock',v_clock,'checkpoints',v_points,
    'revocations',v_revocations,'revocationsComplete',v_count<=2000,'preparedAt',now(),'sessionExpiresAt',v_session_expires,'visualControlRequired',(select visual_control_required from public.schools where id=v_school));
end;
$fn$;
