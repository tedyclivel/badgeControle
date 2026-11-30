begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(3);

select ok(public.detecter_passages_manquants('2026-11-27 16:20:00+01') >= 7, 'Les fenêtres closes et le rattrapage créent des anomalies');
select is((select count(*) from public.anomalies where type = 'MISSING' and day='2026-11-27'), 8::bigint, 'Huit fenêtres réellement manquantes sans doublon de la fixture');
select is(public.detecter_passages_manquants('2026-11-27 16:20:00+01'), 0, 'Une seconde détection ne crée pas de doublon');

select * from finish();
rollback;
