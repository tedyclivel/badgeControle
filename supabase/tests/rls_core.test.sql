begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
create temp table expected_parent_anomalies as
select ps.parent_id,a.id from public.anomalies a join public.parent_students ps on ps.student_id=a.student_id and ps.school_id=a.school_id
where a.day='2026-11-27';
grant select on expected_parent_anomalies to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000021', true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000021','role','authenticated','session_id','00000000-0000-4000-8000-000000000021')::text,true);
select is((select count(*) from public.students), 2::bigint, 'Le premier parent ne lit que ses deux enfants');
select is((select count(*) from public.students where id = '00000000-0000-4000-8000-000000000113'), 0::bigint, 'Le premier parent ne lit pas un enfant du second parent');
select is((select count(*) from public.parent_students), 2::bigint, 'Le premier parent ne lit que ses propres rattachements');
select is((select count(*) from public.passages), 0::bigint, 'Le parent ne lit pas les preuves de passage brutes');
select is((select count(*) from public.parent_passages), 2::bigint, 'Le parent lit les passages réduits de ses enfants');
select is((select count(*) from public.parent_anomalies where day='2026-11-27' and student_id not in (select id from public.students)),0::bigint,'Aucune anomalie étrangère visible');
select is((select count(*) from expected_parent_anomalies e where e.parent_id=auth.uid() and not exists(select 1 from public.parent_anomalies a where a.id=e.id)),0::bigint,'Toutes les anomalies autorisées sont visibles');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000022', true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000022','role','authenticated','session_id','00000000-0000-4000-8000-000000000022')::text,true);
select is((select count(*) from public.students), 3::bigint, 'Le second parent ne lit que ses trois enfants');
select is((select count(*) from public.students where id = '00000000-0000-4000-8000-000000000111'), 0::bigint, 'Le second parent ne lit pas un enfant du premier parent');
select is((select count(*) from public.passages), 0::bigint, 'Le second parent ne lit pas les preuves de passage brutes');
select is((select count(*) from public.parent_passages), 4::bigint, 'Le second parent lit les passages réduits de ses enfants');
select is((select count(*) from public.parent_anomalies where day='2026-11-27' and student_id not in (select id from public.students)),0::bigint,'Aucune anomalie étrangère visible au second parent');
select is((select count(*) from expected_parent_anomalies e where e.parent_id=auth.uid() and not exists(select 1 from public.parent_anomalies a where a.id=e.id)),0::bigint,'Toutes les anomalies autorisées du second parent sont visibles');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select is((select count(*) from public.students), 0::bigint, 'L agent ne lit aucun élève');
select is((select count(*) from public.checkpoints), 2::bigint, 'L agent lit les points de contrôle de son établissement');
select is((select count(*) from public.anomalies), 0::bigint, 'L agent ne lit aucune anomalie');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select is((select count(*) from public.students), 75::bigint, 'Le responsable lit les élèves de son établissement');

select * from finish();
rollback;
