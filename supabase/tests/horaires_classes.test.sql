begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(16);
insert into auth.sessions(id,user_id,created_at,updated_at) select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000011","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000011"}',true);
select set_config('test.class',public.creer_classe('Horaire test A')::text,true);
select set_config('test.other',public.creer_classe('Horaire test B')::text,true);
select set_config('test.windows','[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"07:45","weekdays":[1,2,3,4,5]}]',true);
select is((public.configurer_horaires_classe(current_setting('test.class')::uuid,current_setting('test.windows')::jsonb)->>'applied')::int,0,'Modèle enregistré même dans une classe vide');
select set_config('test.student',public.creer_eleve(null,'Nouvel élève horaire',current_setting('test.class')::uuid)::text,true);
select is((select count(*) from public.itineraries where student_id=current_setting('test.student')::uuid and active and inherited_class_id=current_setting('test.class')::uuid),1::bigint,'Nouvel élève hérite du planning');
select set_config('test.route',(select id::text from public.itineraries where student_id=current_setting('test.student')::uuid and active),true);
select is((public.configurer_horaires_classe(current_setting('test.class')::uuid,current_setting('test.windows')::jsonb)->>'unchanged')::int,1,'Modèle identique sans doublon');
select is(public.affecter_eleves(array[current_setting('test.student')::uuid],current_setting('test.other')::uuid),1,'Transfert de classe');
select is((select active from public.itineraries where id=current_setting('test.route')::uuid),false,'Ancien horaire fermé mais conservé');
select is((public.configurer_horaires_classe(current_setting('test.other')::uuid,current_setting('test.windows')::jsonb)->>'applied')::int,1,'Nouvelle classe applique son modèle');
select set_config('test.custom',public.creer_eleve(null,'Élève personnalisé',current_setting('test.class')::uuid)::text,true);
select public.desactiver_itineraire((select id from public.itineraries where student_id=current_setting('test.custom')::uuid and active));
select public.configurer_itineraire(current_setting('test.custom')::uuid,current_date,null,current_setting('test.windows')::jsonb);
select is((public.configurer_horaires_classe(current_setting('test.class')::uuid,current_setting('test.windows')::jsonb)->>'custom')::int,1,'Planning personnalisé conservé');
select is((select count(*) from public.itineraries where student_id=current_setting('test.custom')::uuid and active and inherited_class_id is null),1::bigint,'Un seul itinéraire personnalisé actif');
select throws_ok($q$select public.configurer_horaires_classe(current_setting('test.class')::uuid,'[]')$q$,'22023','Itinéraire invalide','Modèle vide refusé');
select throws_ok($q$select public.configurer_horaires_classe(current_setting('test.class')::uuid,'[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"07:45","weekdays":[1,1]}]')$q$,'22023','Jours invalides','Jour de semaine dupliqué refusé dans le modèle');
select throws_ok($q$select public.configurer_horaires_classe(current_setting('test.class')::uuid,'[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"07:45","weekdays":[1,2]},{"pointId":"00000000-0000-4000-8000-000000000202","start":"07:30","end":"08:00","weekdays":[1,2]}]')$q$,'22023','Ordre chronologique ou chevauchement des fenêtres invalide','Chevauchement refusé dans le modèle de classe');
select set_config('test.today',(
  select ((clock_timestamp() at time zone timezone)::date)::text
  from public.schools where id='00000000-0000-4000-8000-000000000001'
),true);
select set_config('test.future_class',public.creer_classe('Horaire futur')::text,true);
select set_config('test.future_student',public.creer_eleve(
  null,'Élève avec itinéraire futur',current_setting('test.future_class')::uuid
)::text,true);
select set_config('test.future_route',public.configurer_itineraire(
  current_setting('test.future_student')::uuid,
  current_setting('test.today')::date+7,
  current_setting('test.today')::date+10,
  current_setting('test.windows')::jsonb
)::text,true);
select is((public.configurer_horaires_classe(
  current_setting('test.future_class')::uuid,current_setting('test.windows')::jsonb
)->>'applied')::int,1,'Le modèle de classe est appliqué avant un itinéraire manuel futur');
select is((select count(*) from public.itineraries
  where student_id=current_setting('test.future_student')::uuid and active),
  2::bigint,'Le planning de classe et le futur itinéraire manuel coexistent');
select ok(
  exists(select 1 from public.itineraries
    where student_id=current_setting('test.future_student')::uuid and active
      and inherited_class_id=current_setting('test.future_class')::uuid
      and valid_from=current_setting('test.today')::date
      and valid_until=current_setting('test.today')::date+6)
  and exists(select 1 from public.itineraries
    where id=current_setting('test.future_route')::uuid and active
      and valid_from=current_setting('test.today')::date+7
      and valid_until=current_setting('test.today')::date+10),
  'Le modèle s’arrête la veille du parcours personnalisé futur sans le modifier'
);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000012","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000012"}',true);
select throws_ok($q$select public.configurer_horaires_classe(current_setting('test.class')::uuid,current_setting('test.windows')::jsonb)$q$,'42501','Action réservée au responsable','Agent interdit');
reset role;
select ok(not has_function_privilege('authenticated','public.appliquer_modele_classe(uuid)','EXECUTE'),'Helper interne inaccessible');
select * from finish();
rollback;
