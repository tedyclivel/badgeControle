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

