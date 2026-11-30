-- Un élève inscrit après la journée locale ne fait pas partie de son effectif.
create or replace function public.calculer_faits_synthese(p_school uuid,p_class uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_timezone text; v_facts jsonb;
begin
  if p_day is null or not isfinite(p_day) then raise exception 'Date invalide' using errcode='22023'; end if;
  select s.timezone into v_timezone from public.schools s join public.classes c on c.school_id=s.id
    where s.id=p_school and c.id=p_class;
  if not found then raise exception 'Classe non autorisée ou inexistante' using errcode='42501'; end if;
  with eleves as (
    select e.id from public.students e
    left join lateral (
      select a.id,a.metadata->>'previousClass' as previous_class
      from public.audit_logs a
      where a.school_id=p_school and a.resource_type='student' and a.resource_id=e.id
        and a.action='STUDENT_UPDATED'
        and (a.metadata->>'previousClass') is distinct from (a.metadata->>'newClass')
        and a.created_at>=((p_day+1)::timestamp at time zone v_timezone)
      order by a.created_at,a.id limit 1
    ) h on true
    where e.school_id=p_school
      and e.created_at<((p_day+1)::timestamp at time zone v_timezone)
      and (case when h.id is not null then h.previous_class else e.class_id::text end)=p_class::text
      and (e.active or exists(select 1 from public.audit_logs a
        where a.school_id=p_school and a.resource_type='student' and a.resource_id=e.id
          and a.action='STUDENT_DISABLED' and a.created_at>=((p_day+1)::timestamp at time zone v_timezone)))
  ), valides as (
    select p.id,p.student_id,p.effective_time,c.type as point_type
      from public.passages p join eleves e on e.id=p.student_id
      join public.checkpoints c on c.id=p.checkpoint_id and c.school_id=p.school_id
      where p.school_id=p_school and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
      and p.effective_time >= (p_day::timestamp at time zone v_timezone)
      and p.effective_time < ((p_day+1)::timestamp at time zone v_timezone)
  ), anomalies_distinctes as (
    select distinct a.student_id,a.type,a.passage_id,a.time_window_id,
      case when a.passage_id is null and a.time_window_id is null then a.dedup_key else null end as key
      from public.anomalies a join eleves e on e.id=a.student_id
      where a.school_id=p_school and a.day=p_day and a.status='OPEN'
  )
  select jsonb_build_object(
    'enrolledStudents',(select count(*) from eleves),
    'presentStudents',(select count(distinct student_id) from valides),
    'acceptedPassages',(select count(*) from valides),
    'lateEntries',(select count(distinct p.id) from valides p join public.anomalies a on a.passage_id=p.id and a.school_id=p_school
      join public.time_windows w on w.id=a.time_window_id and w.school_id=p_school
      where p.point_type='ENTRY' and a.type='OUTSIDE_WINDOW' and a.day=p_day
        and (p.effective_time at time zone v_timezone)::time>w.ends_at),
    'outsideExits',(select count(distinct p.id) from valides p join public.anomalies a on a.passage_id=p.id and a.school_id=p_school
      where p.point_type='EXIT' and a.type='OUTSIDE_WINDOW' and a.day=p_day),
    'openAnomalies',(select count(*) from anomalies_distinctes)
  ) into v_facts;
  return v_facts;
end;
$fn$;

