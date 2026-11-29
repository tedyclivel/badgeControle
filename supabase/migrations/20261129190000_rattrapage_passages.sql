create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      d.day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    cross join lateral (select (moment_detection at time zone s.timezone)::date - n as day from generate_series(0,2) n) d
    where i.active
      and d.day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      and extract(isodow from d.day)::smallint=any(w.weekdays)
      and (d.day < (moment_detection at time zone s.timezone)::date or (moment_detection at time zone s.timezone)::time>=w.ends_at)
    order by i.school_id,i.student_id,d.day,w.position
  loop
    perform public.verrouiller_jour_eleve(c.school_id,c.student_id,c.day);
    if exists(select 1 from public.schedule_exceptions e where e.school_id=c.school_id and e.day=c.day
      and (e.student_id is null or e.student_id=c.student_id))
      or exists(select 1 from public.anomalies a where a.school_id=c.school_id and a.student_id=c.student_id
        and a.time_window_id=c.window_id and a.day=c.day and a.type='MISSING')
      or exists(select 1 from public.passages p where p.school_id=c.school_id and p.student_id=c.student_id
        and p.checkpoint_id=c.checkpoint_id and p.validation_status='ACCEPTED' and p.clock_status<>'UNRELIABLE'
        and (p.effective_time at time zone c.timezone)::date=c.day
        and (p.effective_time at time zone c.timezone)::time between c.starts_at and c.ends_at)
      then continue; end if;
    insert into public.anomalies(school_id,student_id,time_window_id,day,type,dedup_key)
      values(c.school_id,c.student_id,c.window_id,c.day,'MISSING','missing:'||c.student_id||':'||c.window_id||':'||c.day)
      on conflict(school_id,dedup_key) do nothing;
    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;
