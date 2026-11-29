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
  if new.clock_status='UNRELIABLE' or new.effective_time is null then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'UNRELIABLE_CLOCK','clock:'||new.id)
      on conflict do nothing;
    return new;
  end if;
  if exists(select 1 from public.passages p where p.school_id=new.school_id
      and p.student_id=new.student_id and p.id<>new.id and p.validation_status='ACCEPTED'
      and p.clock_status<>'UNRELIABLE'
      and abs(extract(epoch from p.effective_time-new.effective_time))<60) then
    insert into public.anomalies(school_id,student_id,passage_id,day,type,dedup_key)
      values(new.school_id,new.student_id,new.id,v_day,'DUPLICATE_SCAN','duplicate:'||new.id)
      on conflict do nothing;
  end if;
  if exists(select 1 from public.schedule_exceptions e where e.school_id=new.school_id
      and e.day=v_day and (e.student_id is null or e.student_id=new.student_id)) then return new; end if;
  v_time := (new.effective_time at time zone v_timezone)::time;
  -- Privilégier une fenêtre applicable et effectivement respectée.
  select w.* into v_window from public.itineraries i join public.time_windows w
    on w.itinerary_id=i.id and w.school_id=i.school_id
    where i.school_id=new.school_id and i.student_id=new.student_id
    and (i.active or new.effective_time < i.updated_at)
    and v_day between i.valid_from and coalesce(i.valid_until,'infinity'::date)
    and extract(isodow from v_day)::smallint=any(w.weekdays)
    and w.checkpoint_id=new.checkpoint_id
    order by (v_time between w.starts_at and w.ends_at) desc,
      least(abs(extract(epoch from (v_time-w.starts_at))),abs(extract(epoch from (v_time-w.ends_at)))),
      i.active desc,i.updated_at desc,w.position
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
  return new;
end;
$fn$;

