// S7 indépendant de la caméra, des badges, des terminaux et du fournisseur IA.
// Sans --write : diagnostic HTTP sans mutation métier (session temporaire).
// Avec --write : crée une classe fictive sur une pile jetable uniquement.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {request,login,rpc,profil,demo} from './lib/http-local.mjs';

const write=process.argv.includes('--write');
assert(process.argv.slice(2).every(a=>a==='--write'),'Argument inconnu');
if(write){
  assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Confirmer une base de test jetable');
  assert.equal(process.env.PASSAGE_TEST_NO_API_KEY,'1','Confirmer que le runtime Edge ne possède aucune clé OpenAI');
}
const sessions=[];
async function connexion(email,id,role){
  const token=await login(email);
  sessions.push(token);
  assert.equal((await profil(token,id,role)).school_id,demo.school);
  return token;
}
const summaryPath='/functions/v1/generer_synthese';
const select=(token,path)=>request('/rest/v1/'+path,{token}).then(r=>r.data);
const render=f=>[
  f.enrolledStudents+' élève(s) inscrit(s).',
  f.presentStudents+' élève(s) avec au moins un passage fiable.',
  f.acceptedPassages+' passage(s) fiable(s) validé(s).',
  f.lateEntries+' entrée(s) tardive(s).',
  f.outsideExits+' sortie(s) hors fenêtre.',
  f.openAnomalies+' anomalie(s) ouverte(s).',
].join(' ');
try{
  await request('/auth/v1/health');
  const manager=await connexion('responsable@demo.passage.test',demo.manager,'MANAGER');
  // Un POST authentifié invalide doit atteindre la validation métier, sans réservation IA.
  let probe;
  for(let i=0;i<15;i++){
    probe=await request(summaryPath,{token:manager,body:{},allowError:true});
    if(![502,503,504].includes(probe.status))break;
    if(i<14)await new Promise(resolve=>setTimeout(resolve,2000));
  }
  console.log('Diagnostic Edge generer_synthese : HTTP '+probe.status+' (400 attendu)');
  assert.equal(probe.status,400,'Fonction Edge indisponible ou contrat HTTP incorrect');
  assert.equal(probe.data?.erreur,'Classe ou date invalide','Le worker doit exécuter sa validation métier');
  if(write){
    const school=await select(manager,'schools?select=timezone&id=eq.'+demo.school);
    assert.equal(school.length,1);
    const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:school[0].timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const day=today(),run=randomUUID();
    const cls=await rpc(manager,'creer_classe',{p_nom:'S7 recette '+run});
    async function addStudent(n){
      return rpc(manager,'creer_eleve',{p_reference:'S7-'+run+'-'+n,p_nom:'Élève fictif S7 '+n,p_classe:cls});
    }
    await addStudent(1);await addStudent(2);
    async function expected(count){
      assert.equal(today(),day,'Changement de journée : relancer la recette sur un seul jour scolaire');
      const students=await select(manager,'students?select=id&class_id=eq.'+cls+'&active=eq.true');
      assert.equal(students.length,count);
      const ids=students.map(s=>s.id).join(',');
      const passages=await select(manager,'passages?select=id&student_id=in.('+ids+')&limit=1');
      const anomalies=await select(manager,'anomalies?select=id&student_id=in.('+ids+')&limit=1');
      assert.deepEqual(passages,[],'La classe de recette ne doit avoir aucun passage');
      assert.deepEqual(anomalies,[],'La classe de recette ne doit avoir aucune anomalie');
      return {enrolledStudents:students.length,presentStudents:0,acceptedPassages:0,lateEntries:0,outsideExits:0,openAnomalies:0};
    }
    const body={classId:cls,day};
    const agent=await connexion('agent@demo.passage.test',demo.agent,'AGENT');
    const parent=await connexion('parent.a@demo.passage.test',demo.parentA,'PARENT');
    for(const token of [agent,parent]){
      const forbidden=await request(summaryPath,{token,body,allowError:true});
      assert.equal(forbidden.status,403,'La génération est réservée au responsable');
    }
    const denied=await request(summaryPath,{token:manager,body:{...body,schoolId:randomUUID()},allowError:true});
    assert.equal(denied.status,403,'Le responsable ne peut pas choisir un autre établissement');
    async function verify(facts,cached){
      const result=await request(summaryPath,{token:manager,body});
      assert.equal(result.status,200);
      assert.equal(result.data.source,'TEMPLATE');
      assert.equal(result.data.fallback_reason,'NO_API_KEY');
      assert.equal(result.data.cached,cached);
      assert.deepEqual(result.data.facts,facts);
      assert.equal(result.data.text,render(facts),'Le texte doit reprendre exactement les six chiffres attendus');
      return result.data;
    }
    const firstFacts=await expected(2);
    const first=await verify(firstFacts,false);
    assert.deepEqual(await verify(firstFacts,true),{...first,cached:true});
    await addStudent(3);
    const updatedFacts=await expected(3);
    await verify(updatedFacts,false);
    await verify(updatedFacts,true);
    const rows=await select(manager,'daily_summaries?select=id,facts,text,source,fallback_reason,request_hash&class_id=eq.'+cls+'&day=eq.'+day);
    assert.equal(rows.length,2,'Deux jeux de faits, deux synthèses ; aucun doublon de cache');
    for(const facts of [firstFacts,updatedFacts]){
      const row=rows.find(r=>r.facts?.enrolledStudents===facts.enrolledStudents);
      assert(row,'Synthèse attendue absente de la base');
      assert.deepEqual(row.facts,facts);
      assert.equal(row.text,render(facts));
      assert.equal(row.source,'TEMPLATE');
      assert.equal(row.fallback_reason,'NO_API_KEY');
      assert.match(row.request_hash,/^[a-f0-9]{64}$/);
      assert.deepEqual(await select(manager,'ai_call_logs?select=id&request_hash=eq.'+row.request_hash),[],'Aucun appel modèle pour un repli sans clé');
    }
    console.log('OK S7 HTTP : 2 puis 3 élèves, chiffres comparés aux données lues, texte exact, cache, persistance, aucun appel IA et accès interdits.');
    console.log('Limite : cette classe fictive sans passages ne remplace ni les tests SQL avec événements, ni la démonstration depuis le navigateur.');
  }else{
    console.log('OK diagnostic : le worker de synthèse répond ; aucune génération ni mutation métier effectuée.');
  }
}finally{
  for(const token of sessions)await request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true}).catch(()=>{});
}
