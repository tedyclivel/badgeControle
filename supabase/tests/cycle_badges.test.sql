begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(10);
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('50000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',901,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '5 seconds');
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select lives_ok($q$select public.modifier_etat_badge('00000000-0000-4000-8000-000000000601','SUSPENDED')$q$,'Suspension acceptée');
select is((select status from public.qr_codes where id='50000000-0000-4000-8000-000000000701'),'CANCELLED'::public.qr_code_status,'QR préparé annulé');
select lives_ok($q$select public.modifier_etat_badge('00000000-0000-4000-8000-000000000601','ACTIVE')$q$,'Suspension réversible');
reset role;
select is(public.synchroniser_passage_serveur('50000000-0000-4000-8000-000000000901','50000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null),'BADGE_INACTIVE'::public.sync_result,'QR annulé refusé après réactivation');
set local role authenticated;
select lives_ok($q$select public.modifier_etat_badge('00000000-0000-4000-8000-000000000601','LOST')$q$,'Perte enregistrée');
select throws_ok($q$select public.modifier_etat_badge('00000000-0000-4000-8000-000000000601','ACTIVE')$q$,'22023','Transition de badge interdite','Badge perdu non réactivable');
select throws_ok($q$select public.emettre_badge('00000000-0000-4000-8000-000000000111','{"kty":"EC","d":"fictif"}',repeat('a',64))$q$,'22023','Matériel public de badge invalide','Matériel privé refusé');
select lives_ok($q$select public.emettre_badge('00000000-0000-4000-8000-000000000111','{"kty":"EC","crv":"P-256","x":"public-x","y":"public-y"}',repeat('a',64))$q$,'Réémission après perte');
select is((select status from public.badges where id='00000000-0000-4000-8000-000000000601'),'REVOKED'::public.badge_status,'Ancien badge révoqué');
select throws_ok($q$select public.modifier_etat_badge('00000000-0000-4000-8000-000000000601','ACTIVE')$q$,'22023','Transition de badge interdite','Révocation irréversible');
reset role;
select * from finish();
rollback;
