begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(8);
select ok(exists(select 1 from cron.job where jobname='passage-missing-windows' and active),'Tâche indépendante active');
select ok(not has_function_privilege('authenticated','public.detecter_passages_manquants(timestamptz)','EXECUTE'),'Pas de déclenchement global par un client');

-- Utiliser un lundi historique couvert par les itinéraires du seed, hors des trois
-- jours du rattrapage réel de pg_cron. Le scénario ne dépend pas de l'heure du runner.
update public.schools set timezone='Africa/Johannesburg' where id='00000000-0000-4000-8000-000000000001';
insert into public.schedule_exceptions(school_id,student_id,day,type)
values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000112','2026-11-02','EXCUSED_ABSENCE');
select public.detecter_passages_manquants('2026-11-02 06:00:00Z');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000111' and day='2026-11-02' and type='MISSING' and time_window_id='00000000-0000-4000-8000-000000000401'),1::bigint,'Fenêtre close dans le fuseau de l école');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000112' and day='2026-11-02'),0::bigint,'Exception suspend toute détection');

insert into public.qr_codes(id,school_id,badge_id,sequence_number,signed_payload,signature_base64,valid_from,valid_until,status)
values('60000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000601',901,'{}',repeat('a',32),'2026-11-02 05:30Z','2026-11-02 05:35Z','CONSUMED'),
('60000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000602',902,'{}',repeat('a',32),'2026-11-02 06:30Z','2026-11-02 06:35Z','CONSUMED');
insert into public.passages(id,school_id,student_id,badge_id,qr_code_id,checkpoint_id,device_id,agent_id,local_event_id,challenge_id,local_time,effective_time,clock_status,validation_status,sync_status,payload_hash)
values('60000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','00000000-0000-4000-8000-000000000601','60000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000012','60000000-0000-4000-8000-000000000901','60000000-0000-4000-8000-000000000701','2026-11-02 05:31Z','2026-11-02 05:31Z','TRUSTED','ACCEPTED','PROCESSED',repeat('a',64)),
('60000000-0000-4000-8000-000000000802','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000112','00000000-0000-4000-8000-000000000602','60000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000012','60000000-0000-4000-8000-000000000902','60000000-0000-4000-8000-000000000702','2026-11-02 06:31Z','2026-11-02 06:31Z','TRUSTED','ACCEPTED','PROCESSED',repeat('b',64));
select is((select status from public.anomalies where student_id='00000000-0000-4000-8000-000000000111' and day='2026-11-02' and type='MISSING' and time_window_id='00000000-0000-4000-8000-000000000401'),'RESOLVED'::public.anomaly_status,'Passage à temps synchronisé tardivement rectifie');
select is((select count(*) from public.audit_logs where action='MISSING_RESOLVED' and metadata->>'passage_id'='60000000-0000-4000-8000-000000000801'),1::bigint,'Rectification auditée');
select is((select count(*) from public.anomalies where student_id='00000000-0000-4000-8000-000000000112' and day='2026-11-02'),0::bigint,'Passage hors fenêtre sous exception sans anomalie');
select is(public.detecter_passages_manquants('2026-11-02 06:00:00Z'),0,'Nouvelle détection idempotente, pas de réouverture');
select * from finish(); rollback;
