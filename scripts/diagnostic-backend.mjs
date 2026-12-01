// Par défaut : lectures et sessions temporaires. --write crée des données fictives.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {root,request,login,rpc,edge,profil,demo,testJpeg} from './lib/http-local.mjs';
import {lienConfirmation} from './lib/mailpit-local.mjs';
const write=process.argv.includes('--write');
const sessions=[];
async function connexion(email,password){const token=await login(email,password);sessions.push(token);return token}
try{
  const health=await request('/auth/v1/health');
  console.log('API locale',root,health.data?.version??'OK');
  const settings=await request('/auth/v1/settings');
  if(settings.data?.mailer_autoconfirm!==false)throw Error('Confirmation email inactive ou non vérifiable : redémarrer Passage avec auth.email.enable_confirmations=true');
  const manager=await connexion('responsable@demo.passage.test');
  const agent=await connexion('agent@demo.passage.test');
  const parentA=await connexion('parent.a@demo.passage.test');
  const parentB=await connexion('parent.b@demo.passage.test');
  for(const [token,id,role] of [[manager,demo.manager,'MANAGER'],[agent,demo.agent,'AGENT'],[parentA,demo.parentA,'PARENT'],[parentB,demo.parentB,'PARENT']]){
    assert.equal((await profil(token,id,role)).school_id,demo.school);
    assert.equal(await rpc(token,'session_est_active'),true);
  }
  console.log('OK : quatre comptes, vrais JWT, profils RLS, sessions et instance Passage.');
  const own=await request('/rest/v1/parent_enfants?select=id&id=eq.'+demo.studentA,{token:parentA});
  const other=await request('/rest/v1/parent_enfants?select=id&id=eq.'+demo.studentB,{token:parentA});
  assert.equal(own.data.length,1);assert.deepEqual(other.data,[]);
  const agentAnomalies=await request('/rest/v1/anomalies?select=id&limit=1',{token:agent,allowError:true});
  assert(!agentAnomalies.ok||Array.isArray(agentAnomalies.data)&&agentAnomalies.data.length===0,'Agent autorisé à lire les anomalies');
  console.log('OK : isolation parent et rôles.');
  const invalid=await request('/functions/v1/badge_eleve',{body:{action:'ACTIVER',token:'0'.repeat(64),pin:'0000'},allowError:true});
  assert.equal(invalid.status,403,'Le badge élève doit atteindre son contrôle de jeton opaque');
  const pinOnly=await request('/functions/v1/badge_eleve',{body:{action:'ACTIVER',pin:'0000'},allowError:true});
  assert.equal(pinOnly.status,400,'Un PIN sans capacité secrète doit être refusé avant activation');
  console.log('OK : accès élève anonyme invalide refusé par la fonction.');
  if(write){
    assert(process.env.PASSAGE_TEST_WRITE==='1','Confirmer explicitement une base fictive : PASSAGE_TEST_WRITE=1');
    const email='passage-'+randomUUID()+'@example.com',password='Passage!'+randomUUID();
    const sign=await request('/auth/v1/signup?redirect_to='+encodeURIComponent('http://127.0.0.1:3000/inscription'),{body:{email,password}});
    assert(!sign.data?.access_token,'Inscription sans confirmation interdite');
    const premature=await request('/auth/v1/token?grant_type=password',{body:{email,password},allowError:true});
    assert(!premature.ok,'Connexion avant confirmation interdite');
    const confirm=await lienConfirmation(email,root);
    // Ne suit jamais une redirection externe et ne journalise ni lien ni jeton.
    const verification=await fetch(confirm,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    assert(verification.status>=300&&verification.status<400,'Lien de confirmation non accepté');
    const owner=await connexion(email,password);
    const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Douala',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
    const zone=hour>=1&&hour<=22?'Africa/Douala':'Pacific/Honolulu';
    const schoolArgs={p_nom:'École recette '+randomUUID().slice(0,8),p_responsable:'Responsable fictif',p_timezone:zone};
    const school=await rpc(owner,'creer_etablissement',schoolArgs);
    assert.equal(await rpc(owner,'creer_etablissement',schoolArgs),school);
    const {data:ownProfile}=await request('/rest/v1/profiles?select=role,school_id',{token:owner});
    assert.equal(ownProfile.filter(p=>p.role==='MANAGER'&&p.school_id===school).length,1);
    const forbidden=await request('/rest/v1/rpc/creer_classe',{token:agent,body:{p_nom:'Interdit'},allowError:true});
    assert(!forbidden.ok,'Agent autorisé à créer une classe');
    const cls=await rpc(owner,'creer_classe',{p_nom:'Classe recette'});
    const student=await rpc(owner,'creer_eleve',{p_reference:'TEST-1',p_nom:'Élève fictif',p_classe:cls});
    const point=await rpc(owner,'creer_point_controle',{p_label:'Entrée recette',p_type:'ENTRY'});
    const invitations=await rpc(owner,'inviter_utilisateur',{p_email:'parent.a@demo.passage.test',p_role:'PARENT',p_eleve:student});
    assert.equal(await rpc(parentA,'accepter_invitation',{p_jeton:invitations,p_nom:'Parent fictif'}),school);
    assert.equal((await request('/rest/v1/parent_enfants?select=id&id=eq.'+student,{token:parentA})).data.length,1);
    assert.deepEqual((await request('/rest/v1/parent_enfants?select=id&id=eq.'+student,{token:parentB})).data,[]);
    await rpc(owner,'enregistrer_photo_controle',{p_student:student,p_jpeg_base64:testJpeg});
    const activations=await rpc(owner,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
    const activation=await edge(null,'badge_eleve',{action:'ACTIVER',token:activations[0].activation_token,pin:activations[0].activation_pin});
    assert(activation.sessionToken,'Activation élève absente');
    const badge=await edge(null,'badge_eleve',{action:'BADGE',token:activation.sessionToken,quantite:2});
    assert.equal(badge.codes.length,2);assert(badge.codes.every(c=>c.etat==='PREPARE'));
    assert.equal((await edge(null,'badge_eleve',{action:'FERMER',token:activation.sessionToken})).ferme,true);
    const revoked=await request('/functions/v1/badge_eleve',{body:{action:'BADGE',token:activation.sessionToken},allowError:true});
    assert.equal(revoked.status,403);
    const afterClose=await request('/rest/v1/qr_codes?select=id,status&id=in.('+badge.codes.map(c=>c.id).join(',')+')',{token:owner});
    assert.equal(afterClose.data.length,2);assert(afterClose.data.every(c=>c.status==='CANCELLED'));
    const second=await rpc(owner,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
    const activatedAgain=await edge(null,'badge_eleve',{action:'ACTIVER',token:second[0].activation_token,pin:second[0].activation_pin});
    const fresh=await edge(null,'badge_eleve',{action:'BADGE',token:activatedAgain.sessionToken,quantite:2});
    assert(fresh.codes.every(c=>c.etat==='PREPARE'&&!badge.codes.some(old=>old.id===c.id)));
    await edge(null,'badge_eleve',{action:'FERMER',token:activation.sessionToken});
    assert.equal((await edge(null,'badge_eleve',{action:'BADGE',token:activatedAgain.sessionToken,quantite:2})).codes.length,2);
    await edge(null,'badge_eleve',{action:'FERMER',token:activatedAgain.sessionToken});
    const notifications=await edge(owner,'simuler_notifications',{limite:20});assert.equal(notifications.traites,0);
    const dateParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
    const localDay=dateParts.year+'-'+dateParts.month+'-'+dateParts.day;
    const previous=await edge(owner,'generer_synthese',{classId:cls,day:'2000-01-01'});
    assert.equal(previous.facts.enrolledStudents,0,'Aucune inscription future dans une synthèse historique');
    const summary=await edge(owner,'generer_synthese',{classId:cls,day:localDay});
    assert.equal(summary.facts.enrolledStudents,1);assert.equal(summary.facts.acceptedPassages,0);
    if(process.env.PASSAGE_TEST_NO_API_KEY==='1')assert.equal(summary.source,'TEMPLATE');
    console.log('OK : inscription GoTrue + Mailpit, école, classe, élève, invitation, isolation, activation/révocation QR, notifications et synthèse HTTP.');
    // La version ne peut pas créer une absence rétroactive : fenêtre réelle à venir.
    const startAt=new Date(Math.ceil(Date.now()/60000)*60000);
    const endAt=new Date(startAt.getTime()+60000);
    const fmt=(date)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
    const parts=fmt(startAt), end=fmt(endAt);
    const day=parts.year+'-'+parts.month+'-'+parts.day;
    assert.equal(day,end.year+'-'+end.month+'-'+end.day,'Fenêtre de recette à cheval sur minuit');
    await rpc(owner,'configurer_itineraire',{p_student:student,p_start:day,p_end:day,p_windows:[{pointId:point,start:parts.hour+':'+parts.minute,end:end.hour+':'+end.minute,weekdays:[1,2,3,4,5,6,7]}]});
    // Aucun appel à detecter_passages_manquants. Le worker pg_cron doit agir seul.
    const missing=()=>request('/rest/v1/anomalies?select=id,status&student_id=eq.'+student+'&day=eq.'+day+'&type=eq.MISSING',{token:owner}).then(r=>r.data);
    let rows=[];
    for(let i=0;i<48&&!rows.length;i++){await new Promise(r=>setTimeout(r,5000));rows=await missing()}
    assert.equal(rows.length,1,'Le cron indépendant n’a pas créé exactement une anomalie');
    assert.equal(rows[0].status,'OPEN');
    await new Promise(r=>setTimeout(r,65000));
    assert.equal((await missing()).length,1,'Cron : anomalie dupliquée');
    // Vérifier le traitement automatique sans déclencher manuellement le worker.
    const messages=()=>request('/rest/v1/parent_messages?select=id,status&student_id=eq.'+student,{token:parentA});
    let parentMessages=await messages();
    for(let i=0;i<26&&!parentMessages.data.some(m=>m.status==='SIMULATED');i++){await new Promise(r=>setTimeout(r,5000));parentMessages=await messages()}
    assert.equal(parentMessages.data.length,1,'Une seule notification créée');
    assert.equal(parentMessages.data.filter(m=>m.status==='SIMULATED').length,1);
    console.log('OK S4 : pg_cron réel sans navigateur ni RPC de déclenchement, anomalie unique sur deux cycles, notification simulée visible au parent.');
  }
}finally{
  for(const token of sessions)await request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true}).catch(()=>{});
}
