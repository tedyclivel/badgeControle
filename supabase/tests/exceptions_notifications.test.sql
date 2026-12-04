begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(13);

update public.schools set daily_message_limit=100
where id='00000000-0000-4000-8000-000000000001';
insert into public.parent_students(school_id,parent_id,student_id)
values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000111'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000111')
on conflict do nothing;
insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users on conflict(id) do nothing;

-- Une anomalie de planning a déjà été détectée et préparée pour les deux parents.
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values(
 '70000000-0000-4000-8000-000000000c05',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000111',
 current_date+1,
 'OUTSIDE_WINDOW',
 'test-exception-outside-window'
);
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and kind='ANOMALY' and status='PENDING'),2::bigint,
  'Les deux parents reçoivent une alerte en attente');

-- Le premier parent a déjà reçu l'alerte ; le second ne l'a pas encore reçue.
update public.outgoing_messages
set status='SIMULATED',processed_at=now()
where anomaly_id='70000000-0000-4000-8000-000000000c05'
  and parent_id='00000000-0000-4000-8000-000000000021'
  and kind='ANOMALY';

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object(
  'sub','00000000-0000-4000-8000-000000000011',
  'role','authenticated',
  'session_id','00000000-0000-4000-8000-000000000011'
)::text,true);
select public.creer_exception(
  '00000000-0000-4000-8000-000000000111',
  current_date+1,
  'EXCUSED_ABSENCE',
  'Exception ajoutée après détection'
);
reset role;

select is((select status from public.anomalies
  where id='70000000-0000-4000-8000-000000000c05'),
  'RESOLVED'::public.anomaly_status,
  'L exception résout l anomalie de planning');
select is((select status from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and parent_id='00000000-0000-4000-8000-000000000022'
    and kind='ANOMALY'),
  'SUPPRESSED'::public.outgoing_message_status,
  'L alerte non envoyée est annulée');
select is((select status from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and parent_id='00000000-0000-4000-8000-000000000021'
    and kind='ANOMALY'),
  'SIMULATED'::public.outgoing_message_status,
  'L alerte déjà transmise reste dans l historique');
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and parent_id='00000000-0000-4000-8000-000000000021'
    and kind='RECTIFICATION' and status='PENDING'),
  1::bigint,
  'Le parent déjà averti reçoit une rectification');
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and parent_id='00000000-0000-4000-8000-000000000022'
    and kind='RECTIFICATION'),
  0::bigint,
  'Aucune rectification inutile pour le parent non averti');
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c05'
    and kind='ANOMALY' and status in ('PENDING','FAILED')),
  0::bigint,
  'Aucune alerte obsolète ne reste réservable');

-- Le même traitement s'applique au point de contrôle inattendu.
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values(
 '70000000-0000-4000-8000-000000000c06',
 '00000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000111',
 current_date+2,
 'UNEXPECTED_CHECKPOINT',
 'test-exception-unexpected-checkpoint'
);
update public.outgoing_messages
set status='SIMULATED',processed_at=now()
where anomaly_id='70000000-0000-4000-8000-000000000c06'
  and parent_id='00000000-0000-4000-8000-000000000021'
  and kind='ANOMALY';
set local role authenticated;
select public.creer_exception(
  '00000000-0000-4000-8000-000000000111',
  current_date+2,
  'EXCUSED_ABSENCE',
  'Exception ajoutée après détection du point inattendu'
);
reset role;
select is((select status from public.anomalies
  where id='70000000-0000-4000-8000-000000000c06'),
  'RESOLVED'::public.anomaly_status,
  'L exception résout aussi le point de contrôle inattendu');
select is((select status from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c06'
    and parent_id='00000000-0000-4000-8000-000000000022'
    and kind='ANOMALY'),
  'SUPPRESSED'::public.outgoing_message_status,
  'L alerte de point inattendu non envoyée est annulée');
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c06'
    and parent_id='00000000-0000-4000-8000-000000000021'
    and kind='RECTIFICATION' and status='PENDING'),
  1::bigint,
  'Le parent averti reçoit la rectification du point inattendu');
select is((select count(*) from public.outgoing_messages
  where anomaly_id='70000000-0000-4000-8000-000000000c06'
    and parent_id='00000000-0000-4000-8000-000000000022'
    and kind='RECTIFICATION'),
  0::bigint,
  'Le parent non averti ne reçoit pas de rectification inutile');

-- Une exception créée après un incident de sécurité ne doit pas le clôturer.
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values
 ('70000000-0000-4000-8000-000000000c07','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111',current_date+3,'DUPLICATE_SCAN','test-exception-security-duplicate'),
 ('70000000-0000-4000-8000-000000000c08','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111',current_date+3,'QR_DUPLICATION','test-exception-security-replay'),
 ('70000000-0000-4000-8000-000000000c09','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111',current_date+3,'UNRELIABLE_CLOCK','test-exception-security-clock');
insert into public.outgoing_messages(school_id,student_id,parent_id,anomaly_id,day,text,status,kind,processed_at)
values
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','00000000-0000-4000-8000-000000000021','70000000-0000-4000-8000-000000000c07',current_date+3,'Incident sécurité','SIMULATED','ANOMALY',now()),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','00000000-0000-4000-8000-000000000021','70000000-0000-4000-8000-000000000c08',current_date+3,'Incident sécurité','SIMULATED','ANOMALY',now()),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000111','00000000-0000-4000-8000-000000000021','70000000-0000-4000-8000-000000000c09',current_date+3,'Incident sécurité','SIMULATED','ANOMALY',now());
set local role authenticated;
select public.creer_exception(
 '00000000-0000-4000-8000-000000000111',
 current_date+3,
 'EXCUSED_ABSENCE',
 'Exception après incidents de sécurité'
);
reset role;
select is((select count(*) from public.anomalies
  where student_id='00000000-0000-4000-8000-000000000111'
    and day=current_date+3
    and type in ('DUPLICATE_SCAN','QR_DUPLICATION','UNRELIABLE_CLOCK')
    and status='OPEN'),
  3::bigint,
  'Une exception ne résout aucun incident de sécurité');
select is((select count(*) from public.outgoing_messages
  where anomaly_id in (
    '70000000-0000-4000-8000-000000000c07',
    '70000000-0000-4000-8000-000000000c08',
    '70000000-0000-4000-8000-000000000c09'
  ) and kind='RECTIFICATION'),
  0::bigint,
  'Aucune rectification ne clôture un incident de sécurité');

select * from finish();
rollback;
