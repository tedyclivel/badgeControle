create or replace function public.reserver_synthese(p_school uuid,p_class uuid,p_day date,p_hash text,p_facts jsonb,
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
    -- Un repli sans aucun appel payant peut être repris lorsque le budget revient.
    if v_summary.fallback_reason='BUDGET_LIMIT' and p_reserve>0 and p_fallback is null then
      select * into r from public.ai_summary_requests where school_id=p_school and request_hash=p_hash for update;
      if found and r.state='FINISHED' and r.reserved_cost=0
        and not exists(select 1 from public.ai_call_logs where request_id=r.id) then
        perform pg_advisory_xact_lock(hashtextextended(p_school::text,82));
        select date_trunc('month',now() at time zone timezone)::date into v_period from public.schools where id=p_school;
        select * into v_budget from public.ai_budgets where school_id=p_school and period_start=v_period for update;
        if found and v_budget.spent_amount+v_budget.reserved_amount+p_reserve<=v_budget.limit_amount
          and (select count(*) from public.ai_summary_requests where school_id=p_school and created_at>now()-interval '1 minute')<20 then
          update public.ai_budgets set reserved_amount=reserved_amount+p_reserve where id=v_budget.id;
          update public.ai_summary_requests set state='RUNNING',lease_token=gen_random_uuid(),lease_until=now()+interval '90 seconds',
            budget_period=v_period,reserved_cost=p_reserve,forced_fallback=false,fallback_reason=null,created_at=now()
            where id=r.id returning * into r;
          return jsonb_build_object('status','OWNER_MODEL','requestId',r.id,'lease',r.lease_token,'reason',null);
        end if;
      end if;
    end if;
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
  -- Sérialiser les nouvelles réservations par établissement, même avec des empreintes différentes.
  perform pg_advisory_xact_lock(hashtextextended(p_school::text,82));
  if (select count(*) from public.ai_summary_requests where school_id=p_school and created_at>now()-interval '1 minute')>=20 then
    raise exception 'Trop de demandes de synthèse' using errcode='PT429';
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


create or replace function public.finaliser_synthese(p_request uuid,p_lease uuid,p_choices jsonb,p_reason text,p_actor uuid)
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
    values(r.school_id,r.class_id,r.day,r.facts,v_text,v_source,p_reason,r.request_hash) on conflict(school_id,request_hash) do update set facts=excluded.facts,text=excluded.text,source=excluded.source,fallback_reason=excluded.fallback_reason returning * into v_summary;
  update public.ai_call_logs set summary_id=v_summary.id where request_id=r.id;
  update public.ai_summary_requests set state='FINISHED',fallback_reason=p_reason where id=r.id;
  insert into public.audit_logs(school_id,actor_id,action,resource_type,resource_id) values(r.school_id,p_actor,'SUMMARY_VIEWED','summary',v_summary.id);
  return jsonb_build_object('facts',v_summary.facts,'text',v_summary.text,'source',v_summary.source,'fallback_reason',v_summary.fallback_reason);
end;
$fn$;


-- Clôture conservatrice des réservations abandonnées, sans nouvel appel IA.
create or replace function public.cloturer_syntheses_expirees()
returns integer language plpgsql security definer set search_path=pg_catalog as $fn$
declare r public.ai_summary_requests%rowtype; v_count integer:=0; v_summary uuid; v_cost numeric;
begin
  for r in select * from public.ai_summary_requests where state='RUNNING' and lease_until<now()
    order by lease_until,id limit 100 for update skip locked
  loop
    select greatest(r.reserved_cost,coalesce(sum(estimated_cost),0)) into v_cost
      from public.ai_call_logs where request_id=r.id;
    if r.reserved_cost>0 then
      update public.ai_budgets set reserved_amount=greatest(0,reserved_amount-r.reserved_cost),spent_amount=spent_amount+v_cost
        where school_id=r.school_id and period_start=r.budget_period;
      if not found then raise exception 'Budget réservé introuvable'; end if;
    end if;
    insert into public.daily_summaries(school_id,class_id,day,facts,text,source,fallback_reason,request_hash)
      values(r.school_id,r.class_id,r.day,r.facts,public.rendre_synthese(r.facts,null),'TEMPLATE','INTERRUPTED_REQUEST',r.request_hash)
      on conflict(school_id,request_hash) do update set facts=excluded.facts,text=excluded.text,source=excluded.source,fallback_reason=excluded.fallback_reason returning id into v_summary;
    update public.ai_call_logs set summary_id=v_summary where request_id=r.id;
    update public.ai_summary_requests set state='FINISHED',forced_fallback=true,fallback_reason='INTERRUPTED_REQUEST' where id=r.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$fn$;
