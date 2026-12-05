begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(10);

insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select set_config('test.day',(
  (clock_timestamp() at time zone (
    select timezone from public.schools
    where id='00000000-0000-4000-8000-000000000001'
  ))::date
)::text,true);
select set_config('test.student',public.creer_eleve(
  'ATOMIC-REPLACE-TEST','Élève test remplacement atomique',
  '00000000-0000-4000-8000-000000000101'
)::text,true);
select set_config('test.old',public.configurer_itineraire(
  current_setting('test.student')::uuid,
  current_setting('test.day')::date-1,
  current_setting('test.day')::date+5,
  '[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]'::jsonb
)::text,true);
select set_config('test.new',(
  public.remplacer_itineraires_lot(
    array[current_setting('test.student')::uuid],
    current_setting('test.day')::date,
    current_setting('test.day')::date+2,
    '[{"pointId":"00000000-0000-4000-8000-000000000202","start":"15:00","end":"16:00","weekdays":[1,2,3,4,5,6,7]}]'::jsonb
  )
)[1]::text,true);
reset role;

select ok(not (select active from public.itineraries
  where id=current_setting('test.old')::uuid),
  'La version remplacée est clôturée');
select ok((select old.recorded_until=newer.recorded_from
  from public.itineraries old,public.itineraries newer
  where old.id=current_setting('test.old')::uuid
    and newer.id=current_setting('test.new')::uuid),
  'La fermeture et la nouvelle version partagent le même instant');
select is((select count(*) from public.itineraries
  where student_id=current_setting('test.student')::uuid and active),
  3::bigint,'Les segments avant, remplacé et après restent actifs');
select is((select count(*) from public.itineraries
  where student_id=current_setting('test.student')::uuid and active
    and valid_from=current_setting('test.day')::date-1
    and valid_until=current_setting('test.day')::date-1),
  1::bigint,'La période antérieure est conservée');
select is((select count(*) from public.itineraries
  where student_id=current_setting('test.student')::uuid and active
    and valid_from=current_setting('test.day')::date+3
    and valid_until=current_setting('test.day')::date+5),
  1::bigint,'La période postérieure est conservée');
select ok((select prefix_route.valid_until+1=current_route.valid_from
      and current_route.valid_until+1=suffix_route.valid_from
  from public.itineraries prefix_route
  join public.itineraries current_route on current_route.id=current_setting('test.new')::uuid
  join public.itineraries suffix_route
    on suffix_route.student_id=current_route.student_id and suffix_route.active
  where prefix_route.student_id=current_route.student_id and prefix_route.active
    and prefix_route.valid_from=current_setting('test.day')::date-1
    and suffix_route.valid_from=current_setting('test.day')::date+3),
  'Les trois périodes sont contiguës, sans jour sans itinéraire');
select is((select count(*) from public.time_windows w
  join public.itineraries i on i.id=w.itinerary_id
  where i.student_id=current_setting('test.student')::uuid
    and i.active and w.checkpoint_id='00000000-0000-4000-8000-000000000201'),
  2::bigint,'Les fenêtres de l ancien itinéraire sont copiées sur les deux segments conservés');

set local role authenticated;
select throws_ok($q$
  select public.remplacer_itineraires_lot(
    array[current_setting('test.student')::uuid],
    current_setting('test.day')::date,
    current_setting('test.day')::date+2,
    '[{"pointId":"90000000-0000-4000-8000-000000000001","start":"07:00","end":"08:00","weekdays":[1,2,3,4,5,6,7]}]'::jsonb
  )
$q$,'42501','Point non autorisé ou inactif',
'Une erreur de validation annule tout le remplacement');
reset role;

select is((select count(*) from public.itineraries
  where student_id=current_setting('test.student')::uuid and active),
  3::bigint,'Après échec, les trois versions précédentes restent actives');
select ok(not has_function_privilege(
  'anon','public.remplacer_itineraires_lot(uuid[],date,date,jsonb)','EXECUTE'
),'L anonyme ne peut pas remplacer des itinéraires');

select * from finish();
rollback;
