begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(2);

insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

select set_config('test.day',(
  select ((clock_timestamp() at time zone timezone)::date)::text
  from public.schools
  where id='00000000-0000-4000-8000-000000000001'
),true);

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select set_config('test.replaced',(
  public.remplacer_itineraires_lot(
    array['00000000-0000-4000-8000-000000000111'::uuid],
    current_setting('test.day')::date,
    current_setting('test.day')::date,
    '[{"pointId":"00000000-0000-4000-8000-000000000202","start":"15:00","end":"16:00","weekdays":[1,2,3,4,5]}]'::jsonb
  )
)[1]::text,true);
reset role;

select ok(exists(
  select 1
  from pg_locks l
  cross join lateral (
    select hashtextextended(
      'itinerary:00000000-0000-4000-8000-000000000001:00000000-0000-4000-8000-000000000111',0
    ) as lock_key
  ) k
  where l.locktype='advisory' and l.pid=pg_backend_pid()
    and l.granted and l.mode='ExclusiveLock' and l.objsubid=1
    and l.classid::bigint=((k.lock_key >> 32) & 4294967295)
    and l.objid::bigint=(k.lock_key & 4294967295)
),'Le remplacement prend le verrou exclusif avant les verrous journaliers et les découpes');

select is((select count(*) from public.itineraries
  where school_id='00000000-0000-4000-8000-000000000001'
    and student_id='00000000-0000-4000-8000-000000000111' and active),
  3::bigint,'Le remplacement conserve les segments avant et après la période');

select * from finish();
rollback;
