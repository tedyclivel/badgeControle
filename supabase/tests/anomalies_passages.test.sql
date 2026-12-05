begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(4);
insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select set_config('test.day',((clock_timestamp() at time zone (select timezone from public.schools where id='00000000-0000-4000-8000-000000000001'))::date+1)::text,true);
select set_config('test.student',public.creer_eleve('ANOMALIES-PASSAGE','Élève anomalies passage','00000000-0000-4000-8000-000000000101')::text,true);
select set_config('test.route',public.configurer_itineraire(
  current_setting('test.student')::uuid,
  current_setting('test.day')::date,
  current_setting('test.day')::date,
  '[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]'::jsonb
)::text,true);
reset role;

insert into public.checkpoints(id,school_id,label,type,active)
values('60000000-0000-4000-8000-000000000203','00000000-0000-4000-8000-000000000001','Point test inattendu','BUS',true);

-- Passage accepté au bon point, mais après la fermeture de sa fenêtre.
insert into public.passages(
 school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
 local_event_id,challenge_id,local_time,server_received_at,effective_time,
 clock_status,validation_status,sync_status,payload_hash,sync_result_code,
 control_mode,manual_reason,identity_confirmed
)
select
 '00000000-0000-4000-8000-000000000001',
 current_setting('test.student')::uuid,null,null,
 '00000000-0000-4000-8000-000000000201',
 '00000000-0000-4000-8000-000000000501',
 '00000000-0000-4000-8000-000000000012',
 '60000000-0000-4000-8000-000000000901',null,
 ((current_setting('test.day')::date+time '08:30') at time zone s.timezone),
 now(),
 ((current_setting('test.day')::date+time '08:30') at time zone s.timezone),
 'TRUSTED','ACCEPTED','PROCESSED',repeat('a',64),'ACCEPTED','MANUAL','NO_PHONE',true
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

-- Passage accepté à un point absent de l'itinéraire.
insert into public.passages(
 school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
 local_event_id,challenge_id,local_time,server_received_at,effective_time,
 clock_status,validation_status,sync_status,payload_hash,sync_result_code,
 control_mode,manual_reason,identity_confirmed
)
select
 '00000000-0000-4000-8000-000000000001',
 current_setting('test.student')::uuid,null,null,
 '60000000-0000-4000-8000-000000000203',
 '00000000-0000-4000-8000-000000000501',
 '00000000-0000-4000-8000-000000000012',
 '60000000-0000-4000-8000-000000000902',null,
 ((current_setting('test.day')::date+time '07:30') at time zone s.timezone),
 now(),
 ((current_setting('test.day')::date+time '07:30') at time zone s.timezone),
 'TRUSTED','ACCEPTED','PROCESSED',repeat('b',64),'ACCEPTED','MANUAL','NO_PHONE',true
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date and type='OUTSIDE_WINDOW'),
  1::bigint,'Passage accepté hors créneau détecté');
select is((select time_window_id from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date and type='OUTSIDE_WINDOW'),
  (select id from public.time_windows where itinerary_id=current_setting('test.route')::uuid),
  'Anomalie hors fenêtre reliée à la fenêtre attendue');
select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date and type='UNEXPECTED_CHECKPOINT'),
  1::bigint,'Point de contrôle absent de l itinéraire détecté');
select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date
    and type in ('OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT')),
  2::bigint,'Les deux anomalies de planning sont distinctes');

select * from finish();
rollback;
