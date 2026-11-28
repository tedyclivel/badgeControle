begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

-- Établissement indépendant, données strictement fictives.
insert into public.schools(id,name) values ('10000000-0000-4000-8000-000000000001','École test B');
insert into public.classes(id,school_id,name) values ('10000000-0000-4000-8000-000000000101','10000000-0000-4000-8000-000000000001','Classe B');
insert into public.students(id,school_id,class_id,full_name) values ('10000000-0000-4000-8000-000000000111','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000101','Élève test B');

-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select is((select count(*) from public.schools where id='10000000-0000-4000-8000-000000000001'),0::bigint,'Responsable A : école B invisible');
select is((select count(*) from public.classes where id='10000000-0000-4000-8000-000000000101'),0::bigint,'Responsable A : classe B invisible');
select is((select count(*) from public.students where id='10000000-0000-4000-8000-000000000111'),0::bigint,'Responsable A : élève B invisible');
select is(public.current_user_has_role_in_school('MANAGER','10000000-0000-4000-8000-000000000001'),false,'Responsable A : rôle refusé en B');

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.students where id='10000000-0000-4000-8000-000000000111'),0::bigint,'Parent A : élève B invisible');
select is(public.current_user_is_parent_of('10000000-0000-4000-8000-000000000111'),false,'Parent A : rattachement B refusé');
select ok((select count(*) from public.parent_students)>0,'Parent actif : rattachements visibles');
reset role;
update public.profiles set active=false where id in ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000012');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.parent_students),0::bigint,'Parent désactivé : rattachements invisibles');
select is((select count(*) from public.parent_passages),0::bigint,'Parent désactivé : passages invisibles');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select is((select count(*) from public.devices),0::bigint,'Agent désactivé : appareils invisibles');
reset role;
select * from finish();
rollback;
