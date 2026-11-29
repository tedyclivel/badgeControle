-- Clôture conservatrice des réservations abandonnées, sans nouvel appel IA.
create function public.cloturer_syntheses_expirees()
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
      returning id into v_summary;
    update public.ai_call_logs set summary_id=v_summary where request_id=r.id;
    update public.ai_summary_requests set state='FINISHED',forced_fallback=true,fallback_reason='INTERRUPTED_REQUEST' where id=r.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$fn$;
revoke all on function public.cloturer_syntheses_expirees() from public,anon,authenticated;
grant execute on function public.cloturer_syntheses_expirees() to service_role;
select cron.schedule('passage-syntheses-expirees','*/5 * * * *','select public.cloturer_syntheses_expirees()');
