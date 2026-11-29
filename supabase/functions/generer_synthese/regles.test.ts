import { assertEquals,assertNotEquals } from 'jsr:@std/assert@1';
import { empreinteSynthese,lireChoix,lireDemande,lireFaits,METRIQUES } from './regles.ts';
import { choisirFormulations } from './service.ts';
const facts={enrolledStudents:15,presentStudents:14,acceptedPassages:15,lateEntries:1,outsideExits:1,openAnomalies:6};
const sortie={phrases:METRIQUES.map(fact=>({fact,formulation:'DIRECT'}))};
Deno.test('faits et sortie stricts',()=>{
  assertEquals(lireFaits(facts),facts);
  assertEquals(lireFaits({...facts,presentStudents:16}),null);
  assertEquals(lireChoix(sortie)?.length,6);
  assertEquals(lireChoix({...sortie,texte:'99 élèves'}),null);
  assertEquals(lireChoix({phrases:sortie.phrases.map(x=>({...x,fact:'presentStudents'}))}),null);
  assertEquals(lireDemande({classId:'00000000-0000-4000-8000-000000000101',day:'2026-02-30'}),null);
});
Deno.test('cache sensible aux faits',async()=>{
  const a=await empreinteSynthese(facts);
  assertEquals(a,await empreinteSynthese(facts));
  assertNotEquals(a,await empreinteSynthese({...facts,acceptedPassages:16}));
});
Deno.test('sortie invalide : une seule nouvelle tentative, journal des deux',async()=>{
  let calls=0;const states:string[]=[];
  const r=await choisirFormulations(facts,{appeler:()=>Promise.resolve({sortie:++calls===1?{texte:'99'}:sortie,input:30,output:10,usageEstime:false})},
    {commencer:a=>Promise.resolve(String(a)),terminer:(_id,r)=>{states.push(r.status);return Promise.resolve();}},{input:1,output:2});
  assertEquals(calls,2);assertEquals(r.choices?.length,6);assertEquals(states,['INVALID_OUTPUT','VALID']);
});
Deno.test('deux sorties invalides ou panne : repli',async()=>{
  let calls=0;
  const j={commencer:(a:1|2)=>Promise.resolve(String(a)),terminer:()=>Promise.resolve()};
  const r=await choisirFormulations(facts,{appeler:()=>{calls++;return Promise.resolve({sortie:null,input:10,output:10,usageEstime:false});}},j,{input:1,output:2});
  assertEquals(calls,2);assertEquals(r,{choices:null,reason:'INVALID_OUTPUT_AFTER_RETRY'});
  const e=await choisirFormulations(facts,{appeler:()=>Promise.reject(new Error('panne'))},j,{input:1,output:2});
  assertEquals(e,{choices:null,reason:'PROVIDER_ERROR'});
});
Deno.test('aucun appel sans journal préalable',async()=>{
  let calls=0;
  const r=await choisirFormulations(facts,{appeler:()=>{calls++;return Promise.reject(new Error('interdit'));}},
    {commencer:()=>Promise.reject(new Error('panne journal')),terminer:()=>Promise.resolve()},{input:1,output:2});
  assertEquals(calls,0);assertEquals(r.reason,'JOURNAL_UNAVAILABLE');
});

Deno.test('dépassement de consommation : journal réel et aucun réessai',async()=>{
  let calls=0;const states:string[]=[];const costs:number[]=[];
  const r=await choisirFormulations(facts,{appeler:()=>{calls++;return Promise.resolve({sortie,input:8193,output:10,usageEstime:false});}},
    {commencer:a=>Promise.resolve(String(a)),terminer:(_id,r)=>{states.push(r.status);costs.push(r.cost);return Promise.resolve();}},{input:1,output:2});
  assertEquals(calls,1);assertEquals(r,{choices:null,reason:'USAGE_LIMIT_EXCEEDED'});
  assertEquals(states,['USAGE_LIMIT_EXCEEDED']);assertEquals(costs,[0.008213]);
});
Deno.test('journal de résultat indisponible : aucun réessai payant',async()=>{
  let calls=0;
  const r=await choisirFormulations(facts,{appeler:()=>{calls++;return Promise.resolve({sortie:null,input:10,output:10,usageEstime:false});}},
    {commencer:a=>Promise.resolve(String(a)),terminer:()=>Promise.reject(new Error('journal indisponible'))},{input:1,output:2});
  assertEquals(calls,1);assertEquals(r.reason,'JOURNAL_UNAVAILABLE');
});
