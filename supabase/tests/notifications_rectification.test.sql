begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(26);
update public.schools set daily_message_limit=3 where id='00000000-0000-4000-8000-000000000001';
delete from public.outgoing_messages where student_id='00000000-0000-4000-8000-000000000111';
insert into public.parent_students(school_id,parent_id,student_id) values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000111');
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('70000000-0000-4000-8000-000000000c01','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','2026-11-30','MISSING','test-notification-missing');
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and kind='ANOMALY' and status='PENDING'),2::bigint,'Deux parents autorisés notifiés');
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and text like 'Un passage attendu%'),2::bigint,'Message neutre et explicite');
select is(public.preparer_messages_anomalie('70000000-0000-4000-8000-000000000c01'),0,'Nouvelle préparation idempotente');
update public.outgoing_messages set status='SIMULATED',processed_at=now() where anomaly_id='70000000-0000-4000-8000-000000000c01';
update public.anomalies set status='RESOLVED',resolved_at=now() where id='70000000-0000-4000-8000-000000000c01';
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and kind='RECTIFICATION'),2::bigint,'Rectifications distinctes pour les deux destinataires');
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and status in ('PENDING','SIMULATED')),3::bigint,'Plafond total par élève');
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and status='SUPPRESSED' and suppression_reason='Plafond quotidien atteint'),1::bigint,'Non-envoi motivé');
select ok(not has_function_privilege('authenticated','public.reserver_notifications(uuid,integer)','EXECUTE'),'Worker réservé au serveur');
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.parent_messages where anomaly_id='70000000-0000-4000-8000-000000000c01'),2::bigint,'Parent ne voit que ses deux messages');
select is(public.marquer_notification_lue((select id from public.parent_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and kind='ANOMALY')),true,'Lecture de sa notification');
select is((select count(*) from public.parent_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and read_at is not null),1::bigint,'Date de lecture visible');
reset role;
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c01' and parent_id='00000000-0000-4000-8000-000000000022' and read_at is not null),0::bigint,'Lecture indépendante du second parent');
delete from public.parent_students where parent_id='00000000-0000-4000-8000-000000000022' and student_id='00000000-0000-4000-8000-000000000111';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000022',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000022','role','authenticated','session_id','00000000-0000-4000-8000-000000000022')::text,true);
select is((select count(*) from public.parent_messages where anomaly_id='70000000-0000-4000-8000-000000000c01'),0::bigint,'Lien révoqué : aucun message visible');
select is(public.marquer_notification_lue('70000000-0000-4000-8000-000000000c01'),false,'Identifiant non autorisé ou inconnu refusé');
reset role;
create temp table claims as select * from public.reserver_notifications('00000000-0000-4000-8000-000000000001',100);
select is((select count(*) from claims c join public.outgoing_messages m on m.id=c.message_id where m.anomaly_id='70000000-0000-4000-8000-000000000c01' and c.recipient_id='00000000-0000-4000-8000-000000000022'),0::bigint,'Destinataire révoqué non réservé');
select ok((select count(*)>0 from claims),'Messages réservés au simulateur');
select is((select public.terminer_notification('00000000-0000-4000-8000-000000000001',message_id,claim_id,true) from claims limit 1),true,'Acquittement valide');
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('70000000-0000-4000-8000-000000000c02','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','2026-11-30','MISSING','test-notification-obsolete');
update public.schools set daily_message_limit=100 where id='00000000-0000-4000-8000-000000000001';
delete from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c02';
select public.preparer_notification('70000000-0000-4000-8000-000000000c02','ANOMALY');
create temp table obsolete_claims as select * from public.reserver_notifications('00000000-0000-4000-8000-000000000001',100);
update public.anomalies set status='RESOLVED',resolved_at=now() where id='70000000-0000-4000-8000-000000000c02';
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c02' and status='SUPPRESSED' and claim_token is null),1::bigint,'Alerte réservée annulée');
select is((select count(*) from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c02' and kind='RECTIFICATION'),0::bigint,'Pas de rectification sans envoi initial');
select is((select public.terminer_notification('00000000-0000-4000-8000-000000000001',c.message_id,c.claim_id,true) from obsolete_claims c join public.outgoing_messages m on m.id=c.message_id where m.anomaly_id='70000000-0000-4000-8000-000000000c02'),false,'Acquittement obsolète refusé');
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('70000000-0000-4000-8000-000000000c03','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','2026-11-30','OUTSIDE_WINDOW','test-notification-retry');
create temp table retry_claims as select * from public.reserver_notifications('00000000-0000-4000-8000-000000000001',100);
select is((select public.terminer_notification('00000000-0000-4000-8000-000000000001',c.message_id,c.claim_id,false) from retry_claims c join public.outgoing_messages m on m.id=c.message_id where m.anomaly_id='70000000-0000-4000-8000-000000000c03'),true,'Échec enregistré');
select ok((select status='FAILED' and attempt_count=1 and next_attempt_at>now() from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c03'),'Réessai différé');
update public.outgoing_messages set next_attempt_at=now()-interval '1 second' where anomaly_id='70000000-0000-4000-8000-000000000c03';
create temp table retry_second as select * from public.reserver_notifications('00000000-0000-4000-8000-000000000001',100);
select is((select attempt_count from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c03'),2,'Deuxième tentative comptabilisée');
select is((select public.terminer_notification('00000000-0000-4000-8000-000000000001',c.message_id,c.claim_id,true) from retry_second c join public.outgoing_messages m on m.id=c.message_id where m.anomaly_id='70000000-0000-4000-8000-000000000c03'),true,'Réessai réussi');
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('70000000-0000-4000-8000-000000000c04','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','2026-11-30','OUTSIDE_WINDOW','test-notification-exhausted');
update public.outgoing_messages set attempt_count=3,claimed_at=now()-interval '6 minutes',claim_token=gen_random_uuid() where anomaly_id='70000000-0000-4000-8000-000000000c04';
create temp table exhausted_claims as select * from public.reserver_notifications('00000000-0000-4000-8000-000000000001',100);
select is((select count(*) from exhausted_claims c join public.outgoing_messages m on m.id=c.message_id where m.anomaly_id='70000000-0000-4000-8000-000000000c04'),0::bigint,'Aucune quatrième tentative');
select ok((select status='FAILED' and next_attempt_at is null and claim_token is null from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c04'),'Bail expiré définitivement clôturé');
select is((select attempt_count from public.outgoing_messages where anomaly_id='70000000-0000-4000-8000-000000000c04'),3,'Plafond de tentatives conservé');
select * from finish(); rollback;
