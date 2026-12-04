begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(2);

insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select set_config('test.student',public.creer_eleve(
  'DOUBLE-BADGE-TEST','Élève test double badge',
  '00000000-0000-4000-8000-000000000101'
)::text,true);
select set_config('test.day',(
  (clock_timestamp() at time zone (
    select timezone from public.schools
    where id='00000000-0000-4000-8000-000000000001'
  ))::date-1
)::text,true);
reset role;

-- Ancien badge révoqué et nouveau badge actif du même élève.
insert into public.badges(
  id,school_id,student_id,public_key,key_fingerprint,status,issued_at,revoked_at
) values(
  '60000000-0000-4000-8000-000000000a01',
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  '{}'::jsonb,repeat('a',64),'REVOKED',now()-interval '2 days',now()-interval '1 day'
);
insert into public.badges(
  id,school_id,student_id,public_key,key_fingerprint,status,issued_at,replaces_badge_id
) values(
  '60000000-0000-4000-8000-000000000a02',
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  '{}'::jsonb,repeat('b',64),'ACTIVE',now(),
  '60000000-0000-4000-8000-000000000a01'
);

-- Les trois QR ont été consommés par le même terminal, avec des fenêtres valides.
insert into public.qr_codes(
  id,school_id,badge_id,sequence_number,signed_payload,signature_base64,
  valid_from,valid_until,status,consumed_at,consumer_device_id,consumer_checkpoint_id
)
select
  '60000000-0000-4000-8000-000000000a21',
  s.id,'60000000-0000-4000-8000-000000000a01',1,'{}'::jsonb,repeat('A',32),
  ((current_setting('test.day')::date+time '07:30:00') at time zone s.timezone),
  ((current_setting('test.day')::date+time '07:30:10') at time zone s.timezone),
  'CONSUMED',now(),'00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000201'
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

insert into public.qr_codes(
  id,school_id,badge_id,sequence_number,signed_payload,signature_base64,
  valid_from,valid_until,status,consumed_at,consumer_device_id,consumer_checkpoint_id
)
select
  '60000000-0000-4000-8000-000000000a22',
  s.id,'60000000-0000-4000-8000-000000000a02',1,'{}'::jsonb,repeat('B',32),
  ((current_setting('test.day')::date+time '07:30:30') at time zone s.timezone),
  ((current_setting('test.day')::date+time '07:30:40') at time zone s.timezone),
  'CONSUMED',now(),'00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000201'
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

insert into public.qr_codes(
  id,school_id,badge_id,sequence_number,signed_payload,signature_base64,
  valid_from,valid_until,status,consumed_at,consumer_device_id,consumer_checkpoint_id
)
select
  '60000000-0000-4000-8000-000000000a23',
  s.id,'60000000-0000-4000-8000-000000000a02',2,'{}'::jsonb,repeat('C',32),
  ((current_setting('test.day')::date+time '07:31:00') at time zone s.timezone),
  ((current_setting('test.day')::date+time '07:31:10') at time zone s.timezone),
  'CONSUMED',now(),'00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000201'
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

-- L'exception neutralise le planning, mais pas les contrôles de sécurité.
insert into public.schedule_exceptions(school_id,student_id,day,type,reason)
values(
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  current_setting('test.day')::date,
  'EXCUSED_ABSENCE','Fixture de test'
);

-- Ancien badge à 07:30, nouveau badge à 07:30:30 : pas de doublon.
insert into public.passages(
  school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
  local_event_id,challenge_id,local_time,server_received_at,effective_time,
  clock_status,validation_status,sync_status,payload_hash,sync_result_code,
  control_mode,manual_reason,identity_confirmed
)
select
  s.id,current_setting('test.student')::uuid,
  '60000000-0000-4000-8000-000000000a01',
  '60000000-0000-4000-8000-000000000a21',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000012',
  '60000000-0000-4000-8000-000000000a11',
  '60000000-0000-4000-8000-000000000a21',
  ((current_setting('test.day')::date+time '07:30:00') at time zone s.timezone),
  now(),
  ((current_setting('test.day')::date+time '07:30:00') at time zone s.timezone),
  'TRUSTED','ACCEPTED','PROCESSED',repeat('c',64),'ACCEPTED',
  'QR',null,null
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

insert into public.passages(
  school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
  local_event_id,challenge_id,local_time,server_received_at,effective_time,
  clock_status,validation_status,sync_status,payload_hash,sync_result_code,
  control_mode,manual_reason,identity_confirmed
)
select
  s.id,current_setting('test.student')::uuid,
  '60000000-0000-4000-8000-000000000a02',
  '60000000-0000-4000-8000-000000000a22',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000012',
  '60000000-0000-4000-8000-000000000a12',
  '60000000-0000-4000-8000-000000000a22',
  ((current_setting('test.day')::date+time '07:30:30') at time zone s.timezone),
  now(),
  ((current_setting('test.day')::date+time '07:30:30') at time zone s.timezone),
  'TRUSTED','ACCEPTED','PROCESSED',repeat('d',64),'ACCEPTED',
  'QR',null,null
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date and type='DUPLICATE_SCAN'),
  0::bigint,'Deux badges successifs du même élève ne créent pas de faux doublon');

-- Le même nouveau badge présenté 30 secondes plus tard reste un vrai doublon.
insert into public.passages(
  school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,
  local_event_id,challenge_id,local_time,server_received_at,effective_time,
  clock_status,validation_status,sync_status,payload_hash,sync_result_code,
  control_mode,manual_reason,identity_confirmed
)
select
  s.id,current_setting('test.student')::uuid,
  '60000000-0000-4000-8000-000000000a02',
  '60000000-0000-4000-8000-000000000a23',
  '00000000-0000-4000-8000-000000000201',
  '00000000-0000-4000-8000-000000000501',
  '00000000-0000-4000-8000-000000000012',
  '60000000-0000-4000-8000-000000000a13',
  '60000000-0000-4000-8000-000000000a23',
  ((current_setting('test.day')::date+time '07:31:00') at time zone s.timezone),
  now(),
  ((current_setting('test.day')::date+time '07:31:00') at time zone s.timezone),
  'TRUSTED','ACCEPTED','PROCESSED',repeat('e',64),'ACCEPTED',
  'QR',null,null
from public.schools s where s.id='00000000-0000-4000-8000-000000000001';

select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date and type='DUPLICATE_SCAN'),
  1::bigint,'Le même badge présenté à nouveau en moins de 60 secondes est signalé');

select * from finish();
rollback;
