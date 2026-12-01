begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(11);
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users on conflict(id) do nothing;
create function pg_temp.lot(p_id uuid) returns jsonb language sql as $fn$
  with t as(select to_timestamp(floor(extract(epoch from now())/300)*300) as start)
  select jsonb_build_array(jsonb_build_object('id',p_id,'school_id','00000000-0000-4000-8000-000000000001',
    'badge_id','00000000-0000-4000-8000-000000000601','sequence_number',floor(extract(epoch from start)/300)::integer,
    'signed_payload',jsonb_build_object('version',1,'identifiantCodeQr',p_id,'identifiantBadge','00000000-0000-4000-8000-000000000601',
    'identifiantEcole','00000000-0000-4000-8000-000000000001','numeroSequence',floor(extract(epoch from start)/300)::integer,
    'valableDepuis',start,'valableJusqua',start+interval '5 minutes'),
    'signature_base64',repeat('a',86),'valid_from',start,'valid_until',start+interval '5 minutes')) from t;
$fn$;
select ok(not has_function_privilege('authenticated','public.enregistrer_lot_qr(uuid,uuid,jsonb,text)','EXECUTE'),'Client ne crée pas de QR');
select ok(not has_function_privilege('anon','public.enregistrer_lot_qr(uuid,uuid,jsonb,text)','EXECUTE'),'Anonyme ne crée pas de QR');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
do $q$ declare r record; begin select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false); perform set_config('test.activation',r.activation_token,true); perform set_config('test.pin',r.activation_pin,true); end $q$;
reset role;
select set_config('test.session',public.activer_acces_eleve(current_setting('test.activation'),current_setting('test.pin'))->>'sessionToken',true);
select is(public.enregistrer_lot_qr('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001',pg_temp.lot('97000000-0000-4000-8000-000000000701'),current_setting('test.session'))->0->>'id','97000000-0000-4000-8000-000000000701','Premier créneau');
select is(public.enregistrer_lot_qr('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001',pg_temp.lot('97000000-0000-4000-8000-000000000702'),current_setting('test.session'))->0->>'id','97000000-0000-4000-8000-000000000701','Même créneau idempotent');
select public.fermer_acces_eleve(current_setting('test.session'));
select is((select status::text from public.qr_codes where id='97000000-0000-4000-8000-000000000701'),'CANCELLED','Fermeture annule les codes préparés');
select throws_ok($q$select public.enregistrer_lot_qr('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001',pg_temp.lot('97000000-0000-4000-8000-000000000702'),current_setting('test.session'))$q$,'42501','Accès badge indisponible','Ancienne session ne peut plus générer');
set local role authenticated;
do $q$ declare r record; begin select * into r from public.generer_activations_badges(array['00000000-0000-4000-8000-000000000111'::uuid],false); perform set_config('test.activation2',r.activation_token,true); perform set_config('test.pin2',r.activation_pin,true); end $q$;
reset role;
select set_config('test.session2',public.activer_acces_eleve(current_setting('test.activation2'),current_setting('test.pin2'))->>'sessionToken',true);
select is(public.enregistrer_lot_qr('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001',pg_temp.lot('97000000-0000-4000-8000-000000000702'),current_setting('test.session2'))->0->>'id','97000000-0000-4000-8000-000000000702','Nouvelle activation sans attendre le créneau suivant');
select public.fermer_acces_eleve(current_setting('test.session'));
select is((select status::text from public.qr_codes where id='97000000-0000-4000-8000-000000000702'),'PREPARED','Ancien jeton ne ferme pas la nouvelle session');
select is((select count(*) from public.qr_codes where id in ('97000000-0000-4000-8000-000000000701','97000000-0000-4000-8000-000000000702')),2::bigint,'Ancien code conservé en historique');
set local role authenticated;
select public.revoquer_acces_eleve('00000000-0000-4000-8000-000000000111');
reset role;
select is((select status::text from public.qr_codes where id='97000000-0000-4000-8000-000000000702'),'CANCELLED','Révocation responsable annule les QR');
select throws_ok($q$select public.enregistrer_lot_qr('00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000001',pg_temp.lot('97000000-0000-4000-8000-000000000703'),current_setting('test.session2'))$q$,'42501','Accès badge indisponible','Session révoquée refusée');
select * from finish();rollback;
