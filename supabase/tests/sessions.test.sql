begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(8);
insert into auth.sessions(id,user_id,created_at,updated_at) values
('92000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"92000000-0000-4000-8000-000000000011"}',true);
select is(public.session_est_active(),true,'Session réelle associée au compte');
select is((select count(*) from public.students),75::bigint,'Accès autorisé avec session');
reset role;
delete from auth.sessions where id='92000000-0000-4000-8000-000000000011';
set local role authenticated;
select is(public.session_est_active(),false,'Session supprimée : JWT résiduel refusé');
select is((select count(*) from public.students),0::bigint,'Aucune donnée élève après déconnexion');
select is((select count(*) from public.profiles),0::bigint,'Profil également inaccessible');
select throws_ok($q$select public.creer_classe('Classe interdite')$q$,'42501','Action réservée au responsable','Écriture également refusée');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated"}',true);
select is(public.session_est_active(),false,'JWT sans session refusé');
reset role;
insert into auth.sessions(id,user_id,created_at,updated_at) values
('92000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000011',now()-interval '25 hours',now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"92000000-0000-4000-8000-000000000011"}',true);
select is(public.session_est_active(),false,'Durée maximale de 24 h');
reset role;
select * from finish();rollback;
