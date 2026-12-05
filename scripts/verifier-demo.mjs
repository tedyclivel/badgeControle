// Recette locale uniquement : pas d'impression du PIN ou du jeton.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const csv=readFileSync('supabase/.temp/demo-pins.csv','utf8').trim().split('\n');
assert.equal(csv.length,76);
const pins=csv.slice(1).map(line=>line.match(/;"(\d{12})";"/)?.[1]);
assert(pins.every(Boolean));assert.equal(new Set(pins).size,75);
const sql=[
'begin;',
"select count(*) from public.student_badge_activations where used_at is null and revoked_at is null and expires_at>now() and token_hash in (select encode(extensions.digest('passage-pin-v2:'||pin,'sha256'),'hex') from unnest(array["+pins.map(p=>"'"+p+"'").join(',')+"]) pin);",
"select count(*) from public.student_control_photos where school_id='00000000-0000-4000-8000-000000000001';",
"select count(*) from public.class_schedule_templates where school_id='00000000-0000-4000-8000-000000000001';",
"select count(*) from public.time_windows where school_id='00000000-0000-4000-8000-000000000001';",
"select count(*) from public.devices where installation_id='00000000-0000-4000-8000-000000000591' and active and not approval_pending;",
"select (public.activer_acces_eleve('"+pins[0]+"')->>'sessionToken') is not null;",
"select public.activer_acces_eleve('"+pins[0]+"') is null;",
'rollback;'].join('\n');
const q=spawnSync('docker',['exec','-i','supabase_db_badgeControle','psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{encoding:'utf8',input:sql});
if(q.status!==0)throw Error('Recette des fixtures impossible.');
assert.deepEqual(q.stdout.trim().split(/\r?\n/),['75','75','7','150','1','t','t']);
console.log('OK : 75 activations, 75 portraits, 7 modèles, 150 fenêtres, appareil autorisé, PIN à usage unique.');
