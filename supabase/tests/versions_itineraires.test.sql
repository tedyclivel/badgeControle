begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(5);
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
reset role;
select throws_ok($q$update public.itineraries set valid_from='2026-10-01' where id=current_setting('test.route')::uuid$q$,'22023','Version itinéraire immuable','Historique non réécrivable');
select * from finish();rollback;
