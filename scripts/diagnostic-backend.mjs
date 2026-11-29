// Par défaut : lectures et sessions temporaires. --write crée des données fictives.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {root,request,login,rpc,edge,profil,demo,testJpeg} from './lib/http-local.mjs';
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
  const invalid=await request('/functions/v1/badge_eleve',{body:{action:'ACTIVER',token:'0'.repeat(64)},allowError:true});
  assert.equal(invalid.status,403,'Le badge élève doit atteindre son contrôle de jeton opaque');
  console.log('OK : accès élève anonyme invalide refusé par la fonction.');
  if(write){
    assert(process.env.PASSAGE_TEST_WRITE==='1','Confirmer explicitement une base fictive : PASSAGE_TEST_WRITE=1');
    const mail=new URL(process.env.PASSAGE_MAILPIT_URL??'http://127.0.0.1:'+ (Number(new URL(root).port)+3));
    assert(['127.0.0.1','localhost','[::1]'].includes(mail.hostname)&&['http:','https:'].includes(mail.protocol),'Mailpit local uniquement');
    const email='passage-'+randomUUID()+'@example.com',password='Passage!'+randomUUID();
    const sign=await request('/auth/v1/signup?redirect_to='+encodeURIComponent('http://127.0.0.1:3000/inscription'),{body:{email,password}});
    assert(!sign.data?.access_token,'Inscription sans confirmation interdite');
    const premature=await request('/auth/v1/token?grant_type=password',{body:{email,password},allowError:true});
    assert(!premature.ok,'Connexion avant confirmation interdite');
    let item;
    for(let i=0;i<30&&!item;i++){
      const r=await fetch(new URL('/api/v1/messages',mail),{signal:AbortSignal.timeout(5000)});
      assert(r.ok,'Mailpit inaccessible');
      item=(await r.json()).messages?.find(m=>m.To?.some(t=>t.Address?.toLowerCase()===email));
      if(!item)await new Promise(r=>setTimeout(r,1000));
    }
    assert(item?.ID,'Aucun mail de confirmation local');
    const message=await (await fetch(new URL('/api/v1/message/'+encodeURIComponent(item.ID),mail),{signal:AbortSignal.timeout(5000)})).json();
    const html=String(message.HTML??'')+' '+String(message.Text??'');
    const link=html.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/i)?.[0]?.replaceAll('&amp;','&');
    assert(link,'Lien de confirmation absent du courriel');
    const confirm=new URL(link);
    assert(confirm.searchParams.get('token')&&confirm.searchParams.get('type')==='signup','Lien de confirmation inattendu');
    // Ne suit jamais une redirection externe et ne journalise aucun lien ni jeton.
    const verification=await fetch(root+confirm.pathname+confirm.search,{redirect:'manual',signal:AbortSignal.timeout(15000)});
    assert(verification.status>=300&&verification.status<400,'Lien de confirmation non accepté');
    const owner=await connexion(email,password);
    const schoolArgs={p_nom:'École recette '+randomUUID().slice(0,8),p_responsable:'Responsable fictif',p_timezone:'Africa/Douala'};
    const school=await rpc(owner,'creer_etablissement',schoolArgs);
    assert.equal(await rpc(owner,'creer_etablissement',schoolArgs),school);
    const {data:ownProfile}=await request('/rest/v1/profiles?select=role,school_id',{token:owner});
    assert.equal(ownProfile.filter(p=>p.role==='MANAGER'&&p.school_id===school).length,1);
    const forbidden=await request('/rest/v1/rpc/creer_classe',{token:agent,body:{p_nom:'Interdit'},allowError:true});
    assert(!forbidden.ok,'Agent autorisé à créer une classe');
    const cls=await rpc(owner,'creer_classe',{p_nom:'Classe recette'});
    const student=await rpc(owner,'creer_eleve',{p_reference:'TEST-1',p_nom:'Élève fictif',p_classe:cls});
    await rpc(owner,'creer_point_controle',{p_label:'Entrée recette',p_type:'ENTRY'});
    const invitations=await rpc(owner,'inviter_utilisateur',{p_email:'parent.a@demo.passage.test',p_role:'PARENT',p_eleve:student});
    assert.equal(await rpc(parentA,'accepter_invitation',{p_jeton:invitations,p_nom:'Parent fictif'}),school);
    assert.equal((await request('/rest/v1/parent_enfants?select=id&id=eq.'+student,{token:parentA})).data.length,1);
    assert.deepEqual((await request('/rest/v1/parent_enfants?select=id&id=eq.'+student,{token:parentB})).data,[]);
    await rpc(owner,'enregistrer_photo_controle',{p_student:student,p_jpeg_base64:testJpeg});
    const activations=await rpc(owner,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
    const activation=await edge(null,'badge_eleve',{action:'ACTIVER',token:activations[0].activation_token});
    assert(activation.sessionToken,'Activation élève absente');
    const badge=await edge(null,'badge_eleve',{action:'BADGE',token:activation.sessionToken,quantite:2});
    assert.equal(badge.codes.length,2);assert(badge.codes.every(c=>c.etat==='PREPARE'));
    assert.equal((await edge(null,'badge_eleve',{action:'FERMER',token:activation.sessionToken})).ferme,true);
    const revoked=await request('/functions/v1/badge_eleve',{body:{action:'BADGE',token:activation.sessionToken},allowError:true});
    assert.equal(revoked.status,403);
    const afterClose=await request('/rest/v1/qr_codes?select=id,status&id=in.('+badge.codes.map(c=>c.id).join(',')+')',{token:owner});
    assert.equal(afterClose.data.length,2);assert(afterClose.data.every(c=>c.status==='CANCELLED'));
    const second=await rpc(owner,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
    const activatedAgain=await edge(null,'badge_eleve',{action:'ACTIVER',token:second[0].activation_token});
    const fresh=await edge(null,'badge_eleve',{action:'BADGE',token:activatedAgain.sessionToken,quantite:2});
    assert(fresh.codes.every(c=>c.etat==='PREPARE'&&!badge.codes.some(old=>old.id===c.id)));
    await edge(null,'badge_eleve',{action:'FERMER',token:activation.sessionToken});
    assert.equal((await edge(null,'badge_eleve',{action:'BADGE',token:activatedAgain.sessionToken,quantite:2})).codes.length,2);
    await edge(null,'badge_eleve',{action:'FERMER',token:activatedAgain.sessionToken});
    const notifications=await edge(owner,'simuler_notifications',{limite:20});assert.equal(notifications.traites,0);
    const summary=await edge(owner,'generer_synthese',{classId:cls,day:'2026-11-27'});
    assert.equal(summary.facts.enrolledStudents,1);assert.equal(summary.facts.acceptedPassages,0);
    if(process.env.PASSAGE_TEST_NO_API_KEY==='1')assert.equal(summary.source,'TEMPLATE');
    console.log('OK : inscription GoTrue + Mailpit, école, classe, élève, invitation, isolation, activation/révocation QR, notifications et synthèse HTTP.');
  }
}finally{
  for(const token of sessions)await request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true}).catch(()=>{});
}
