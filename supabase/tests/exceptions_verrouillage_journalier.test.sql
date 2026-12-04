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
select set_config('test.student',public.creer_eleve(
  'HOLIDAY-LOCK-TEST','Élève test verrou jour férié',
  '00000000-0000-4000-8000-000000000101'
)::text,true);
select set_config('test.day',(
  (clock_timestamp() at time zone (
    select timezone from public.schools
    where id='00000000-0000-4000-8000-000000000001'
  ))::date+1
)::text,true);
reset role;

insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values
(
  '70000000-0000-4000-8000-000000000d01',
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  current_setting('test.day')::date,
  'MISSING','holiday-lock-missing'
),
(
  '70000000-0000-4000-8000-000000000d02',
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  current_setting('test.day')::date,
  'DUPLICATE_SCAN','holiday-lock-security'
);

-- Le verrou exclusif établissement/jour réconcilie les anomalies de planning,
-- mais laisse les incidents de sécurité ouverts.
set local role authenticated;
select public.creer_exception(
  null,current_setting('test.day')::date,'HOLIDAY','Jour férié de test'
);
reset role;

select ok(not exists(
  select 1
  from pg_locks l
  cross join lateral (
    select hashtextextended(
      'itinerary:00000000-0000-4000-8000-000000000001:'||current_setting('test.student'),0
    ) as lock_key
  ) k
  where l.locktype='advisory' and l.pid=pg_backend_pid()
    and l.granted and l.objsubid=1
    and l.classid::bigint=((k.lock_key >> 32) & 4294967295)
    and l.objid::bigint=(k.lock_key & 4294967295)
),'La rectification du jour férié ne reprend pas le verrou de planning après le verrou journalier');

select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date
    and type='MISSING' and status='RESOLVED'),
  1::bigint,'Le jour férié clôt les anomalies de planning existantes');
select is((select count(*) from public.anomalies
  where student_id=current_setting('test.student')::uuid
    and day=current_setting('test.day')::date
    and type='DUPLICATE_SCAN' and status='OPEN'),
  1::bigint,'Le jour férié ne clôt pas les incidents de sécurité');

-- Une déclaration répétée doit aussi réconcilier une anomalie tardive.
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values(
  '70000000-0000-4000-8000-000000000d03',
  '00000000-0000-4000-8000-000000000001',
  current_setting('test.student')::uuid,
  current_setting('test.day')::date,
  'MISSING','holiday-lock-late-missing'
);
set local role authenticated;
select public.creer_exception(
  null,current_setting('test.day')::date,'HOLIDAY','Réconciliation du jour férié'
);
reset role;

select is((select status from public.anomalies
  where id='70000000-0000-4000-8000-000000000d03'),
  'RESOLVED'::public.anomaly_status,
  'Une déclaration idempotente réconcilie aussi les anomalies tardives');

select * from finish();
rollback;
