begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(12);
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users where id='00000000-0000-4000-8000-000000000011'
  on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $q$ declare r record; begin
  select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false);
  perform set_config('test.pin',r.activation_pin,true);
end $q$;
reset role;
select ok(current_setting('test.pin') ~ '^[0-9]{12}$','PIN de douze chiffres');
select ok(to_regprocedure('public.activer_acces_eleve(text,text)') is null,'Ancien accès à deux secrets supprimé');
select ok(not has_function_privilege('anon','public.activer_acces_eleve(text)','EXECUTE'),'RPC réservée au service');
select ok(not has_table_privilege('authenticated','public.student_pin_rate_limit','UPDATE'),'Limitation inaccessible aux clients');
select ok(not exists(select 1 from public.student_badge_activations where token_hash=current_setting('test.pin')),'PIN brut non stocké');
set local role service_role;
select is(public.activer_acces_eleve('1234'),null::jsonb,'PIN court refusé');
select is(public.activer_acces_eleve(case when current_setting('test.pin')=repeat('0',16) then repeat('1',16) else repeat('0',16) end),null::jsonb,'PIN inconnu refusé');
select ok(public.activer_acces_eleve(current_setting('test.pin'))->>'sessionToken' is not null,'PIN seul accepté');
select is(public.activer_acces_eleve(current_setting('test.pin')),null::jsonb,'PIN à usage unique');
reset role;
set local role authenticated;
do $q$ declare r record; begin
  select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false);
  perform set_config('test.pin2',r.activation_pin,true);
end $q$;
reset role;
select isnt(current_setting('test.pin2'),current_setting('test.pin'),'Réémission avec un PIN différent');
update public.student_pin_rate_limit set attempts=300,window_start=date_trunc('minute',clock_timestamp()) where id;
select is(public.activer_acces_eleve(current_setting('test.pin2'))->>'rateLimited','true','Plafond global appliqué');
update public.student_pin_rate_limit set window_start=date_trunc('minute',clock_timestamp())-interval '1 minute' where id;
update public.student_badge_activations set expires_at=now()-interval '1 second' where token_hash=encode(extensions.digest('passage-pin-v2:'||current_setting('test.pin2'),'sha256'),'hex');
select is(public.activer_acces_eleve(current_setting('test.pin2')),null::jsonb,'PIN expiré refusé');
select * from finish();
rollback;
