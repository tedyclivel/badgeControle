// Recette en lecture seule, réservée au seed local fictif.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const prefix=process.env.PASSAGE_PLAYWRIGHT_DIR;
assert(prefix,'Renseigner PASSAGE_PLAYWRIGHT_DIR');
const {chromium}=createRequire(resolve(prefix,'package.json'))('playwright');
const base=new URL(process.env.PASSAGE_WEB_URL||'http://127.0.0.1:3000');
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Recette réservée à une instance locale fictive');
const folder=process.env.PASSAGE_SCREENSHOTS||'/tmp/passage-responsable';
await mkdir(folder,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.PASSAGE_CHROMIUM_PATH||undefined});
const page=await browser.newPage({viewport:{width:1440,height:1024},reducedMotion:'reduce',locale:'fr-FR'});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
await page.goto(new URL('/connexion',base).href);
await page.locator('input[name=email]').fill('responsable@demo.passage.test');
await page.locator('input[name=password]').fill('Passage2026!');
await page.getByRole('button',{name:'Se connecter',exact:true}).click();
await page.waitForURL('**/responsable',{timeout:20000});
await page.locator('.rd-stats').waitFor({timeout:20000});
for(const route of ['','eleves','classes','parents','agents','badges','passages','controles','terminaux','itineraires','exceptions','anomalies','rapports','syntheses','parametres']){
 await page.goto(new URL('/responsable/'+route,base).href);
 await page.locator('.rd-stats,.gestion,.rd-registry').first().waitFor();
 await page.waitForLoadState('networkidle');
 const action=page.locator('.rd-form-trigger').first();
 if(await action.count()){
  await action.click();
  await page.getByRole('dialog').waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.getByRole('dialog').evaluate(e=>e.scrollWidth>e.clientWidth+1),false,`${route}: formulaire trop large`);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(),0);
 }
 if(['eleves','passages','anomalies'].includes(route)){
  await page.getByRole('button',{name:'Consulter',exact:true}).first().click();
  await page.getByRole('dialog').waitFor();
  assert(await page.getByRole('dialog').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(),0);
 }
 for(const [width,height] of [[1440,1024],[1280,800],[768,1024],[390,844],[320,640]]){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>document.fonts.ready);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  assert.equal(overflow,false,`${route}: débordement à ${width}px`);
  if(width===390){
   await page.getByRole('button',{name:'Ouvrir la navigation'}).click();
   assert(await page.locator('.rd-sidebar-open').isVisible());
   await page.getByRole('button',{name:'Fermer le menu'}).click();
   assert(await page.locator('.rd-sidebar').evaluate(e=>e.getBoundingClientRect().right<=1));
  }
  console.log(route||'accueil',width,overflow?'OVERFLOW':'OK');
  if(width===1440||width===390)await page.screenshot({path:`${folder}/${route||'accueil'}-${width}.png`,fullPage:true});
 }
}
console.log('Errors',errors);
}catch(e){console.log('REVIEW FAILED',e.message);console.log((await page.locator('body').innerText()).slice(0,2000));await page.screenshot({path:resolve(folder,'failure.png'),fullPage:true});process.exitCode=1}
finally{await browser.close()}
