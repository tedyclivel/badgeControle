// Artefact réel de production servi localement ; pas de caméra physique.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {login,rpc,request,demo} from './lib/http-local.mjs';
const prefix=process.env.PASSAGE_PLAYWRIGHT_DIR;
assert(prefix);
const {chromium}=createRequire(resolve(prefix,'package.json'))('playwright');
const browser=await chromium.launch({headless:true});
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  const response=await page.goto('http://127.0.0.1:4173/');
  assert(response?.ok());
  assert.match(response.headers()['content-security-policy']??'',/frame-ancestors 'none'/);
  assert.equal(response.headers()['x-frame-options'],'DENY');
  await page.getByRole('heading',{name:'Bienvenue sur Passage'}).waitFor();
  const policy=await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  assert.match(policy??'',/script-src 'self'/);
  await page.evaluate(()=>{const script=document.createElement('script');script.textContent='window.__passageInlineExecuted=true';document.head.append(script)});
  assert.equal(await page.evaluate(()=>window.__passageInlineExecuted),undefined,'CSP doit bloquer le script inline injecté');
  // waitForFunction utilise eval dans la page ; la CSP l'interdit volontairement.
  // Interroger directement le contrôleur par CDP, sans modifier la CSP.
  let controlled=false;
  for(let i=0;i<60;i++){
    controlled=await page.evaluate(()=>Boolean(navigator.serviceWorker.controller));
    if(controlled)break;
    if(i===10||i===30)await page.reload({waitUntil:'domcontentloaded'});
    await new Promise(r=>setTimeout(r,500));
  }
  assert(controlled,'Le service worker doit contrôler la page avant la coupure réseau');
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Bienvenue sur Passage'}).waitFor();
  await context.setOffline(false);
  await context.close();
  console.log('OK PWA build : CSP effective, blocage du script inline et rechargement du shell hors réseau simulé.');
  assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Recette sur base fictive jetable uniquement');
  const base='http://127.0.0.1:4173';
  const manager=await login('responsable@demo.passage.test');
  const classRows=await request('/rest/v1/classes?select=id&school_id=eq.'+demo.school+'&limit=1',{token:manager});
  assert(classRows.data?.length,'Classe fictive requise');
  let student,device;
  const contexts=[];
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function attend(fn,message,timeout=20000){
    const until=Date.now()+timeout;
    do{if(await fn())return;await sleep(150)}while(Date.now()<until);
    throw Error(message);
  }
  async function ouvrir(path){
    const ctx=await browser.newContext();
    contexts.push(ctx);
    const p=await ctx.newPage();
    await p.goto(base+path);
    await attend(()=>p.evaluate(()=>!!navigator.serviceWorker.controller),'Service worker absent');
    return {ctx,p};
  }
  async function connecter(p,email,path){
    await p.locator('input[name=email]').fill(email);
    await p.locator('input[name=password]').fill('Passage2026!');
    await p.getByRole('button',{name:'Se connecter',exact:true}).click();
    await p.waitForURL(u=>u.pathname===path);
  }
  try{
    student=await rpc(manager,'creer_eleve',{p_reference:'PWA-'+randomUUID().slice(0,8),p_nom:'Élève fictif PWA',p_classe:classRows.data[0].id});
    const pins=await rpc(manager,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
    const r=await ouvrir('/connexion');
    await connecter(r.p,'responsable@demo.passage.test','/responsable');
    const kpi=r.p.locator('.rd-kpi-value strong').first();
    await kpi.waitFor();
    const initial=await kpi.textContent();
    await attend(()=>r.p.evaluate(async()=>{
      if(!(await indexedDB.databases()).some(x=>x.name==='passage-responsable-local-v1'))return false;
      return await new Promise(resolve=>{
        const req=indexedDB.open('passage-responsable-local-v1');
        req.onerror=()=>resolve(false);
        req.onsuccess=()=>{const db=req.result;
          if(!db.objectStoreNames.contains('snapshots')){db.close();resolve(false);return}
          const q=db.transaction('snapshots').objectStore('snapshots').count();
          q.onsuccess=()=>{db.close();resolve(q.result>0)};q.onerror=()=>{db.close();resolve(false)};
        };
      });
    }),'Instantané Responsable chiffré absent');
    await r.ctx.setOffline(true);
    await r.p.reload({waitUntil:'domcontentloaded'});
    await r.p.getByText('Hors ligne — lecture seule',{exact:true}).waitFor();
    await kpi.waitFor();
    assert.equal(await kpi.textContent(),initial,'Effectif local après rechargement');
    assert(await r.p.getByRole('button',{name:'Actualiser les données',exact:true}).isDisabled());
    await r.p.goto(base+'/responsable/eleves');
    await r.p.getByRole('heading',{name:'Rubrique disponible en ligne'}).waitFor();
    await r.p.goto(base+'/responsable/passages');
    await r.p.getByRole('heading',{name:'Historique des passages'}).waitFor();
    console.log('OK Responsable : tableau de bord et registre hors ligne après rechargement, gestion bloquée.');
    const el=await ouvrir('/badge');
    await el.p.locator('input[name=pin]').fill(pins[0].activation_pin);
    await el.p.getByRole('button',{name:'Activer mon badge',exact:true}).click();
    await el.p.locator('.badge-qr svg').waitFor();
    const ag=await ouvrir('/connexion');
    await connecter(ag.p,'agent@demo.passage.test','/agent');
    await ag.p.getByText('Autorisation en attente : demandez au responsable de valider cet appareil.',{exact:true}).waitFor();
    const installation=await ag.p.evaluate(key=>localStorage.getItem(key),'passage:installation:v1:'+demo.school+':'+demo.agent);
    assert(installation,'Installation agent absente');
    const devices=await request('/rest/v1/devices?select=id&installation_id=eq.'+installation,{token:manager});
    assert.equal(devices.data.length,1);
    device=devices.data[0].id;
    await rpc(manager,'decider_appareil_agent',{p_device:device,p_allow:true});
    await ag.p.getByRole('button',{name:'Vérifier l’autorisation'}).click();
    await ag.p.getByText('Appareil autorisé',{exact:true}).waitFor();
    await ag.p.locator('select').first().selectOption('00000000-0000-4000-8000-000000000201');
    await ag.p.getByRole('button',{name:'Confirmer et préparer le service'}).click();
    await ag.p.getByRole('heading',{name:'Scanner un badge'}).waitFor();
    const renouvellement=el.p.waitForResponse(resp=>resp.url().endsWith('/functions/v1/badge_eleve')&&resp.ok()&&resp.request().postDataJSON()?.action==='BADGE');
    await el.p.getByRole('button',{name:'Actualiser mon badge'}).click();
    const {codes}=await (await renouvellement).json();
    await Promise.all([ag.ctx.setOffline(true),el.ctx.setOffline(true)]);
    await Promise.all([ag.p.reload({waitUntil:'domcontentloaded'}),el.p.reload({waitUntil:'domcontentloaded'})]);
    await ag.p.getByRole('heading',{name:'Scanner un badge'}).waitFor();
    await el.p.locator('.badge-qr svg').waitFor();
    assert(await el.p.getByRole('button',{name:'Actualiser mon badge'}).isDisabled());
    assert(await ag.p.getByRole('button',{name:'Rechercher un élève'}).isDisabled());
    let code;
    await attend(()=>{const now=Date.now();code=codes.find(c=>Date.parse(c.valable_depuis)<=now&&Date.parse(c.valable_jusqu_a)>now+3500);return !!code},'Aucun créneau QR valide après rechargement');
    await ag.p.getByLabel('Lecteur externe').fill(JSON.stringify({donnees:code.donnees_signees,signatureBase64:code.signature_base64}));
    await ag.p.getByRole('button',{name:'Contrôler',exact:true}).click();
    await ag.p.getByText('Élève fictif PWA',{exact:true}).waitFor();
    await ag.p.getByRole('button',{name:'Confirmer l’identité'}).click();
    await ag.p.getByText('Passage confirmé sur cet appareil. Transmission en attente.',{exact:true}).waitFor();
    await ag.p.locator('.control-count strong').getByText('1',{exact:true}).waitFor();
    console.log('OK Agent et Élève : rechargement hors réseau, vrai QR signé, contrôle logiciel et file locale.');
    await ag.ctx.setOffline(false);
    await attend(async()=>{const res=await request('/rest/v1/passages?select=id&student_id=eq.'+student+'&device_id=eq.'+device,{token:manager});return res.data?.length===1},'Le passage unique doit être transmis à la reconnexion',30000);
    await el.ctx.setOffline(false);
    await el.p.getByRole('button',{name:'Fermer mon accès'}).click();
    await el.p.getByRole('heading',{name:'Activer mon badge'}).waitFor();
    await r.p.getByRole('button',{name:'Profil',exact:true}).click();
    await r.p.getByRole('button',{name:'Se déconnecter',exact:true}).click();
    await r.p.waitForURL(u=>u.pathname==='/connexion');
    await r.p.goto(base+'/responsable');
    await r.p.waitForURL(u=>u.pathname==='/connexion');
    console.log('OK reprise : un passage serveur unique, fermeture élève et verrou de déconnexion locale.');
  }finally{
    for(const ctx of contexts)await ctx.close();
    if(student)await rpc(manager,'desactiver_eleve',{p_eleve:student});
    if(device)await rpc(manager,'decider_appareil_agent',{p_device:device,p_allow:false});
  }
}finally{await browser.close()}
