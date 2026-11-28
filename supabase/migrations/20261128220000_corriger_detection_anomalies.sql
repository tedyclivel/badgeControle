-- Sérialise la détection d'une absence et la réception d'un passage pour
-- le même élève et le même jour, y compris lors d'une synchronisation tardive.
create function public.verrouiller_jour_eleve(p_school uuid,p_student uuid,p_day date)
returns void language sql set search_path=pg_catalog as $fn$
  select pg_advisory_xact_lock(hashtextextended(p_school::text||':'||p_student::text||':'||p_day::text,0));
$fn$;
revoke execute on function public.verrouiller_jour_eleve(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.verrouiller_jour_eleve(uuid,uuid,date) to service_role;

create or replace function public.detecter_anomalies_passage()
returns trigger language plpgsql set search_path=pg_catalog as $fn$
declare
  v_timezone text; v_day date; v_time time;
  v_window public.time_windows%rowtype;
  v_resolved record;
begin
  if new.validation_status<>'ACCEPTED' then return new; end if;
  select timezone into v_timezone from public.schools where id=new.school_id;
  v_day := (case when new.clock_status='UNRELIABLE' or new.effective_time is null
    then new.server_received_at else new.effective_time end at time zone v_timezone)::date;
  perform public.verrouiller_jour_eleve(new.school_id,new.student_id,v_day);
  if exists(select 1 from public.schedule_exceptions e where e.school_id=new.school_id
      and e.day=v_day and (e.student_id is null or e.student_id=new.student_id)) then return new; end if;
  if new.clock_status='UNRELIABLE' or new.effective_time is null then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNRELIABLE_CLOCK','clock:'||new.id)
      on conflict do nothing;
    return new;
  end if;
  v_time := (new.effective_time at time zone v_timezone)::time;
  -- Privilégier une fenêtre applicable et effectivement respectée.
  select w.* into v_window from public.itineraries i join public.time_windows w
    on w.itinerary_id=i.id and w.school_id=i.school_id
    where i.school_id=new.school_id and i.student_id=new.student_id and i.active
    and v_day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
    and extract(isodow from v_day)::smallint=any(w.weekdays)
    and w.checkpoint_id=new.checkpoint_id
    order by (v_time between w.starts_at and w.ends_at) desc,w.position
    limit 1;
  if not found then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNEXPECTED_CHECKPOINT','unexpected:'||new.id)
      on conflict do nothing;
  elsif v_time not between v_window.starts_at and v_window.ends_at then
    insert into public.anomalies(school_id,student_id,passage_id,time_window_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_window.id,v_day,'OUTSIDE_WINDOW','outside:'||new.id)
      on conflict do nothing;
  else
    -- Ne jamais effacer une anomalie déjà notifiée : conserver son identité,
    -- l'heure de résolution, le passage justificatif et le motif d'audit.
    for v_resolved in update public.anomalies set status='RESOLVED',resolved_at=now(),passage_id=new.id
      where school_id=new.school_id and student_id=new.student_id and day=v_day
        and time_window_id=v_window.id and type='MISSING' and status='OPEN'
      returning id loop
      insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id,metadata)
        values(new.school_id,new.agent_id,'MISSING_RESOLVED','anomaly',v_resolved.id,
          jsonb_build_object('reason','LATE_SYNC_VALID_PASSAGE','passage_id',new.id));
    end loop;
  end if;
  if exists(select 1 from public.passages p where p.school_id=new.school_id
      and p.badge_id=new.badge_id and p.id<>new.id and p.validation_status='ACCEPTED'
      and p.clock_status<>'UNRELIABLE'
      and abs(extract(epoch from p.effective_time-new.effective_time))<60) then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'DUPLICATE_SCAN','duplicate:'||new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$fn$;

create or replace function public.detecter_passages_manquants(moment_detection timestamptz default now())
returns integer language plpgsql set search_path=pg_catalog as $fn$
declare c record; v_count integer:=0; v_inserted integer;
begin
  if moment_detection is null then raise exception 'Instant requis' using errcode='22023'; end if;
  for c in select i.school_id,i.student_id,w.id as window_id,w.checkpoint_id,w.starts_at,w.ends_at,
      (moment_detection at time zone s.timezone)::date as day,s.timezone
    from public.itineraries i
    join public.students st on st.id=i.student_id and st.school_id=i.school_id and st.active
    join public.time_windows w on w.itinerary_id=i.id and w.school_id=i.school_id
    join public.schools s on s.id=i.school_id
    where i.active
      and (moment_detection at time zone s.timezone)::date between i.valid_from and coalesce(i.valid_until,'infinity'::date)
      and extract(isodow from moment_detection at time zone s.timezone)::smallint=any(w.weekdays)
      and (moment_detection at time zone s.timezone)::time>=w.ends_at
    order by i.school_id,i.student_id,w.position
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
revoke execute on function public.detecter_passages_manquants(timestamptz),public.detecter_anomalies_passage() from public,anon,authenticated;
grant execute on function public.detecter_passages_manquants(timestamptz) to service_role;

-- Le planificateur PostgreSQL est indépendant du navigateur.
create extension if not exists pg_cron;
select cron.schedule('passage-missing-windows','* * * * *',
  'select public.detecter_passages_manquants(now());');
