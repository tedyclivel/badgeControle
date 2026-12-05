begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(3);

-- La détection doit prendre le verrou partagé avant de lire les versions.
set local role service_role;
select set_config('test.detection_count',
  public.detecter_passages_manquants('2026-12-04 20:00:00+01'::timestamptz)::text,true);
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
    and l.granted and l.mode='ShareLock' and l.objsubid=1
    and l.classid::bigint=((k.lock_key >> 32) & 4294967295)
    and l.objid::bigint=(k.lock_key & 4294967295)
),'La détection détient le verrou partagé du planning avant la lecture des fenêtres');

insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select set_config('test.write_student',public.creer_eleve(
  'LOCK-WRITE-TEST','Élève test verrouillage planning',
  '00000000-0000-4000-8000-000000000101'
)::text,true);
select set_config('test.write_route',public.configurer_itineraire(
  current_setting('test.write_student')::uuid,
  '2026-12-04'::date,'2026-12-04'::date,
  '[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]'::jsonb
)::text,true);
reset role;

select ok(exists(
  select 1
  from pg_locks l
  cross join lateral (
    select hashtextextended(
      'itinerary:00000000-0000-4000-8000-000000000001:'||current_setting('test.write_student'),0
    ) as lock_key
  ) k
  where l.locktype='advisory' and l.pid=pg_backend_pid()
    and l.granted and l.mode='ExclusiveLock' and l.objsubid=1
    and l.classid::bigint=((k.lock_key >> 32) & 4294967295)
    and l.objid::bigint=(k.lock_key & 4294967295)
),'La création prend le verrou exclusif du planning avant insertion');

select ok(
  has_function_privilege('service_role','public.verrouiller_planning_eleve(uuid,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.verrouiller_planning_eleve_ecriture(uuid,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.verrouiller_planning_eleve(uuid,uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.verrouiller_planning_eleve_ecriture(uuid,uuid)','EXECUTE'),
  'Les primitives de verrouillage restent réservées au serveur');

select * from finish();
rollback;
