begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(11);
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users where id='00000000-0000-4000-8000-000000000011'
  on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $q$ declare r record; begin
  select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false);
  perform set_config('test.token',r.activation_token,true);
  perform set_config('test.pin',r.activation_pin,true);
end $q$;
reset role;
select ok(current_setting('test.pin') ~ '^[0-9]{4}$','Le code imprimé contient quatre chiffres');
set local role service_role;
select is(public.activer_acces_eleve(current_setting('test.token'),lpad(((current_setting('test.pin')::int+1)%10000)::text,4,'0')),null::jsonb,'Code erroné refusé');
select is((select failed_attempts from public.student_badge_activations
  where token_hash=encode(extensions.digest(current_setting('test.token'),'sha256'),'hex')),1::smallint,'Un code erroné consomme un essai de la fiche');
select is(public.activer_acces_eleve(repeat('0',64),current_setting('test.pin')),null::jsonb,'PIN seul ou capacité inconnue refusés');
select ok(to_regprocedure('public.activer_acces_eleve(text)') is null,'Aucune activation par PIN seul');
select ok(public.activer_acces_eleve(current_setting('test.token'),current_setting('test.pin'))->>'sessionToken' is not null,'Code correct accepté');
select is(public.activer_acces_eleve(current_setting('test.token'),current_setting('test.pin')),null::jsonb,'Fiche à usage unique');
reset role;
set local role authenticated;
do $q$ declare r record; begin
  select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false);
  perform set_config('test.token2',r.activation_token,true);
  perform set_config('test.pin2',r.activation_pin,true);
end $q$;
reset role;
set local role service_role;
select is((select count(*) from generate_series(1,5) n where public.activer_acces_eleve(current_setting('test.token2'),lpad(((current_setting('test.pin2')::int+1)%10000)::text,4,'0')) is null),5::bigint,'Cinq PIN erronés refusés');
select is((select failed_attempts from public.student_badge_activations where token_hash=encode(extensions.digest(current_setting('test.token2'),'sha256'),'hex')),5::smallint,'Compteur borné à cinq');
select is(public.activer_acces_eleve(current_setting('test.token2'),current_setting('test.pin2')),null::jsonb,'Fiche bloquée après cinq erreurs');
select is(public.activer_acces_eleve(current_setting('test.token2'),current_setting('test.pin2')),null::jsonb,'La fiche bloquée reste inutilisable');
reset role;
select * from finish();
rollback;
