begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(11);
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select is((select count(*) from public.rechercher_eleve_controle('00000000-0000-4000-8000-000000000501','Alpha')),1::bigint,'Recherche minimale dans école');
select throws_ok($q$select * from public.rechercher_eleve_controle('00000000-0000-4000-8000-000000000501','A')$q$,'22023','Recherche invalide','Pas de recherche globale');
select throws_ok($q$select public.enregistrer_passage_manuel('80000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000111',false,'NO_PHONE')$q$,'22023','Contrôle manuel non confirmé','Confirmation obligatoire');
select is(public.enregistrer_passage_manuel('80000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000111',true,'NO_PHONE'),'ACCEPTED'::public.sync_result,'Passage sans téléphone accepté');
select is(public.enregistrer_passage_manuel('80000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000111',true,'NO_PHONE'),'ALREADY_SYNCED'::public.sync_result,'Reprise identique');
select is(public.enregistrer_passage_manuel('80000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000111',true,'NO_PHONE'),'EVENT_CONFLICT'::public.sync_result,'Identifiant modifié refusé');
select is(public.enregistrer_passage_manuel('80000000-0000-4000-8000-000000000902','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000111',true,'NO_PHONE'),'ACCEPTED'::public.sync_result,'Deuxième contrôle distinct tracé');
select ok((public.preparer_terminal_agent('00000000-0000-4000-8000-000000000501',clock_timestamp())->>'revocationsComplete')::boolean,'Préparation autorisée, révocations complètes');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select throws_ok($q$select * from public.rechercher_eleve_controle('00000000-0000-4000-8000-000000000501','Alpha')$q$,'42501','Agent non autorisé','Responsable ne se substitue pas à un agent');
reset role;
select is((select count(*) from public.passages where local_event_id in ('80000000-0000-4000-8000-000000000901','80000000-0000-4000-8000-000000000902') and control_mode='MANUAL' and qr_code_id is null and badge_id is null),2::bigint,'Aucun QR fictif');
select is((select count(*) from public.anomalies a join public.passages p on p.id=a.passage_id where p.local_event_id='80000000-0000-4000-8000-000000000902' and a.type='DUPLICATE_SCAN'),1::bigint,'Double contrôle détecté');
select * from finish();rollback;
