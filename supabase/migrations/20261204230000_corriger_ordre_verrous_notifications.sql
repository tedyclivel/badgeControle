-- Éviter une inversion de verrous entre jour férié et remplacement d'itinéraire.
-- La préparation des notifications réserve le quota journalier, mais ne lit pas
-- le planning : elle ne doit donc jamais reprendre le verrou de planning après
-- avoir pris le verrou établissement/jour.
create or replace function public.preparer_notification(p_anomaly uuid,p_kind text)
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  a public.anomalies%rowtype;
  v_limit integer;
  v_total integer;
  v_day date;
  v_parent record;
  v_inserted integer;
  v_count integer:=0;
begin
  select * into a from public.anomalies where id=p_anomaly;
  if not found or p_kind not in ('ANOMALY','RECTIFICATION') then
    raise exception 'Notification invalide' using errcode='22023';
  end if;
  if a.student_id is null then
    raise exception 'Notification invalide' using errcode='22023';
  end if;

  select daily_message_limit,(now() at time zone timezone)::date
    into v_limit,v_day
    from public.schools where id=a.school_id;
  if not found then
    raise exception 'Établissement introuvable' using errcode='22023';
  end if;

  -- Même clé établissement/jour que les détections et les exceptions.
  -- Ne pas appeler verrouiller_jour_eleve ici : cette fonction prend d'abord
  -- le verrou de planning, ce qui inverserait l'ordre du chemin jour férié.
  perform pg_advisory_xact_lock_shared(
    hashtextextended('school:'||a.school_id::text||':'||v_day::text,0)
  );
  perform pg_advisory_xact_lock(
    hashtextextended('student:'||a.school_id::text||':'||a.student_id::text||':'||v_day::text,0)
  );

  -- Relire l'anomalie après les verrous : une exception concurrente peut
  -- l'avoir résolue pendant que cette préparation attendait.
  select * into a from public.anomalies where id=p_anomaly for update;
  if not found then
    return 0;
  end if;
  if p_kind='ANOMALY' and a.status='RESOLVED' then
    return 0;
  end if;
  if p_kind='RECTIFICATION'
    and (a.type not in ('MISSING','OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT')
      or a.status<>'RESOLVED') then
    return 0;
  end if;

  for v_parent in
    select ps.parent_id
    from public.parent_students ps
    join public.profiles p on p.id=ps.parent_id
    where ps.school_id=a.school_id and ps.student_id=a.student_id
      and p.role='PARENT' and p.active
      and (p_kind='ANOMALY' or exists(
        select 1 from public.outgoing_messages m
        where m.anomaly_id=a.id and m.parent_id=ps.parent_id
          and m.kind='ANOMALY' and m.status='SIMULATED'
      ))
    order by
      (select count(*) from public.outgoing_messages m
        where m.school_id=a.school_id and m.student_id=a.student_id
          and m.parent_id=ps.parent_id and m.day=v_day
          and m.status in ('PENDING','SIMULATED','FAILED')),
      (select max(m.created_at) from public.outgoing_messages m
        where m.school_id=a.school_id and m.student_id=a.student_id
          and m.parent_id=ps.parent_id
          and m.status in ('PENDING','SIMULATED','FAILED')) asc nulls first,
      ps.parent_id
  loop
    if exists(
      select 1 from public.outgoing_messages
      where anomaly_id=a.id and parent_id=v_parent.parent_id and kind=p_kind
    ) then
      continue;
    end if;

    select count(*) into v_total
      from public.outgoing_messages
      where school_id=a.school_id and student_id=a.student_id
        and day=v_day and status in ('PENDING','SIMULATED','FAILED');

    insert into public.outgoing_messages(
      school_id,student_id,parent_id,anomaly_id,day,kind,text,status,suppression_reason
    )
    values(
      a.school_id,a.student_id,v_parent.parent_id,a.id,v_day,p_kind,
      case when p_kind='RECTIFICATION' then
        'Une situation précédemment signalée a été rectifiée. Consultez votre espace ou contactez l’établissement.'
      else case a.type::text
        when 'MISSING' then 'Un passage attendu de votre enfant n’a pas été enregistré. Contactez l’établissement si nécessaire.'
        when 'OUTSIDE_WINDOW' then 'Un passage de votre enfant a été enregistré en dehors du créneau prévu.'
        when 'UNEXPECTED_CHECKPOINT' then 'Un passage de votre enfant a été enregistré à un point de contrôle non prévu.'
        when 'DUPLICATE_SCAN' then 'Le badge de votre enfant a été présenté plusieurs fois à bref intervalle.'
        when 'UNRELIABLE_CLOCK' then 'L’heure d’un passage de votre enfant doit être vérifiée par l’établissement.'
        when 'QR_DUPLICATION' then 'Le badge de votre enfant a fait l’objet d’une nouvelle présentation après utilisation.'
        else 'Un passage de votre enfant nécessite une vérification par l’établissement.'
      end end,
      case when v_total<v_limit then 'PENDING'::public.outgoing_message_status
        else 'SUPPRESSED'::public.outgoing_message_status end,
      case when v_total<v_limit then null else 'Plafond quotidien atteint' end
    )
    on conflict(anomaly_id,parent_id,kind) do nothing;

    get diagnostics v_inserted=row_count;
    v_count:=v_count+v_inserted;
  end loop;
  return v_count;
end;
$fn$;
