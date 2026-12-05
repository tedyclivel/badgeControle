begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(33);
-- Sessions synthétiques uniquement dans cette transaction de test.
insert into auth.sessions(id,user_id,created_at,updated_at)
  select id,id,now(),now() from auth.users on conflict(id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select is((public.importer_eleves('[{"reference":"IMPORT-A","nom":"Élève import A","classe":"Classe import"}]',true)->>'applique')::boolean,false,'Prévisualisation sans écriture');
select is((select count(*) from public.students where school_reference='IMPORT-A'),0::bigint,'Aucun élève créé en aperçu');
select is((public.importer_eleves('[{"reference":"IMPORT-A","nom":"Élève import A","classe":"Classe import"},{"reference":"IMPORT-A","nom":"Élève import B","classe":"Classe import"}]',false)->>'applique')::boolean,false,'Lot dupliqué entièrement refusé');
select is((public.importer_eleves('[{"reference":"IMPORT-A","nom":"Élève import A","classe":"Classe import"}]',false)->>'applique')::boolean,true,'Import valide');
select is((public.importer_eleves('[{"reference":"IMPORT-A","nom":"Élève import A","classe":"Classe import"}]',false)->>'nouveaux')::integer,0,'Import rejoué sans doublon');
select is((public.importer_eleves('[{"reference":"","nom":"Élève import sans matricule","classe":"Classe import"},{"reference":null,"nom":"Élève import sans matricule","classe":"Classe import"}]',true)->>'nouveaux')::integer,2,'Aperçu du lot sans matricules');
select is((public.importer_eleves('[{"reference":"","nom":"Élève import sans matricule","classe":"Classe import"},{"reference":null,"nom":"Élève import sans matricule","classe":"Classe import"}]',false)->>'applique')::boolean,true,'Import sans matricules accepté');
select is((select count(*) from public.students where full_name='Élève import sans matricule' and school_reference is null),2::bigint,'Import crée deux dossiers distincts');
select set_config('test.newclass',public.creer_classe('Classe transfert')::text,true);
select is(public.modifier_eleve((select id from public.students where school_reference='IMPORT-A'),'Nom corrigé',current_setting('test.newclass')::uuid),true,'Modification autorisée');
select is((select full_name from public.students where school_reference='IMPORT-A'),'Nom corrigé','Nom enregistré');
select is((select class_id::text from public.students where school_reference='IMPORT-A'),current_setting('test.newclass'),'Classe modifiée');
select is(public.modifier_eleve((select id from public.students where school_reference='IMPORT-A'),'Nom corrigé',current_setting('test.newclass')::uuid),false,'Modification identique sans effet');
select throws_ok($q$select public.modifier_eleve((select id from public.students where school_reference='IMPORT-A'),'X',current_setting('test.newclass')::uuid)$q$,'22023','Nom élève invalide','Nom trop court refusé');
select is(public.renommer_classe(current_setting('test.newclass')::uuid,'Classe renommée'),true,'Renommage autorisé');
select is((select name from public.classes where id=current_setting('test.newclass')::uuid),'Classe renommée','Nom de classe enregistré');
select is(public.affecter_eleves(array[(select id from public.students where school_reference='IMPORT-A')],current_setting('test.newclass')::uuid),0,'Affectation identique sans effet');
select throws_ok($q$select public.affecter_eleves(array['00000000-0000-4000-8000-000000000000'::uuid],current_setting('test.newclass')::uuid)$q$,'42501','Élève non autorisé ou inactif','Élève inconnu refusé');
select set_config('test.point',public.creer_point_controle('Point import test','ENTRY')::text,true);
select is(public.creer_point_controle('Point import test','ENTRY')::text,current_setting('test.point'),'Point idempotent');
select set_config('test.device',public.enregistrer_terminal('00000000-0000-4000-8000-000000000012','Terminal import test')::text,true);
select is(public.enregistrer_terminal('00000000-0000-4000-8000-000000000012','Terminal import test')::text,current_setting('test.device'),'Terminal idempotent');
select set_config('test.itinerary',public.configurer_itineraire((select id from public.students where school_reference='IMPORT-A'),'2026-11-30',null,
  jsonb_build_array(jsonb_build_object('pointId',current_setting('test.point'),'start','07:00','end','07:45','weekdays',jsonb_build_array(1,2,3,4,5))))::text,true);
select is((select count(*) from public.time_windows where itinerary_id=current_setting('test.itinerary')::uuid),1::bigint,'Fenêtre ordonnée enregistrée');
select is(public.desactiver_itineraire(current_setting('test.itinerary')::uuid),true,'Itinéraire désactivable');
select throws_ok($q$select public.configurer_itineraire((select id from public.students where school_reference='IMPORT-A'),'2026-11-30',null,
 jsonb_build_array(jsonb_build_object('pointId',current_setting('test.point'),'start','15:00','end','16:00','weekdays',jsonb_build_array(1)),jsonb_build_object('pointId',current_setting('test.point'),'start','07:00','end','08:00','weekdays',jsonb_build_array(1))))$q$,'22023','Ordre chronologique des fenêtres invalide','Fenêtres inversées refusées');
select set_config('test.exit',public.creer_point_controle('Sortie test','EXIT')::text,true);
select throws_ok($q$select public.configurer_itineraire((select id from public.students where school_reference='IMPORT-A'),'2026-11-30',null,
 jsonb_build_array(jsonb_build_object('pointId',current_setting('test.point'),'start','07:00','end','08:00','weekdays',jsonb_build_array(1)),jsonb_build_object('pointId',current_setting('test.exit'),'start','07:30','end','08:30','weekdays',jsonb_build_array(1))))$q$,'22023','Chevauchement des fenêtres de contrôle','Chevauchement entre points différents refusé');
select lives_ok($q$select public.configurer_itineraire((select id from public.students where school_reference='IMPORT-A'),'2026-11-30',null,
 jsonb_build_array(jsonb_build_object('pointId',current_setting('test.point'),'start','07:00','end','08:00','weekdays',jsonb_build_array(1)),jsonb_build_object('pointId',current_setting('test.exit'),'start','08:00','end','09:00','weekdays',jsonb_build_array(1))))$q$,'Fenêtres consécutives autorisées');
select is((select count(*) from public.historique_affectations((select id from public.students where school_reference='IMPORT-A'),0)),1::bigint,'Historique du changement de classe conservé');
select lives_ok($q$select public.creer_exception(null,'2026-12-25','HOLIDAY')$q$,'Exception école entière');
select lives_ok($q$select public.configurer_plafond_notifications(4)$q$,'Plafond configurable');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000012','role','authenticated','session_id','00000000-0000-4000-8000-000000000012')::text,true);
select throws_ok($q$select public.modifier_eleve(null,'Nom valide',current_setting('test.newclass')::uuid)$q$,'42501','Action réservée au responsable','Agent ne modifie pas les élèves');
select throws_ok($q$select public.creer_point_controle('Interdit','ENTRY')$q$,'42501','Action réservée au responsable','Agent ne gère pas les points');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000011','role','authenticated','session_id','00000000-0000-4000-8000-000000000011')::text,true);
select is(public.desactiver_eleve((select id from public.students where school_reference='IMPORT-A')),true,'Désactivation autorisée');
select is((select active from public.students where school_reference='IMPORT-A'),false,'Dossier conservé inactif');
select is(public.desactiver_eleve((select id from public.students where school_reference='IMPORT-A')),false,'Désactivation idempotente');
select is(public.desactiver_agent('00000000-0000-4000-8000-000000000012'),true,'Responsable désactive agent');
reset role;
select * from finish();rollback;
