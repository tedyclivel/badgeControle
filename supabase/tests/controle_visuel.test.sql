begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(28);
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users on conflict(id) do nothing;
select ok(not has_table_privilege('authenticated','public.student_control_photos','SELECT'),'Photos privées');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
select public.activer_controle_visuel();
-- Marqueurs JPEG fictifs : test de stockage, pas une photo réelle.
select set_config('test.photo',public.enregistrer_photo_controle('00000000-0000-4000-8000-000000000111','/9j/2Q==')::text,true);
select throws_ok($q$select public.enregistrer_photo_controle('00000000-0000-4000-8000-000000000111','AAAA')$q$,'22023','Photo invalide','Format non JPEG refusé');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000021","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000021"}',true);
select throws_ok($q$select * from public.lire_photos_controle('00000000-0000-4000-8000-000000000501')$q$,'42501','Appareil non autorisé','Parent ne télécharge pas les portraits');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000012","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000012"}',true);
select is((select count(*) from public.lire_photos_controle('00000000-0000-4000-8000-000000000501') where badge_id='00000000-0000-4000-8000-000000000601'),1::bigint,'Agent autorisé : identité du badge');
select is((select badge_id::text from public.lire_photos_controle('00000000-0000-4000-8000-000000000501',null,25) where badge_id='00000000-0000-4000-8000-000000000601'),'00000000-0000-4000-8000-000000000601','Portrait lié au bon badge');
select is((select photo_version::text from public.lire_photos_controle('00000000-0000-4000-8000-000000000501') where badge_id='00000000-0000-4000-8000-000000000601'),current_setting('test.photo'),'Version du portrait exacte');
select is((select count(*) from public.lire_photos_controle('00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000601',25) where badge_id='00000000-0000-4000-8000-000000000601'),0::bigint,'Pagination exclut le badge déjà lu');
select throws_ok($q$select * from public.lire_photos_controle('99000000-0000-4000-8000-000000000501')$q$,'42501','Appareil non autorisé','Terminal étranger refusé');
reset role;
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',99001,'{}',repeat('a',32),now()-interval '1 second',now()+interval '9 seconds');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000901','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,null,null),'VISUAL_CONFIRMATION_REQUIRED','Confirmation obligatoire');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000902','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,false,current_setting('test.photo')::uuid),'IDENTITY_MISMATCH','Visage différent refusé');
select is((select status::text from public.qr_codes where id='99000000-0000-4000-8000-000000000701'),'PREPARED','Refus ne consomme pas le badge');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000903','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,true,null),'PHOTO_UNAVAILABLE_OR_STALE','Photo manquante refusée');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000904','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,true,current_setting('test.photo')::uuid),'ACCEPTED','Identité confirmée acceptée');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000904','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,true,current_setting('test.photo')::uuid),'ALREADY_SYNCED','Reprise sans doublon');
select ok(not has_function_privilege('authenticated','public.synchroniser_passage_visuel(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid,boolean,uuid)','EXECUTE'),'Aucun contournement par RPC client');
select ok((select bool_and(visual_control_required) from public.schools),'Contrôle obligatoire pour toutes les écoles');
select ok(not has_function_privilege('authenticated','public.synchroniser_rejeu_local(uuid,uuid,uuid,uuid,uuid,timestamptz,integer,uuid)','EXECUTE'),'Rejeu réservé au serveur');
select is(public.synchroniser_rejeu_local('99000000-0000-4000-8000-000000000905','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null),'QR_ALREADY_CONSUMED','Nouvelle tentative refusée et remontée');
select is(public.synchroniser_rejeu_local('99000000-0000-4000-8000-000000000905','99000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null),'QR_ALREADY_CONSUMED','Remontée idempotente');
select is((select count(*) from public.passages where qr_code_id='99000000-0000-4000-8000-000000000701' and validation_status='ACCEPTED'),1::bigint,'Une seule acceptation');
select is((select count(*) from public.anomalies a join public.passages p on p.id=a.passage_id where p.local_event_id='99000000-0000-4000-8000-000000000905' and a.type='DUPLICATE_SCAN'),1::bigint,'Anomalie double scan unique');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('99000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',99002,'{}',repeat('a',32),now()-interval '1 second',now()+interval '9 seconds');
select is(public.synchroniser_rejeu_local('99000000-0000-4000-8000-000000000906','99000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null),'REPLAY_NOT_CONFIRMED','Rejeu ne peut jamais accepter un QR inutilisé');
delete from public.student_control_photos where student_id='00000000-0000-4000-8000-000000000111';
select is((select jpeg_base64 from public.lire_photos_controle('00000000-0000-4000-8000-000000000501') where badge_id='00000000-0000-4000-8000-000000000601'),null::text,'Un élève sans photo reste présent dans le répertoire agent');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('99000000-0000-4000-8000-000000000703','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',99003,'{}',repeat('a',86),now()-interval '1 second',now()+interval '9 seconds');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000907','99000000-0000-4000-8000-000000000703','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,true,null),'ACCEPTED','Confirmation agent possible sans portrait');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('99000000-0000-4000-8000-000000000704','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',99004,'{}',repeat('a',86),now()-interval '1 minute',now()+interval '4 minutes');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000908','99000000-0000-4000-8000-000000000704','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now(),null,null,true,null),'QR_EXPIRED','Fenêtre de cinq minutes refusée côté serveur');
select is((select status::text from public.qr_codes where id='99000000-0000-4000-8000-000000000704'),'PREPARED','QR à fenêtre invalide non consommé');
-- La confirmation humaine peut suivre après l'expiration si le scan a été valide.
select set_config('test.scan_time',(clock_timestamp()-interval '15 seconds')::text,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000012","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000012"}',true);
select set_config('test.clock_ref',public.preparer_horloge_terminal('00000000-0000-4000-8000-000000000501',clock_timestamp())->>'identifiantReferenceHorloge',true);
reset role;
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('99000000-0000-4000-8000-000000000705','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',99005,'{}',repeat('a',86),current_setting('test.scan_time')::timestamptz-interval '5 seconds',current_setting('test.scan_time')::timestamptz+interval '5 seconds');
select is(public.synchroniser_passage_visuel('99000000-0000-4000-8000-000000000909','99000000-0000-4000-8000-000000000705','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',current_setting('test.scan_time')::timestamptz,0,current_setting('test.clock_ref')::uuid,true,null),'ACCEPTED','Confirmation visuelle acceptée après expiration du QR');
select is((select status::text from public.qr_codes where id='99000000-0000-4000-8000-000000000705'),'CONSUMED','QR consommé après confirmation différée');
select * from finish();rollback;
