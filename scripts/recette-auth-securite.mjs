import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {root,request,login,rpc} from './lib/http-local.mjs';
assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Base fictive uniquement');
const endpoint='/auth/v1/token?grant_type=password';
const email='parent.a@demo.passage.test';
const absent=randomUUID()+'@example.test';
const bad=address=>request(endpoint,{body:{email:address,password:'Incorrect!'+randomUUID()},allowError:true});
const a=await bad(email),b=await bad(absent);
assert.equal(a.status,400);assert.equal(b.status,a.status);
assert.equal(a.data?.error_code,b.data?.error_code);
assert.equal(a.data?.msg??a.data?.message,b.data?.msg??b.data?.message);
console.log('OK : réponses identiques pour identifiants invalides');
const tokens=await Promise.all([login(email),login(email)]);
assert.notEqual(tokens[0],tokens[1]);
for(const token of tokens)assert.equal(await rpc(token,'session_est_active'),true);
await request('/auth/v1/logout?scope=local',{token:tokens[0],method:'POST'});
assert.equal(await rpc(tokens[0],'session_est_active'),false);
assert.equal(await rpc(tokens[1],'session_est_active'),true);
await request('/auth/v1/logout?scope=local',{token:tokens[1],method:'POST'});
console.log('OK : sessions concurrentes et révocation locale isolée');
// Dernier test : épuise volontairement le quota IP de cette instance jetable.
let limited=false;
// Vérifier aussi un compte existant : un quota par compte ne doit pas être confondu avec le quota IP.
for(let i=0;i<40;i++){const r=await bad(email);if(r.status===429){limited=true;break}assert.equal(r.status,400);}
assert(limited,'Aucun HTTP 429 après 40 tentatives sur un compte existant');
const other=await bad(absent);
assert.equal(other.status,429,'Le quota IP doit aussi protéger les identifiants inexistants');
// La passerelle doit ignorer les adresses annoncées par un appelant non fiable.
const apiKey=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
for(let i=1;i<=5;i++){
  const spoofed='192.0.2.'+i;
  const response=await fetch(root+endpoint,{method:'POST',headers:{apikey:apiKey,'content-type':'application/json','x-forwarded-for':spoofed,'x-real-ip':spoofed,'forwarded':'for='+spoofed},body:JSON.stringify({email:absent,password:'Incorrect!'+randomUUID()}),signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,429,'Un en-tête IP falsifié ne doit pas restaurer le quota');
}
console.log('OK : limitation HTTP effective, indépendante des en-têtes IP du client');
