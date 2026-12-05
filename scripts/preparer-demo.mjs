// Préparation explicite de la seule pile Docker locale badgeControle.
// Aucun endpoint de démonstration, aucun mot de passe/PIN de production.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const db='supabase_db_badgeControle';
const school='00000000-0000-4000-8000-000000000001';
const manager='00000000-0000-4000-8000-000000000011';
const agent='00000000-0000-4000-8000-000000000012';
const device='00000000-0000-4000-8000-000000000501';
const installation='00000000-0000-4000-8000-000000000591';
const sid=randomUUID();
const portraits=JSON.parse(readFileSync(new URL('./fixtures/portraits-demo.json',import.meta.url),'utf8'));
assert(portraits.length===3&&portraits.every(p=>/^[A-Za-z0-9+/]+={0,2}$/.test(p)));
function query(sql){
 const r=spawnSync('docker',['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],{input:sql,encoding:'utf8',maxBuffer:2*1024*1024});
 if(r.error||r.status!==0)throw Error('Préparation locale impossible. Vérifiez que Supabase est démarré et les migrations appliquées. '+(r.stderr??'').slice(0,1200));
 return r.stdout.trim();
}
const fixtureIds=[...Array.from({length:5},(_,i)=>111+i),...Array.from({length:70},(_,i)=>1001+i)].map(n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid").join(',');
const sql=`
begin;
do $check$
begin
 if not exists(select 1 from public.schools where id='${school}') then
   raise exception 'Établissement de démonstration absent. Le seed local initial n’a pas été chargé.';
 end if;
 if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id='${manager}' and u.email='responsable@demo.passage.test' and p.school_id='${school}' and p.role='MANAGER' and p.active) then
   raise exception 'Compte responsable de démonstration absent, désactivé ou modifié.';
 end if;
 if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id='${agent}' and u.email='agent@demo.passage.test' and p.school_id='${school}' and p.role='AGENT' and p.active) then
   raise exception 'Compte agent de démonstration absent, désactivé ou modifié.';
 end if;
 if exists(select 1 from public.students where id in (${fixtureIds}) and school_id<>'${school}') then
   raise exception 'Collision d’identifiant avec un autre établissement. Aucune donnée changée.';
 end if;
end;
$check$;
-- Même RPC de génération que le responsable, session locale éphémère.
insert into auth.sessions(id,user_id,created_at,updated_at) values('${sid}','${manager}',now(),now());
set local request.jwt.claim.sub='${manager}';
set local request.jwt.claims='{"sub":"${manager}","role":"authenticated","session_id":"${sid}"}';
-- Rattrapage additif des anciens seeds à cinq élèves. Ne jamais réinitialiser
-- la base, déplacer un élève existant, ni réactiver un dossier désactivé.
insert into public.classes(id,school_id,name)
select ('00000000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid,'${school}',libelle
from unnest(array['6e A','5e A','4e A','3e A','2nde A','1re A','Tle A']) with ordinality as x(libelle,n)
on conflict do nothing;
insert into public.students(id,school_id,class_id,full_name,created_at)
select ('00000000-0000-4000-8000-'||lpad((1000+(n-1)*10+numero)::text,12,'0'))::uuid,
 '${school}',c.id,'Élève démo '||libelle||' '||lpad(numero::text,2,'0'),now()
from unnest(array['6e A','5e A','4e A','3e A','2nde A','1re A','Tle A']) with ordinality as x(libelle,n)
cross join generate_series(1,10) numero
join public.classes c on c.school_id='${school}' and c.name=libelle
on conflict(id) do nothing;
insert into public.students(id,school_id,class_id,full_name,created_at)
select ('00000000-0000-4000-8000-'||lpad((110+n)::text,12,'0'))::uuid,'${school}',c.id,'Élève '||nom,now()
from unnest(array['Alpha','Bravo','Charlie','Delta','Echo']) with ordinality as x(nom,n)
join public.classes c on c.school_id='${school}' and c.name='6e A'
on conflict(id) do nothing;
-- Les anciens points de contrôle et l'appareil sont complétés si absents.
insert into public.checkpoints(id,school_id,label,type)
values ('00000000-0000-4000-8000-000000000201','${school}','Portail principal','ENTRY'),
 ('00000000-0000-4000-8000-000000000202','${school}','Portail de sortie','EXIT')
on conflict do nothing;
insert into public.devices(id,school_id,agent_id,label)
values ('${device}','${school}','${agent}','Terminal portail principal')
on conflict do nothing;
-- Appareil logique de démo, autorisé uniquement dans cette base.
update public.devices set installation_id='${installation}',approval_pending=false,active=true
 where id='${device}' and school_id='${school}' and agent_id='${agent}';
-- Portraits dessinés, exclusivement fictifs. Ne pas écraser les portraits ajoutés par le testeur.
insert into public.student_control_photos(student_id,school_id,jpeg)
select s.id,s.school_id,decode((array[${portraits.map(p=>"'"+p+"'").join(',')}])[1+((row_number() over(order by s.id)-1)%3)::int],'base64')
from public.students s where s.school_id='${school}' and s.id in (${fixtureIds})
on conflict(student_id) do nothing;
-- Le modèle de classe est prêt pour les nouvelles inscriptions.
insert into public.class_schedule_templates(class_id,school_id,windows)
select c.id,c.school_id,'[{"pointId":"00000000-0000-4000-8000-000000000201","start":"07:00","end":"07:45","weekdays":[1,2,3,4,5]},{"pointId":"00000000-0000-4000-8000-000000000202","start":"15:30","end":"16:15","weekdays":[1,2,3,4,5]}]'::jsonb
from public.classes c where c.school_id='${school}' and c.name in ('6e A','5e A','4e A','3e A','2nde A','1re A','Tle A')
on conflict(class_id) do nothing;
-- Complète le créneau de sortie du seed étendu, sans modifier les étapes existantes.
insert into public.time_windows(school_id,itinerary_id,checkpoint_id,position,starts_at,ends_at,weekdays)
select i.school_id,i.id,'00000000-0000-4000-8000-000000000202',2,'15:30','16:15',array[1,2,3,4,5]::smallint[]
from public.itineraries i where i.school_id='${school}' and i.id in (select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid from generate_series(2001,2070) n)
and i.active and not exists(select 1 from public.time_windows w where w.itinerary_id=i.id and w.position=2)
on conflict(itinerary_id,position) do nothing;
-- Crée uniquement les itinéraires manquants. Les itinéraires personnels
-- et les versions historiques existantes restent intacts.
do $planning$
declare st record;
begin
 for st in select s.id from public.students s where s.school_id='${school}' and s.active and s.id in (${fixtureIds})
 and not exists(select 1 from public.itineraries i where i.student_id=s.id and i.active and coalesce(i.valid_until,'infinity'::date)>=current_date)
 loop perform public.appliquer_modele_classe(st.id);end loop;
end;
$planning$;
set local role authenticated;
select coalesce(jsonb_agg(jsonb_build_object('eleve',s.full_name,'classe',c.name,'pin',g.activation_pin,'expiration',g.expires_at) order by s.id),'[]'::jsonb)
from public.generer_activations_badges(array(select s.id from public.students s where s.school_id='${school}' and s.active and s.id in (${fixtureIds}) and not exists(select 1 from public.badges b where b.student_id=s.id and b.status in ('SUSPENDED','LOST')) order by s.id),false) g
join public.students s on s.id=g.student_id join public.classes c on c.id=s.class_id;
reset role;
delete from auth.sessions where id='${sid}';
commit;
`;
const result=JSON.parse(query(sql));
assert(result.length>0&&result.length<=75&&result.every(r=>/^\d{12}$/.test(r.pin)),'PIN de démonstration attendus');
assert.equal(new Set(result.map(r=>r.pin)).size,result.length);
if(result.length<75)console.warn((75-result.length)+' dossier(s) de démonstration désactivé(s) ou badge(s) suspendu(s)/perdu(s) : laissés en l’état.');
mkdirSync('supabase/.temp',{recursive:true});
const csv=resolve('supabase/.temp/demo-pins.csv');
const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
writeFileSync(csv,'eleve;classe;pin;expiration\n'+result.map(r=>[r.eleve,r.classe,r.pin,r.expiration].map(quote).join(';')).join('\n')+'\n',{mode:0o600});
const env='apps/web/.env.local';
let config=existsSync(env)?readFileSync(env,'utf8'):'';
if(!/^VITE_SUPABASE_URL=.+$/m.test(config)||!/^VITE_SUPABASE_PUBLISHABLE_KEY=.+$/m.test(config)){
 const cli=process.platform==='win32'?'npx.cmd':'npx';
 const status=spawnSync(cli,['--no-install','supabase','status','-o','json'],{encoding:'utf8',shell:process.platform==='win32'});
 if(status.error||status.status!==0)throw Error('Impossible de lire la configuration publique locale.');
 const values=JSON.parse(status.stdout),url=new URL(values.API_URL),key=values.PUBLISHABLE_KEY||values.ANON_KEY;
 assert(['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&typeof key==='string'&&key.length>0,'Configuration locale attendue');
 config=config.replace(/^VITE_SUPABASE_(URL|PUBLISHABLE_KEY)=.*(?:\r?\n|$)/gm,'');
 config+='\nVITE_SUPABASE_URL='+url.href.replace(/\/$/,'')+'\nVITE_SUPABASE_PUBLISHABLE_KEY='+key+'\n';
}
config=config.replace(/^VITE_PASSAGE_DEMO_READY=.*(?:\r?\n|$)/gm,'');
writeFileSync(env,config.replace(/\s*$/,'')+'\nVITE_PASSAGE_DEMO_READY=1\n',{mode:0o600});
console.log('Démonstration prête : '+result.length+' PIN temporaires, portraits, horaires et appareil local.');
console.log('PIN (24 h, usage unique) : '+csv);
console.log('Relancer cette commande invalide les anciennes activations et sessions des élèves fictifs. Redémarrer Vite après la première préparation.');
