begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

insert into public.qr_codes (id, school_id, badge_id, sequence_number, signed_payload, signature_base64, valid_from, valid_until)
values
('00000000-0000-4000-8000-0000000007a1','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',10,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '5 seconds'),
('00000000-0000-4000-8000-0000000007a2','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',11,'{}',repeat('b',32),now()-interval '20 seconds',now()-interval '10 seconds'),
('00000000-0000-4000-8000-0000000007a3','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',12,'{}',repeat('c',32),now()-interval '1 minute',now()+interval '4 minutes');

-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select throws_ok($test$select public.consommer_code_qr('00000000-0000-4000-8000-0000000007a1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201')$test$,'42501','permission denied for function consommer_code_qr','L agent ne peut pas consommer sans preuve via RPC');
reset role;
-- Tests internes de la fonction historique : non exposée au client.
select is(public.consommer_code_qr('00000000-0000-4000-8000-0000000007a1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201'),'ACCEPTED'::public.qr_attempt_result,'Le premier scan est accepté');
select is(public.consommer_code_qr('00000000-0000-4000-8000-0000000007a1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201'),'ALREADY_CONSUMED'::public.qr_attempt_result,'Le rejeu est refusé');
select is(public.consommer_code_qr('00000000-0000-4000-8000-0000000007a2','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201'),'EXPIRED'::public.qr_attempt_result,'Un QR expiré est refusé');
select is(public.consommer_code_qr('00000000-0000-4000-8000-0000000007a3','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201'),'EXPIRED'::public.qr_attempt_result,'Une fenêtre de cinq minutes est refusée');
reset role;
select is((select count(*) from public.qr_attempts where qr_code_id = '00000000-0000-4000-8000-0000000007a1'),2::bigint,'Les tentatives sont tracées');
select * from finish(); rollback;
