begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(1);

insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select is(public.desactiver_itineraire(
  '00000000-0000-4000-8000-000000000302'::uuid
),true,'L itinéraire de test est désactivé');
reset role;

select ok(exists(
  select 1
  from pg_locks l
  cross join lateral (
    select hashtextextended(
      'itinerary:00000000-0000-4000-8000-000000000001:00000000-0000-4000-8000-000000000112',0
    ) as lock_key
  ) k
  where l.locktype='advisory' and l.pid=pg_backend_pid()
    and l.granted and l.mode='ExclusiveLock' and l.objsubid=1
    and l.classid::bigint=((k.lock_key >> 32) & 4294967295)
    and l.objid::bigint=(k.lock_key & 4294967295)
),'La désactivation détient le verrou exclusif du planning');

select * from finish();
rollback;
