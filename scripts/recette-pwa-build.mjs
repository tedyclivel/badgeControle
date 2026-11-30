// Artefact réel de production servi localement ; pas de caméra physique.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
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
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000}).catch(async()=>{await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller,{},{timeout:30000})});
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Bienvenue sur Passage'}).waitFor();
  await context.setOffline(false);
  await context.close();
  console.log('OK PWA build : CSP effective, blocage du script inline et rechargement du shell hors réseau simulé.');
}finally{await browser.close()}
