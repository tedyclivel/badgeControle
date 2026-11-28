begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(9);
insert into auth.users(instance_id,id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values('00000000-0000-0000-0000-000000000000','91000000-0000-4000-8000-000000000011','authenticated','authenticated','second.school@example.test',now(),'{}','{}',now(),now());
insert into public.schools(id,name) values('91000000-0000-4000-8000-000000000001','École secondaire fictive');
insert into public.classes(id,school_id,name) values('91000000-0000-4000-8000-000000000101','91000000-0000-4000-8000-000000000001','Classe B');
insert into public.students(id,school_id,class_id,full_name) values
('91000000-0000-4000-8000-000000000111','91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000101','Enfant B'),
('91000000-0000-4000-8000-000000000112','91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000101','Autre enfant B');
insert into public.profiles(id,school_id,full_name,role) values('91000000-0000-4000-8000-000000000011','91000000-0000-4000-8000-000000000001','Responsable B','MANAGER');
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','91000000-0000-4000-8000-000000000011','role','authenticated','session_id','91000000-0000-4000-8000-000000000011')::text,true);
select set_config('test.inv_b',public.inviter_utilisateur('parent.a@demo.passage.test','PARENT','91000000-0000-4000-8000-000000000111'),true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select lives_ok($q$select public.accepter_invitation(current_setting('test.inv_b'),'Parent A')$q$,'Parent existant accepte une seconde école');
select is((select count(*) from public.students),3::bigint,'Uniquement trois enfants associés');
select is((select count(*) from public.students where id='91000000-0000-4000-8000-000000000112'),0::bigint,'Autre enfant de B invisible');
select is((select count(*) from public.parent_students),3::bigint,'Relations autorisées multi-écoles');
reset role;
insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('91000000-0000-4000-8000-000000000c01','91000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000111','2026-11-30','MISSING','parent-multi-test');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.parent_messages where anomaly_id='91000000-0000-4000-8000-000000000c01'),1::bigint,'Notification de B accessible au parent lié');
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','91000000-0000-4000-8000-000000000011','role','authenticated','session_id','91000000-0000-4000-8000-000000000011')::text,true);
select is((select count(*) from public.responsable_parents),1::bigint,'Responsable B ne voit que le parent rattaché');
select is(public.retirer_lien_parent('00000000-0000-4000-8000-000000000021','91000000-0000-4000-8000-000000000111'),true,'B retire son lien');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.students),2::bigint,'Les enfants de A restent accessibles');
select is((select count(*) from public.parent_messages where anomaly_id='91000000-0000-4000-8000-000000000c01'),0::bigint,'Notifications de B désormais inaccessibles');
reset role;
select * from finish();rollback;
