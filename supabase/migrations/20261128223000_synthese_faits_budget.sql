-- Les chiffres viennent exclusivement de la base, dans le fuseau de l'école.
create function public.calculer_faits_synthese(p_school uuid,p_class uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $fn$
declare v_timezone text; v_facts jsonb;
begin
  if p_day is null or not isfinite(p_day) then raise exception 'Date invalide' using errcode='22023'; end if;
  select s.timezone into v_timezone from public.schools s join public.classes c on c.school_id=s.id
    where s.id=p_school and c.id=p_class;
  if not found then raise exception 'Classe non autorisée ou inexistante' using errcode='42501'; end if;
  with eleves as (
    select id from public.students where school_id=p_school and class_id=p_class and active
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

-- Le modèle ne peut proposer que des clés de faits et deux formulations.
-- Les chiffres (et le sens des phrases) sont injectés ici, jamais par l'IA.
create function public.rendre_synthese(p_facts jsonb,p_choices jsonb default null)
returns text language plpgsql immutable set search_path=pg_catalog as $fn$
declare
  v_keys text[]:=array['enrolledStudents','presentStudents','acceptedPassages','lateEntries','outsideExits','openAnomalies'];
  v_seen text[]:=array[]::text[]; v_key text; v_choice jsonb; v_style text; v_number text; v_parts text[]:=array[]::text[];
begin
  if p_facts is null or jsonb_typeof(p_facts)<>'object' or (select count(*) from jsonb_object_keys(p_facts))<>6 then
    raise exception 'Faits invalides' using errcode='22023'; end if;
  foreach v_key in array v_keys loop
    if jsonb_typeof(p_facts->v_key) is distinct from 'number' or (p_facts->>v_key) !~ '^[0-9]+$' then
      raise exception 'Faits invalides' using errcode='22023'; end if;
  end loop;
  if p_choices is null then
    select jsonb_agg(jsonb_build_object('fact',k,'formulation','DIRECT') order by ord)
      into p_choices from unnest(v_keys) with ordinality as x(k,ord);
  end if;
  if jsonb_typeof(p_choices)<>'array' or jsonb_array_length(p_choices)<>6 then raise exception 'Formulations invalides' using errcode='22023'; end if;
  for v_choice in select value from jsonb_array_elements(p_choices) loop
    if jsonb_typeof(v_choice)<>'object' or (select count(*) from jsonb_object_keys(v_choice))<>2 then
      raise exception 'Formulations invalides' using errcode='22023'; end if;
    v_key:=v_choice->>'fact'; v_style:=v_choice->>'formulation';
    if v_key is null or not(v_key=any(v_keys)) or v_key=any(v_seen) or v_style is null or v_style not in ('DIRECT','FORMAL') then
      raise exception 'Formulations invalides' using errcode='22023'; end if;
    v_seen:=array_append(v_seen,v_key); v_number:=p_facts->>v_key;
    v_parts:=array_append(v_parts,case v_key
      when 'enrolledStudents' then case when v_style='FORMAL' then format('La classe compte %s élève(s) inscrit(s).',v_number) else format('%s élève(s) inscrit(s).',v_number) end
      when 'presentStudents' then case when v_style='FORMAL' then format('Un passage fiable a été enregistré pour %s élève(s).',v_number) else format('%s élève(s) avec au moins un passage fiable.',v_number) end
      when 'acceptedPassages' then case when v_style='FORMAL' then format('Le système a validé %s passage(s) fiable(s).',v_number) else format('%s passage(s) fiable(s) validé(s).',v_number) end
      when 'lateEntries' then case when v_style='FORMAL' then format('Les contrôles ont relevé %s entrée(s) tardive(s).',v_number) else format('%s entrée(s) tardive(s).',v_number) end
      when 'outsideExits' then case when v_style='FORMAL' then format('Le suivi fait état de %s sortie(s) hors fenêtre.',v_number) else format('%s sortie(s) hors fenêtre.',v_number) end
      when 'openAnomalies' then case when v_style='FORMAL' then format('Il reste %s anomalie(s) ouverte(s).',v_number) else format('%s anomalie(s) ouverte(s).',v_number) end
    end);
  end loop;
  return array_to_string(v_parts,' ');
end;
$fn$;

-- Un propriétaire par empreinte, une réservation maximale couvrant les
-- deux tentatives, aucune réexécution payante après une interruption.
create table public.ai_summary_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_id uuid not null,
  day date not null,
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  facts jsonb not null check(jsonb_typeof(facts)='object'),
  model text not null,
  state text not null default 'RUNNING' check(state in ('RUNNING','FINISHED')),
  lease_token uuid not null default gen_random_uuid(),
  lease_until timestamptz not null default now()+interval '90 seconds',
  budget_period date,
  reserved_cost numeric(12,6) not null default 0 check(reserved_cost>=0),
  forced_fallback boolean not null default false,
  fallback_reason text,
  created_at timestamptz not null default now(),
  unique(school_id,request_hash),
  foreign key(class_id,school_id) references public.classes(id,school_id)
);
alter table public.ai_summary_requests enable row level security;
revoke all on public.ai_summary_requests from public,anon,authenticated;
alter table public.ai_call_logs add column request_id uuid references public.ai_summary_requests(id);
create unique index ai_logs_one_attempt on public.ai_call_logs(request_id,attempt) where request_id is not null;

create function public.reserver_synthese(p_school uuid,p_class uuid,p_day date,p_hash text,p_facts jsonb,
  p_model text,p_reserve numeric,p_fallback text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare r public.ai_summary_requests%rowtype; v_summary public.daily_summaries%rowtype;
  v_period date; v_budget public.ai_budgets%rowtype; v_reserve numeric(12,6):=0; v_reason text:=p_fallback;
begin
  if not exists(select 1 from public.profiles where id=p_actor and school_id=p_school and role='MANAGER' and active)
    or not exists(select 1 from public.classes where id=p_class and school_id=p_school)
    then raise exception 'Accès refusé' using errcode='42501'; end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_reserve is null or p_reserve<0 or p_reserve>100
    or p_model is null or char_length(p_model) not between 1 and 100 then raise exception 'Requête invalide' using errcode='22023'; end if;
  perform public.rendre_synthese(p_facts,null);
  perform pg_advisory_xact_lock(hashtextextended(p_school::text||':'||p_hash,1));
  select * into v_summary from public.daily_summaries where school_id=p_school and request_hash=p_hash;
  if found then
    insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(p_school,p_actor,'SUMMARY_VIEWED','summary',v_summary.id);
    return jsonb_build_object('status','CACHED','summary',jsonb_build_object('facts',v_summary.facts,'text',v_summary.text,'source',v_summary.source,'fallback_reason',v_summary.fallback_reason));
  end if;
  select * into r from public.ai_summary_requests where school_id=p_school and request_hash=p_hash for update;
  if found then
    if r.state='FINISHED' then raise exception 'Synthèse incohérente'; end if;
    if r.lease_until>now() then return jsonb_build_object('status','BUSY'); end if;
    update public.ai_summary_requests set lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds',
      forced_fallback=true,fallback_reason='INTERRUPTED_REQUEST' where id=r.id returning * into r;
    return jsonb_build_object('status','OWNER_TEMPLATE','requestId',r.id,'lease',r.lease_token,'reason',r.fallback_reason);
  end if;
  select date_trunc('month',now() at time zone timezone)::date into v_period from public.schools where id=p_school;
  if p_reserve>0 and v_reason is null then
    select * into v_budget from public.ai_budgets where school_id=p_school and period_start=v_period for update;
    if not found or v_budget.spent_amount+v_budget.reserved_amount+p_reserve>v_budget.limit_amount then
      v_reason:='BUDGET_LIMIT';
    else
      v_reserve:=p_reserve;
      update public.ai_budgets set reserved_amount=reserved_amount+v_reserve where id=v_budget.id;
    end if;
  elsif v_reason is null then v_reason:='PROVIDER_UNCONFIGURED'; end if;
  insert into public.ai_summary_requests(school_id,class_id,day,request_hash,facts,model,budget_period,reserved_cost,fallback_reason)
    values(p_school,p_class,p_day,p_hash,p_facts,p_model,v_period,v_reserve,v_reason) returning * into r;
  return jsonb_build_object('status',case when v_reserve>0 then 'OWNER_MODEL' else 'OWNER_TEMPLATE' end,
    'requestId',r.id,'lease',r.lease_token,'reason',r.fallback_reason);
end;
$fn$;

create function public.finaliser_synthese(p_request uuid,p_lease uuid,p_choices jsonb,p_reason text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare r public.ai_summary_requests%rowtype; v_summary public.daily_summaries%rowtype;
  v_text text; v_source public.summary_source; v_cost numeric(12,6);
begin
  select * into r from public.ai_summary_requests where id=p_request for update;
  if not found or r.state<>'RUNNING' or r.lease_token<>p_lease or r.lease_until<now() then
    raise exception 'Bail de synthèse expiré' using errcode='42501'; end if;
  if not exists(select 1 from public.profiles where id=p_actor and school_id=r.school_id and role='MANAGER' and active)
    then raise exception 'Accès refusé' using errcode='42501'; end if;
  if r.forced_fallback or r.reserved_cost=0 or p_choices is null then
    v_source:='TEMPLATE'; v_text:=public.rendre_synthese(r.facts,null);
    p_reason:=coalesce(r.fallback_reason,p_reason,'MODEL_UNAVAILABLE');
  else
    v_source:='MODEL'; v_text:=public.rendre_synthese(r.facts,p_choices); p_reason:=null;
  end if;
  select coalesce(sum(estimated_cost),0) into v_cost from public.ai_call_logs where request_id=r.id;
  if r.forced_fallback then v_cost:=greatest(v_cost,r.reserved_cost); end if;
  if r.reserved_cost>0 then
    update public.ai_budgets set reserved_amount=greatest(0,reserved_amount-r.reserved_cost),spent_amount=spent_amount+v_cost
      where school_id=r.school_id and period_start=r.budget_period;
    if not found then raise exception 'Budget réservé introuvable'; end if;
  end if;
  insert into public.daily_summaries(school_id,class_id,day,facts,text,source,fallback_reason,request_hash)
    values(r.school_id,r.class_id,r.day,r.facts,v_text,v_source,p_reason,r.request_hash) returning * into v_summary;
  update public.ai_call_logs set summary_id=v_summary.id where request_id=r.id;
  update public.ai_summary_requests set state='FINISHED',fallback_reason=p_reason where id=r.id;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(r.school_id,p_actor,'SUMMARY_VIEWED','summary',v_summary.id);
  return jsonb_build_object('facts',v_summary.facts,'text',v_summary.text,'source',v_summary.source,'fallback_reason',v_summary.fallback_reason);
end;
$fn$;

revoke all on function public.calculer_faits_synthese(uuid,uuid,date),public.rendre_synthese(jsonb,jsonb),
  public.reserver_synthese(uuid,uuid,date,text,jsonb,text,numeric,text,uuid),public.finaliser_synthese(uuid,uuid,jsonb,text,uuid)
  from public,anon,authenticated;
grant execute on function public.calculer_faits_synthese(uuid,uuid,date),public.rendre_synthese(jsonb,jsonb),
  public.reserver_synthese(uuid,uuid,date,text,jsonb,text,numeric,text,uuid),public.finaliser_synthese(uuid,uuid,jsonb,text,uuid)
  to service_role;
