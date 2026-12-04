// Recette HTTP locale seulement. Modifie les données fictives ; ne jamais
// l'exécuter sur une base réelle. Sans flag --template, aucun appel IA.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {profil,demo,testJpeg} from './lib/http-local.mjs';
const root=(process.env.SUPABASE_URL??process.env.VITE_SUPABASE_URL??'').replace(/\/$/,'');
assert(root,'Définir SUPABASE_URL explicitement');
assert(['127.0.0.1','localhost','[::1]'].includes(new URL(root).hostname),'Exécution locale uniquement');
const apiKey=process.env.SUPABASE_PUBLISHABLE_KEY??process.env.VITE_SUPABASE_PUBLISHABLE_KEY??process.env.SUPABASE_ANON_KEY;
assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Confirmer une base fictive : PASSAGE_TEST_WRITE=1');
assert(apiKey,'Définir SUPABASE_PUBLISHABLE_KEY avec la clé publique locale');
const template=process.argv.includes('--template');
async function request(path,{token,body,method=body===undefined?'GET':'POST',allowError=false}={}){
  const res=await fetch(root+path,{method,headers:{apikey:apiKey,...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let data=null;try{data=await res.json();}catch{/* logout peut être vide */}
  if(!res.ok&&!allowError)throw Error(path.split('?')[0]+' : HTTP '+res.status);
  return {data,status:res.status,ok:res.ok};
}
async function login(email){
  const {data}=await request('/auth/v1/token?grant_type=password',{body:{email,password:'Passage2026!'}});
  assert(data?.access_token,'Session de démonstration absente');
  return data.access_token;
}
const rpc=(token,name,body)=>request('/rest/v1/rpc/'+name,{token,body}).then(r=>r.data);
const edge=(token,name,body)=>request('/functions/v1/'+name,{token,body}).then(r=>r.data);
const manager=await login('responsable@demo.passage.test');
const agent=await login('agent@demo.passage.test');
const parent=await login('parent.a@demo.passage.test');
assert.equal((await profil(manager,demo.manager,'MANAGER')).school_id,demo.school);
assert.equal((await profil(agent,demo.agent,'AGENT')).school_id,demo.school);
const device='00000000-0000-4000-8000-000000000501',point='00000000-0000-4000-8000-000000000201';
const prep=await edge(agent,'preparer_terminal',{deviceId:device,clockTime:new Date(Date.now()+7200000).toISOString()});
assert(prep.revocationsComplete&&prep.publicKey&&!prep.publicKey.d,'Préparation publique complète');
assert(Math.abs(prep.clock.decalageHorlogeSecondes-7200)<=3,'Écart mesuré proche de +2 h');
const {data:badges}=await request('/rest/v1/badges?select=id,student_id&status=eq.ACTIVE&limit=20&order=id',{token:manager});
assert.equal(badges.length,20);
// Préparer des JPEG artificiels pour le transport et l'attestation HTTP, pas pour un contrôle humain.
const photos=new Map();
for(const b of badges)photos.set(b.id,await rpc(manager,'enregistrer_photo_controle',{p_student:b.student_id,p_jpeg_base64:testJpeg}));
const agentPhotos=await rpc(agent,'lire_photos_controle',{p_device:device,p_after:null,p_limit:25});
assert(badges.every(b=>agentPhotos.some(p=>p.badge_id===b.id&&p.photo_version===photos.get(b.id))));
const events=[];
const qrBatch=await Promise.all(badges.map(async b=>({b,qr:await edge(manager,'generer_codes_qr',{identifiantBadge:b.id,quantite:3})})))
for(const {b,qr} of qrBatch){
  const instant=Date.parse(qr.heureServeur);
  const code=qr.codes.find(c=>c.etat==='PREPARE'&&Date.parse(c.valable_depuis)<=instant&&instant<Date.parse(c.valable_jusqu_a));
  assert(code,'Aucun QR courant dans le lot de trois fenêtres');
  const d=code.donnees_signees;
  assert(instant>=Date.parse(d.valableDepuis)&&instant<Date.parse(d.valableJusqua),'QR expiré pendant la préparation');
  events.push({identifiantEvenementLocal:randomUUID(),identifiantCodeQr:d.identifiantCodeQr,identifiantBadge:d.identifiantBadge,
    identifiantEcole:d.identifiantEcole,identifiantAppareil:device,identifiantPointControle:point,
    heureLocale:new Date(instant+7200000).toISOString(),decalageHorlogeSecondes:prep.clock.decalageHorlogeSecondes,
    identifiantReferenceHorloge:prep.clock.identifiantReferenceHorloge,donneesSignees:d,signatureBase64:code.signature_base64,identiteConfirmee:true,methodeVerification:'PHOTO',versionPhoto:photos.get(b.id)});
}
const before=await edge(agent,'synchroniser_passages',{evenements:[{...events[0],identifiantEvenementLocal:randomUUID(),identiteConfirmee:false}]});
assert.equal(before.resultats[0].resultat,'IDENTITY_MISMATCH');
const premature={...events[1],identifiantEvenementLocal:randomUUID(),identiteConfirmee:undefined,versionPhoto:undefined,methodeVerification:undefined,rejeuLocal:true};
const prematureResult=await edge(agent,'synchroniser_passages',{evenements:[premature]});
assert.equal(prematureResult.resultats[0].resultat,'REPLAY_NOT_CONFIRMED');
const first=await edge(agent,'synchroniser_passages',{evenements:events.slice(0,10)});
assert(first.resultats.every(x=>x.resultat==='ACCEPTED'),'Premier lot');
const retry=await edge(agent,'synchroniser_passages',{evenements:events});
assert.equal(retry.resultats.filter(x=>x.resultat==='ACCEPTED').length,10);
assert.equal(retry.resultats.filter(x=>x.resultat==='ALREADY_SYNCED').length,10);
const ids=events.map(e=>e.identifiantEvenementLocal).join(',');
const {data:rows}=await request('/rest/v1/passages?select=id,clock_status,validation_status&local_event_id=in.('+ids+')',{token:manager});
assert.equal(rows.length,20);assert(rows.every(r=>r.clock_status==='CORRECTED'&&r.validation_status==='ACCEPTED'));
console.log('OK S1/S2/S5 : vingt événements HTTP simulés, reprise et +2 h (pas de caméra ni coupure physique).');
const replay=await edge(agent,'synchroniser_passages',{evenements:[{...events[0],identifiantEvenementLocal:randomUUID()}]});
assert.equal(replay.resultats[0].resultat,'QR_ALREADY_CONSUMED');
console.log('OK refus visuel attesté AVANT consommation et rejeu APRÈS ; aucune preuve de comparaison humaine ou photo réelle.');
const replayLocal={...events[1],identifiantEvenementLocal:randomUUID(),identiteConfirmee:undefined,versionPhoto:undefined,methodeVerification:undefined,rejeuLocal:true};
for(let i=0;i<2;i++){
  const r=await edge(agent,'synchroniser_passages',{evenements:[replayLocal]});
  assert.equal(r.resultats[0].resultat,'QR_ALREADY_CONSUMED');
}
const {data:refus}=await request('/rest/v1/passages?select=id,validation_status&local_event_id=eq.'+replayLocal.identifiantEvenementLocal,{token:manager});
assert.equal(refus.length,1);assert.equal(refus[0].validation_status,'REJECTED');
const {data:duplicate}=await request('/rest/v1/anomalies?select=id,type&passage_id=eq.'+refus[0].id+'&type=eq.DUPLICATE_SCAN',{token:manager});
assert.equal(duplicate.length,1);
console.log('OK double scan local remonté : une anomalie unique, aucun passage accepté supplémentaire ; rejeu prématuré refusé.');

const other=await request('/rest/v1/students?select=id&id=eq.00000000-0000-4000-8000-000000000113',{token:parent});
assert.deepEqual(other.data,[]);
console.log('OK S6 : enfant étranger invisible.');
const results=await rpc(agent,'rechercher_eleve_controle',{p_device:device,p_query:'Alpha',p_class:null});
assert(results.some(r=>r.student_id===demo.studentA));
const manualArgs={p_local_event_id:randomUUID(),p_device:device,p_checkpoint:point,p_student:demo.studentA,p_identity_confirmed:true,p_reason:'NO_PHONE'};
assert.equal(await rpc(agent,'enregistrer_passage_manuel',manualArgs),'ACCEPTED');
assert.equal(await rpc(agent,'enregistrer_passage_manuel',manualArgs),'ALREADY_SYNCED');
console.log('OK contrôle manuel en ligne : recherche, passage et reprise sans doublon.');

const badgeSansPortrait=badges[19];
assert.equal(await rpc(manager,'supprimer_photo_controle',{p_student:badgeSansPortrait.student_id}),true);
const identityRows=await rpc(agent,'lire_identite_badge_controle',{p_device:device,p_badge:badgeSansPortrait.id});
assert.equal(identityRows.length,1);
assert.equal(identityRows[0].photo_available,false);
assert(identityRows[0].full_name);
const roster=await rpc(agent,'lire_identites_sans_portrait_controle',{p_device:device,p_after:null,p_limit:25});
assert(roster.some(x=>x.badge_id===badgeSansPortrait.id&&x.full_name===identityRows[0].full_name));
let manualQr,manualCode,manualInstant;
for(let attempt=0;attempt<15;attempt++){
  manualQr=await edge(manager,'generer_codes_qr',{identifiantBadge:badgeSansPortrait.id,quantite:3});
  manualInstant=Date.parse(manualQr.heureServeur);
  manualCode=manualQr.codes.find(c=>c.etat==='PREPARE'&&Date.parse(c.valable_depuis)<=manualInstant&&manualInstant<Date.parse(c.valable_jusqu_a));
  if(manualCode)break;
  await new Promise(resolve=>setTimeout(resolve,1000));
}
assert(manualCode,'Aucun QR courant pour le contrôle sans portrait');
const manualPayload=manualCode.donnees_signees;
const manualEvent={identifiantEvenementLocal:randomUUID(),identifiantCodeQr:manualPayload.identifiantCodeQr,identifiantBadge:manualPayload.identifiantBadge,
  identifiantEcole:manualPayload.identifiantEcole,identifiantAppareil:device,identifiantPointControle:point,
  heureLocale:new Date(manualInstant+7200000).toISOString(),decalageHorlogeSecondes:prep.clock.decalageHorlogeSecondes,
  identifiantReferenceHorloge:prep.clock.identifiantReferenceHorloge,donneesSignees:manualPayload,signatureBase64:manualCode.signature_base64,
  identiteConfirmee:true,methodeVerification:'MANUEL'};
const manualResult=await edge(agent,'synchroniser_passages',{evenements:[manualEvent]});
assert.equal(manualResult.resultats[0].resultat,'ACCEPTED','Le contrôle manuel sans portrait doit fonctionner');
console.log('OK QR sans portrait : identité en ligne, roster minimal pour l’offline et synchronisation MANUEL acceptée.');

if(template){
  assert.equal(process.env.PASSAGE_TEST_NO_API_KEY,'1','Confirmer explicitement serveur sans clé OpenAI');
  const summary=await edge(manager,'generer_synthese',{classId:'00000000-0000-4000-8000-000000000101',day:'2026-11-27'});
  assert.equal(summary.source,'TEMPLATE');assert.equal(summary.fallback_reason,'NO_API_KEY');
  console.log('OK S7 : gabarit sans clé.');
}
await request('/auth/v1/logout?scope=local',{token:manager,method:'POST'});
const revoked=await request('/rest/v1/students?select=id&limit=1',{token:manager,allowError:true});
assert(!revoked.ok||Array.isArray(revoked.data)&&revoked.data.length===0,'Ancienne session encore utilisable');
console.log('OK logout HTTP : ancien jeton sans accès.');
await request('/auth/v1/logout?scope=local',{token:agent,method:'POST'});
await request('/auth/v1/logout?scope=local',{token:parent,method:'POST'});
console.log('S4 cron réel et S3 première photographie : démonstrations distinctes nécessaires.');
