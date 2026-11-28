begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(15);
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('00000000-0000-0000-0000-000000000000','40000000-0000-4000-8000-000000000021','authenticated','authenticated','parent.invite@example.test',now(),'{}','{}',now(),now()),
('00000000-0000-0000-0000-000000000000','40000000-0000-4000-8000-000000000022','authenticated','authenticated','agent.invite@example.test',now(),'{}','{}',now(),now());
select ok(not has_table_privilege('authenticated','public.user_invitations','SELECT'),'Aucune lecture brute des invitations');
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select set_config('test.inv_parent',public.inviter_utilisateur('parent.invite@example.test','PARENT','00000000-0000-4000-8000-000000000111'),true);
select set_config('test.inv_parent2',public.inviter_utilisateur('parent.invite@example.test','PARENT','00000000-0000-4000-8000-000000000112'),true);
select set_config('test.inv_agent',public.inviter_utilisateur('agent.invite@example.test','AGENT'),true);
select set_config('test.inv_exp',public.inviter_utilisateur('parent.invite@example.test','PARENT','00000000-0000-4000-8000-000000000113'),true);
select throws_ok($q$select public.inviter_utilisateur('x@example.test','MANAGER')$q$,'22023','Invitation invalide','Impossible d inviter un responsable');
select throws_ok($q$select public.inviter_utilisateur('x@example.test','PARENT','40000000-0000-4000-8000-000000000099')$q$,'42501','Élève non autorisé ou inexistant','Élève inconnu refusé');
reset role;
update public.user_invitations set expires_at=now()-interval '1 second' where token_hash=encode(extensions.digest(current_setting('test.inv_exp'),'sha256'),'hex');
select ok(not exists(select 1 from public.user_invitations where token_hash=current_setting('test.inv_parent')),'Jeton brut non stocké');
set local role authenticated;
select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000022',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','40000000-0000-4000-8000-000000000022','role','authenticated','session_id','40000000-0000-4000-8000-000000000022')::text,true);
select throws_ok($q$select public.accepter_invitation(current_setting('test.inv_parent'),'Agent test')$q$,'42501','Invitation non disponible','Destinataire incorrect refusé');
select lives_ok($q$select public.accepter_invitation(current_setting('test.inv_agent'),'Agent test')$q$,'Agent invité accepté');
select is((select role from public.profiles where id=auth.uid()),'AGENT'::public.user_role,'Rôle agent attribué');
select throws_ok($q$select public.inviter_utilisateur('x@example.test','AGENT')$q$,'42501','Action réservée au responsable','Agent ne peut inviter');
select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','40000000-0000-4000-8000-000000000021','role','authenticated','session_id','40000000-0000-4000-8000-000000000021')::text,true);
select lives_ok($q$select public.accepter_invitation(current_setting('test.inv_parent'),'Parent test')$q$,'Parent invité accepté');
select throws_ok($q$select public.accepter_invitation(current_setting('test.inv_parent'),'Parent test')$q$,'42501','Invitation non disponible','Rejeu refusé');
select throws_ok($q$select public.accepter_invitation(current_setting('test.inv_exp'),'Parent test')$q$,'42501','Invitation non disponible','Expiration refusée');
select lives_ok($q$select public.accepter_invitation(current_setting('test.inv_parent2'),'Parent test')$q$,'Second enfant associé');
select is((select count(*) from public.students),2::bigint,'Seulement deux enfants autorisés');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select is(public.retirer_lien_parent('40000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000111'),true,'Responsable retire le lien');
select set_config('request.jwt.claim.sub','40000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','40000000-0000-4000-8000-000000000021','role','authenticated','session_id','40000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.students),1::bigint,'Accès révoqué immédiatement');
reset role;
select * from finish();
rollback;
