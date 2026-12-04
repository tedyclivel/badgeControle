begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(24);
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select set_config('test.clock_ref',public.preparer_horloge_terminal('00000000-0000-4000-8000-000000000501',clock_timestamp()+interval '2 hours')->>'identifiantReferenceHorloge',true);
reset role;
insert into public.schedule_exceptions(school_id,student_id,day,type)
select id,null,(clock_timestamp() at time zone timezone)::date,'HOLIDAY'::public.schedule_exception_type
from public.schools where id='00000000-0000-4000-8000-000000000001';
select is((select offset_seconds from public.device_clock_references where id=current_setting('test.clock_ref')::uuid),7200,'Référence serveur mesure +2 h');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',20,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '5 seconds'),
('00000000-0000-4000-8000-0000000007b2','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000602',20,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '5 seconds');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b1','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'ACCEPTED'::public.sync_result,'Scan décalé accepté après correction mesurée');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b1','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'ALREADY_SYNCED'::public.sync_result,'Retransmission identique idempotente');
select is((select clock_status from public.passages where local_event_id='00000000-0000-4000-8000-0000000009b1'),'CORRECTED'::public.clock_status,'Horloge corrigée tracée');
select is((select effective_time from public.passages where local_event_id='00000000-0000-4000-8000-0000000009b1'),now(),'Heure effective exacte');
select ok((select payload_hash<>repeat('0',64) from public.passages where local_event_id='00000000-0000-4000-8000-0000000009b1'),'Empreinte réelle');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b1','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'EVENT_CONFLICT'::public.sync_result,'Même identifiant avec contenu modifié refusé');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b1','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000011',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'DEVICE_UNAUTHORIZED'::public.sync_result,'Droits vérifiés avant acquittement');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b3','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'QR_ALREADY_CONSUMED'::public.sync_result,'Nouvel événement même QR rejeté sans conflit SQL');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000111' and day=(select (clock_timestamp() at time zone timezone)::date from public.schools where id='00000000-0000-4000-8000-000000000001') and type='DUPLICATE_SCAN'),1::bigint,'Double scan conservé pendant un jour férié');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b7','00000000-0000-4000-8000-0000000007b1','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours 2 minutes',7200,current_setting('test.clock_ref')::uuid),'QR_ALREADY_CONSUMED'::public.sync_result,'Rejeu QR éloigné toujours tracé pendant une exception');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000111' and day=(select (clock_timestamp() at time zone timezone)::date from public.schools where id='00000000-0000-4000-8000-000000000001') and type='QR_DUPLICATION'),1::bigint,'Rejeu QR distinct conservé pendant un jour férié');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b2','00000000-0000-4000-8000-0000000007b2','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200),'CLOCK_UNRELIABLE'::public.sync_result,'Offset non mesuré ne suffit pas');
select is((select validation_status from public.passages where local_event_id='00000000-0000-4000-8000-0000000009b2'),'REVIEW'::public.passage_validation_status,'Heure douteuse exclue des présences');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000112' and day=(select (clock_timestamp() at time zone timezone)::date from public.schools where id='00000000-0000-4000-8000-000000000001') and type='UNRELIABLE_CLOCK'),1::bigint,'Horloge non fiable signalée pendant un jour férié');
select is((select count(*) from public.anomalies where passage_id=(select id from public.passages where local_event_id='00000000-0000-4000-8000-0000000009b1') and type in ('OUTSIDE_WINDOW','UNEXPECTED_CHECKPOINT')),0::bigint,'Exception neutralise les anomalies de planning du passage');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('00000000-0000-4000-8000-0000000007b3','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000602',21,'{}',repeat('a',32),now()-interval '1 minute',now()+interval '4 minutes');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b4','00000000-0000-4000-8000-0000000007b3','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'QR_EXPIRED'::public.sync_result,'Fenêtre de cinq minutes refusée côté serveur');
select is((select status::text from public.qr_codes where id='00000000-0000-4000-8000-0000000007b3'),'PREPARED','QR invalide non consommé');
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('00000000-0000-4000-8000-0000000007b4','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000602',22,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '4 seconds');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b5','00000000-0000-4000-8000-0000000007b4','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'QR_EXPIRED'::public.sync_result,'Fenêtre de neuf secondes refusée côté serveur');
select is((select status::text from public.qr_codes where id='00000000-0000-4000-8000-0000000007b4'),'PREPARED','QR de neuf secondes non consommé');
-- Un scan effectué pendant sa fenêtre reste synchronisable après son expiration.
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
values('00000000-0000-4000-8000-0000000007b5','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000602',23,'{}',repeat('a',32),now()-interval '20 seconds',now()-interval '10 seconds');
select is(public.synchroniser_passage_serveur('00000000-0000-4000-8000-0000000009b6','00000000-0000-4000-8000-0000000007b5','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()-interval '15 seconds'+interval '2 hours',7200,current_setting('test.clock_ref')::uuid),'ACCEPTED'::public.sync_result,'Scan valide synchronisé après expiration du QR');
select is((select status::text from public.qr_codes where id='00000000-0000-4000-8000-0000000007b5'),'CONSUMED','QR consommé après synchronisation différée');

-- Vingt événements distincts, réception en deux lots puis retransmission.
create temp table sync_lot as select gen_random_uuid() as qr_id,gen_random_uuid() as event_id,id as badge_id,
  school_id,row_number() over(order by id) as rang from public.badges where status='ACTIVE' order by id limit 20;
insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until)
select qr_id,school_id,badge_id,10000+rang,'{}',repeat('a',32),now()-interval '5 seconds',now()+interval '5 seconds' from sync_lot;
select is((select count(*) from (select public.synchroniser_passage_serveur(event_id,qr_id,'00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid) as r from sync_lot where rang<=10) s where r='ACCEPTED'),10::bigint,'Premier lot de dix');
select is((select count(*) from (select public.synchroniser_passage_serveur(event_id,qr_id,'00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000012',now()+interval '2 hours',7200,current_setting('test.clock_ref')::uuid) as r from sync_lot) s where r in ('ACCEPTED','ALREADY_SYNCED')),20::bigint,'Reprise : dix nouveaux, dix acquittements');
select is((select count(*) from public.passages p join sync_lot l on p.local_event_id=l.event_id where p.validation_status='ACCEPTED'),20::bigint,'Exactement vingt passages acceptés');
select * from finish(); rollback;
