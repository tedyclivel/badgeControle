begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(31);
create temp table facts_test as select public.calculer_faits_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27') as facts;
select is((select (facts->>'enrolledStudents')::integer from facts_test),15,'Effectif réel de 6e A');
select is((select (facts->>'presentStudents')::integer from facts_test),14,'Présences distinctes de la classe');
select is((select (facts->>'acceptedPassages')::integer from facts_test),15,'Passages acceptés fiables de la classe');
select is((select (facts->>'lateEntries')::integer from facts_test),1,'Une entrée tardive distincte');
select is((select (facts->>'outsideExits')::integer from facts_test),1,'Une sortie hors fenêtre distincte');
select is((select array(select (m)[1]::integer from regexp_matches(public.rendre_synthese(facts,null),'([0-9]+)','g') m) from facts_test),
  array[15,14,15,1,1,(select (facts->>'openAnomalies')::integer from facts_test)],'Chiffres du texte identiques à la base de démonstration');
select throws_ok($q$select public.calculer_faits_synthese('00000000-0000-4000-8000-000000000001','90000000-0000-4000-8000-000000000101','2026-11-27')$q$,'42501','Classe non autorisée ou inexistante','Classe inconnue refusée');
create temp table reservation_test as select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('a',64),facts,'template',0,'NO_API_KEY','00000000-0000-4000-8000-000000000011') as r from facts_test;
select is((select r->>'status' from reservation_test),'OWNER_TEMPLATE','Sans clé : propriétaire du repli');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('a',64),facts,'template',0,'NO_API_KEY','00000000-0000-4000-8000-000000000011')->>'status' from facts_test),'BUSY','Demande identique concurrente non lancée');
select is((select public.finaliser_synthese((r->>'requestId')::uuid,(r->>'lease')::uuid,null,'NO_API_KEY','00000000-0000-4000-8000-000000000011')->>'source' from reservation_test),'TEMPLATE','Repli persistant sans clé');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('a',64),facts,'template',0,'NO_API_KEY','00000000-0000-4000-8000-000000000011')->>'status' from facts_test),'CACHED','Demande identique en cache');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('b',64),facts,'test-model',1,null,'00000000-0000-4000-8000-000000000011')->>'reason' from facts_test),'BUDGET_LIMIT','Sans budget configuré aucun appel payant');
-- Budget positif et réservation concurrente simulée par deux propriétaires.
insert into public.ai_budgets(school_id,period_start,limit_amount)
select id,date_trunc('month',now() at time zone timezone)::date,0.010000 from public.schools where id='00000000-0000-4000-8000-000000000001';
create temp table paid_test as select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('c',64),facts,'test-model',0.006,null,'00000000-0000-4000-8000-000000000011') as r from facts_test;
select is((select r->>'status' from paid_test),'OWNER_MODEL','Budget positif réservé');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('d',64),facts,'test-model',0.006,null,'00000000-0000-4000-8000-000000000011')->>'reason' from facts_test),'BUDGET_LIMIT','Réservation existante bloque dépassement');
insert into public.ai_call_logs(school_id,request_id,request_hash,attempt,model,input_tokens,output_tokens,estimated_cost,status)
select '00000000-0000-4000-8000-000000000001',(r->>'requestId')::uuid,repeat('c',64),1,'test-model',100,30,0.002,'VALID' from paid_test;
select is((select public.finaliser_synthese((r->>'requestId')::uuid,(r->>'lease')::uuid,
  (select jsonb_agg(jsonb_build_object('fact',k,'formulation','FORMAL')) from jsonb_object_keys(facts) k),null,'00000000-0000-4000-8000-000000000011')->>'source' from paid_test cross join facts_test),'MODEL','Formulations synthétiques valides sans appel réel');
select is((select reserved_amount from public.ai_budgets where school_id='00000000-0000-4000-8000-000000000001'),0.000000::numeric,'Réservation libérée');
select is((select spent_amount from public.ai_budgets where school_id='00000000-0000-4000-8000-000000000001'),0.002000::numeric,'Coût journalisé imputé');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('c',64),facts,'test-model',0.006,null,'00000000-0000-4000-8000-000000000011')->>'status' from facts_test),'CACHED','Pas de deuxième réservation pour le même fait');

create temp table abandoned_test as select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('e',64),facts,'test-model',0.006,null,'00000000-0000-4000-8000-000000000011') as r from facts_test;
update public.ai_summary_requests set lease_until=now()-interval '1 second' where id=(select (r->>'requestId')::uuid from abandoned_test);
select ok(public.cloturer_syntheses_expirees()>=1,'Clôture automatique du bail expiré');
select is((select reserved_amount from public.ai_budgets where school_id='00000000-0000-4000-8000-000000000001'),0::numeric,'Budget abandonné libéré');
select is((select spent_amount from public.ai_budgets where school_id='00000000-0000-4000-8000-000000000001'),0.008::numeric,'Coût potentiel imputé prudemment');
select is((select source::text from public.daily_summaries where school_id='00000000-0000-4000-8000-000000000001' and request_hash=repeat('e',64)),'TEMPLATE','Repli automatique enregistré');
select is(public.cloturer_syntheses_expirees(),0,'Clôture idempotente');
-- Reprise d'un repli budgétaire jamais facturé.
create temp table retry_test as select id,lease_token from public.ai_summary_requests where school_id='00000000-0000-4000-8000-000000000001' and request_hash=repeat('b',64);
select is((select public.finaliser_synthese(id,lease_token,null,'BUDGET_LIMIT','00000000-0000-4000-8000-000000000011')->>'source' from retry_test),'TEMPLATE','Repli budgétaire initial');
update public.ai_budgets set limit_amount=2 where school_id='00000000-0000-4000-8000-000000000001';
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('b',64),facts,'test-model',1,null,'00000000-0000-4000-8000-000000000011')->>'status' from facts_test),'OWNER_MODEL','Reprise après restauration du budget');
select is((select public.reserver_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27',repeat('b',64),facts,'test-model',1,null,'00000000-0000-4000-8000-000000000011')->>'status' from facts_test),'CACHED','Repli disponible pendant la reprise');
select is((select reserved_amount from public.ai_budgets where school_id='00000000-0000-4000-8000-000000000001'),1::numeric,'Une seule réservation');
select is((select count(*) from public.daily_summaries where school_id='00000000-0000-4000-8000-000000000001' and request_hash=repeat('b',64)),1::bigint,'Une seule synthèse persistante');
-- Jour scolaire Africa/Douala : 28/11 à 00:00 = 27/11 à 23:00 UTC.
insert into public.students(id,school_id,class_id,full_name,created_at) values
('70000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','Inscription future','2026-11-27 23:00+00'),
('70000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','Inscription du jour','2026-11-27 22:59:59+00');
select is((public.calculer_faits_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-27')->>'enrolledStudents')::int,16,'Exclut inscription à minuit local, inclut celle de la veille');
select is((public.calculer_faits_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-11-28')->>'enrolledStudents')::int,17,'Les deux inscriptions sont incluses le lendemain');
select is((public.calculer_faits_synthese('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000101','2026-10-31')->>'enrolledStudents')::int,0,'Effectif nul avant les inscriptions');
select * from finish(); rollback;
