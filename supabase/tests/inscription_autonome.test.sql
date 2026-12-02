begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(14);

insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
('00000000-0000-0000-0000-000000000000','20000000-0000-4000-8000-000000000011','authenticated','authenticated','new.school.a@example.test',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','20000000-0000-4000-8000-000000000012','authenticated','authenticated','new.school.b@example.test',null,'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','20000000-0000-4000-8000-000000000013','authenticated','authenticated','new.school.c@example.test',now(),'{}','{}',now(),now());

select ok(not has_function_privilege('anon','public.creer_etablissement(text,text,text)','EXECUTE'),'Anonyme : inscription interdite');
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','20000000-0000-4000-8000-000000000012','role','authenticated','session_id','20000000-0000-4000-8000-000000000012')::text,true);
select throws_ok($q$select public.creer_etablissement('École autonome','Directeur B')$q$,'42501','Adresse électronique non vérifiée','Compte non confirmé refusé');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','20000000-0000-4000-8000-000000000011','role','authenticated','session_id','20000000-0000-4000-8000-000000000011')::text,true);
select throws_ok($q$select public.creer_etablissement('École autonome','Directeur A','Invalide/Fuseau')$q$,'22023','Informations invalides','Fuseau invalide refusé');
select lives_ok($q$select public.creer_etablissement('École autonome','Directeur A')$q$,'Inscription confirmée');
select is((select role from public.profiles where id=auth.uid()),'MANAGER'::public.user_role,'Rôle attribué par serveur');
select is(public.creer_etablissement('École autonome','Directeur A'),public.current_user_school_id(),'Retry : même établissement');
select is((select count(*) from public.checkpoints where school_id=public.current_user_school_id() and type in ('ENTRY','EXIT')),2::bigint,'Entrée et sortie proposées sans doublon');
select is((select count(*) from public.schools),1::bigint,'Seulement son école visible');
select throws_ok($q$select public.creer_etablissement('Autre école','Directeur A')$q$,'22023','Inscription déjà réalisée avec des informations différentes','Retry modifié refusé');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select throws_ok($q$select public.creer_etablissement('École agent','Agent')$q$,'42501','Ce compte est déjà rattaché','Agent ne peut pas devenir responsable');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000013',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','20000000-0000-4000-8000-000000000013','role','authenticated','session_id','20000000-0000-4000-8000-000000000013')::text,true);
select lives_ok($q$select public.creer_etablissement('École autonome','Directeur C')$q$,'Nom identique : nouvel espace indépendant');
select is((select count(*) from public.schools),1::bigint,'Autre école invisible malgré même nom');
reset role;
select is((select count(*) from public.schools where name='École autonome'),2::bigint,'Deux écoles distinctes seulement');
select is((select count(*) from public.audit_logs where action='SCHOOL_CREATED' and actor_id in ('20000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000013')),2::bigint,'Créations auditées une fois');
select * from finish();
rollback;
