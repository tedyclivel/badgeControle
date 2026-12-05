// Course réelle entre un jour férié et le remplacement d'un itinéraire.
// Deux connexions PostgreSQL indépendantes reproduisent l'ordre de verrous
// planning -> jour contre jour -> notification -> planning.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Recette réservée à la base CI jetable');
const container=process.env.PASSAGE_DB_CONTAINER||'supabase_db_badgeControle';
const school='00000000-0000-4000-8000-000000000001';
const manager='00000000-0000-4000-8000-000000000011';
const classId='00000000-0000-4000-8000-000000000101';
const checkpoint='00000000-0000-4000-8000-000000000201';
const suffix=randomUUID();
const reference='RACE-'+suffix;
const anomalyId=randomUUID();
const dedup='race-holiday-replacement-'+suffix;
const jsonWindows=JSON.stringify([{pointId:checkpoint,start:'07:00',end:'07:45',weekdays:[1,2,3,4,5,6,7]}]);
const args=['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'];

function syncSql(sql){
  const r=spawnSync('docker',args,{input:sql,encoding:'utf8',timeout:20000});
  if(r.error)throw r.error;
  if(r.status!==0)throw new Error('SQL setup failed: '+(r.stderr||r.stdout));
  return r.stdout.trim();
}
function startSql(sql,marker='READY'){
  const child=spawn('docker',args,{stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='',readyResolve,readyReject,settled=false;
  let timer;
  const ready=new Promise((resolve,reject)=>{
    readyResolve=resolve;readyReject=reject;
    timer=setTimeout(()=>{if(!settled){settled=true;reject(new Error('PostgreSQL session did not reach READY'));}},10000);
  });
  const done=new Promise(resolve=>{
    child.stdout.on('data',chunk=>{
      stdout+=chunk.toString();
      if(!settled&&stdout.split(/\r?\n/).includes(marker)){
        settled=true;clearTimeout(timer);readyResolve();
      }
    });
    child.stderr.on('data',chunk=>{stderr+=chunk.toString()});
    child.on('error',error=>{
      if(!settled){settled=true;clearTimeout(timer);readyReject(error)}
    });
    child.on('close',code=>{
      if(!settled){settled=true;clearTimeout(timer);readyReject(new Error('PostgreSQL session exited before READY: '+stderr+' '+stdout))}
      resolve({code,stdout,stderr});
    });
  });
  child.stdin.write(sql.endsWith('\n')?sql:sql+'\n');
  return {child,ready,done,send:next=>child.stdin.end(next.endsWith('\n')?next:next+'\n')};
}
const claims=`select set_config('request.jwt.claim.sub','${manager}',true);
select set_config('request.jwt.claims',jsonb_build_object('sub','${manager}','role','authenticated','session_id','${manager}')::text,true);`;

let student='';
let replacementSession;
let holidaySession;
let readerSession;
let writerSession;
const day=syncSql(`select to_char((clock_timestamp() at time zone timezone)::date,'YYYY-MM-DD') from public.schools where id='${school}';`);
assert.match(day,/^\d{4}-\d{2}-\d{2}$/,'School local date fixture missing');
try{
  syncSql(`insert into auth.sessions(id,user_id,created_at,updated_at)
select id,id,now(),now() from auth.users where id='${manager}' on conflict(id) do nothing;`);

  const created=syncSql(`begin;
set local role authenticated;
${claims}
select 'STUDENT='||public.creer_eleve('${reference}','Élève test concurrence','${classId}');
commit;`);
  const match=created.match(/STUDENT=([0-9a-f-]{36})/i);
  assert.ok(match,'Could not create the concurrency fixture student: '+created);
  student=match[1];

  syncSql(`insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('${anomalyId}','${school}','${student}','${day}'::date,'MISSING','${dedup}');`);

  // Deux sessions indépendantes prennent chacune le premier verrou du
  // scénario. On attend les deux marqueurs avant de lancer les RPC métier :
  // l'interblocage éventuel ne dépend donc pas du timing du runner CI.
  replacementSession=startSql(`begin;
set local statement_timeout='12000ms';
set local deadlock_timeout='200ms';
${claims}
select 1 from public.students where id='${student}' and school_id='${school}' for update;
select pg_advisory_xact_lock(hashtextextended('itinerary:${school}:${student}',0));
select 'PLANNING_LOCK_READY';`,'PLANNING_LOCK_READY');
  await replacementSession.ready;

  holidaySession=startSql(`begin;
set local statement_timeout='12000ms';
set local deadlock_timeout='200ms';
${claims}
select pg_advisory_xact_lock(hashtextextended('school:${school}:${day}',0));
select 'HOLIDAY_LOCK_READY';`,'HOLIDAY_LOCK_READY');
  await holidaySession.ready;

  // La transaction jour férié possède déjà le verrou exclusif établissement/jour.
  // Le remplacement possède déjà la ligne élève et le planning exclusif.
  // L'ancien ordre de notification créait alors un cycle de verrous.
  holidaySession.send(`set local role authenticated;
select public.creer_exception(null,'${day}'::date,'HOLIDAY','Concurrency lock-order regression');
commit;
select 'HOLIDAY_DONE';`);
  replacementSession.send(`set local role authenticated;
select public.remplacer_itineraires_lot(
  array['${student}'::uuid],
  '${day}'::date,
  null,
  '${jsonWindows.replace(/'/g,"''")}'::jsonb
);
commit;
select 'REPLACE_DONE';`);

  const [holidayResult,replacementResult]=await Promise.all([holidaySession.done,replacementSession.done]);
  assert.equal(holidayResult.code,0,'Holiday transaction failed: '+holidayResult.stderr+' '+holidayResult.stdout);
  assert.equal(replacementResult.code,0,'Replacement transaction failed: '+replacementResult.stderr+' '+replacementResult.stdout);
  assert.match(holidayResult.stdout,/HOLIDAY_DONE/,'Holiday transaction did not commit');
  assert.match(replacementResult.stdout,/REPLACE_DONE/,'Replacement transaction did not commit');

  const verified=syncSql(`select 'ANOMALY='||status from public.anomalies where id='${anomalyId}';
select 'ACTIVE_ROUTES='||count(*) from public.itineraries
 where school_id='${school}' and student_id='${student}' and active
   and valid_from<='${day}'::date and (valid_until is null or valid_until>='${day}'::date);`);
  assert.match(verified,/ANOMALY=RESOLVED/,'Holiday did not resolve the planning anomaly: '+verified);
  assert.match(verified,/ACTIVE_ROUTES=1/,'Replacement did not leave exactly one current route: '+verified);
  console.log('OK concurrence itinéraires : deux sessions PostgreSQL ; jour férié et remplacement simultanés terminés sans interblocage.');

  // Un lecteur détient le planning partagé ; un vrai RPC d'écriture prend
  // la ligne élève puis attend le planning. L'insertion d'une anomalie doit
  // rester possible (FK KEY SHARE sur students) avant de libérer le planning.
  const secondAnomaly=randomUUID(),application='passage-race-'+suffix;
  readerSession=startSql(`begin;
set local statement_timeout='12000ms';
set local deadlock_timeout='200ms';
select pg_advisory_xact_lock_shared(hashtextextended('itinerary:${school}:${student}',0));
select 'READER_READY';`,'READER_READY');
  await readerSession.ready;
  writerSession=startSql(`begin;
set local statement_timeout='12000ms';
set local deadlock_timeout='200ms';
set local application_name='${application}';
${claims}
select 'WRITER_READY';`,'WRITER_READY');
  await writerSession.ready;
  writerSession.send(`set local role authenticated;
select public.remplacer_itineraires_lot(array['${student}'::uuid],'${day}'::date,null,'${jsonWindows.replace(/'/g,"''")}'::jsonb);
commit;
select 'WRITER_DONE';`);
  let waiting=false;
  for(let i=0;i<40;i++){
    waiting=syncSql(`select exists(select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid
      where a.application_name='${application}' and l.locktype='advisory' and not l.granted);`)==='t';
    if(waiting)break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(waiting,'Le RPC doit attendre le planning partagé détenu par le lecteur');
  readerSession.send(`insert into public.anomalies(id,school_id,student_id,day,type,dedup_key)
values('${secondAnomaly}','${school}','${student}','${day}'::date+1,'MISSING','race-fk-${suffix}');
commit;
select 'READER_DONE';`);
  const [reader,writer]=await Promise.all([readerSession.done,writerSession.done]);
  assert.equal(reader.code,0,'Insertion FK bloquée par le RPC : '+reader.stderr);
  assert.equal(writer.code,0,'Remplacement concurrent en échec : '+writer.stderr);
  assert.match(reader.stdout,/READER_DONE/);
  assert.match(writer.stdout,/WRITER_DONE/);
  assert.equal(syncSql(`select count(*) from public.anomalies where id='${secondAnomaly}';`),'1');
  console.log('OK concurrence : insertion d’anomalie sous verrou partagé et remplacement concurrent, FK compatible sans interblocage.');
}finally{
  for(const session of [holidaySession,replacementSession,readerSession,writerSession]){
    if(session?.child.exitCode===null && session.child.signalCode===null) session.child.kill('SIGTERM');
  }
}
