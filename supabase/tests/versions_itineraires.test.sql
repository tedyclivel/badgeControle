begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(9);
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select set_config('test.student',public.creer_eleve('VERSION-TEST','Élève version','00000000-0000-4000-8000-000000000101')::text,true);
select set_config('test.route',public.configurer_itineraire(current_setting('test.student')::uuid,'2026-11-01',null,
'[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]')::text,true);
select ok((select recorded_from>=transaction_timestamp() from public.itineraries where id=current_setting('test.route')::uuid),'Version datée à sa création');
select is(public.desactiver_itineraire(current_setting('test.route')::uuid),true,'Version fermée');
select set_config('test.next',public.configurer_itineraire(current_setting('test.student')::uuid,'2026-11-01',null,
'[{"pointId":"00000000-0000-4000-8000-000000000202","start":"15:00","end":"16:00","weekdays":[1,2,3,4,5,6,7]}]')::text,true);
select ok((select a.recorded_until<=b.recorded_from from public.itineraries a,public.itineraries b where a.id=current_setting('test.route')::uuid and b.id=current_setting('test.next')::uuid),'Versions sans chevauchement temporel');
select is((select count(*) from public.time_windows where itinerary_id=current_setting('test.route')::uuid),1::bigint,'Ancienne fenêtre conservée');
select set_config('test.day',((clock_timestamp() at time zone (select timezone from public.schools where id='00000000-0000-4000-8000-000000000001'))::date+1)::text,true);
select set_config('test.student2',public.creer_eleve('VERSION-MULTI','Élève versions multiples','00000000-0000-4000-8000-000000000101')::text,true);
select set_config('test.route_old',public.configurer_itineraire(current_setting('test.student2')::uuid,current_setting('test.day')::date,null,
'[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]')::text,true);
select set_config('test.route_new',public.configurer_itineraire(current_setting('test.student2')::uuid,current_setting('test.day')::date,null,
'[{"pointId":"00000000-0000-4000-8000-000000000202","start":"09:00","end":"10:00","weekdays":[1,2,3,4,5,6,7]}]')::text,true);
reset role;
select public.detecter_passages_manquants(((current_setting('test.day')::date+time '23:59') at time zone (select timezone from public.schools where id='00000000-0000-4000-8000-000000000001')));
-- Un passage à l'ancien point ne doit pas valider l'ancienne version après son remplacement.
insert into public.passages(
 school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
 local_event_id,challenge_id,local_time,server_received_at,effective_time,
 clock_status,validation_status,sync_status,payload_hash,sync_result_code,
 control_mode,manual_reason,identity_confirmed
)
select
 '00000000-0000-4000-8000-000000000001',
 current_setting('test.student2')::uuid,null,null,
 '00000000-0000-4000-8000-000000000201',
 '00000000-0000-4000-8000-000000000501',
 '00000000-0000-4000-8000-000000000012',
 '60000000-0000-4000-8000-000000000903',null,
 ((current_setting('test.day')::date+time '07:30') at time zone s.timezone),
 now(),
 ((current_setting('test.day')::date+time '07:30') at time zone s.timezone),
 'TRUSTED','ACCEPTED','PROCESSED',repeat('c',64),'ACCEPTED','MANUAL','NO_PHONE',true
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';
select is((select count(*) from public.anomalies where student_id=current_setting('test.student2')::uuid and day=current_setting('test.day')::date and type='MISSING'),1::bigint,'La détection ne crée pas de doublon entre versions');
select is((select time_window_id from public.anomalies where student_id=current_setting('test.student2')::uuid and day=current_setting('test.day')::date and type='MISSING'),
(select id from public.time_windows where itinerary_id=current_setting('test.route_new')::uuid),'La dernière version fournit la fenêtre attendue');
select is((select count(*) from public.anomalies where student_id=current_setting('test.student2')::uuid and day=current_setting('test.day')::date and type='UNEXPECTED_CHECKPOINT'),1::bigint,'L ancien point est inattendu après remplacement de l itinéraire');
select is((select time_window_id from public.anomalies where student_id=current_setting('test.student2')::uuid and day=current_setting('test.day')::date and type='UNEXPECTED_CHECKPOINT'),null::uuid,'Le point inattendu n est rattaché à aucune fenêtre active');
select throws_ok($q$update public.itineraries set valid_from='2026-10-01' where id=current_setting('test.route')::uuid$q$,'22023','Version itinéraire immuable','Historique non réécrivable');
select * from finish();rollback;
