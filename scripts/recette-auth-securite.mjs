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
const tokens=[];
try{
  tokens.push(await login(email));tokens.push(await login(email));
  assert.notEqual(tokens[0],tokens[1]);
  for(const token of tokens){
    assert.equal(await rpc(token,'session_est_active'),true);
    const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
    assert(Number.isInteger(claims.iat)&&Number.isInteger(claims.exp)&&claims.exp>claims.iat&&claims.exp-claims.iat<=900,'Durée JWT supérieure à 15 minutes');
  }
  await request('/auth/v1/logout?scope=local',{token:tokens[0],method:'POST'});
  assert.equal(await rpc(tokens[0],'session_est_active'),false);
  assert.equal(await rpc(tokens[1],'session_est_active'),true);
  const revoked=await request('/rest/v1/parent_enfants?select=id',{token:tokens[0],allowError:true});
  const revokedAccessBlocked=revoked.status===401||revoked.status===403||(revoked.ok&&Array.isArray(revoked.data)&&revoked.data.length===0);
  assert(revokedAccessBlocked,`Ancienne session encore autorisée à lire un enfant (HTTP ${revoked.status})`);
  const active=await request('/rest/v1/parent_enfants?select=id',{token:tokens[1]});
  assert(Array.isArray(active.data)&&active.data.length>0,'La deuxième session doit conserver ses accès');
}finally{
  for(const token of tokens)await request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true}).catch(()=>{});
}
console.log('OK : JWT limité à 15 minutes, sessions concurrentes, révocation et données protégées');
const settings=await request('/auth/v1/settings');
assert.equal(settings.data?.mailer_autoconfirm,false,'Confirmation email obligatoire');
const fresh=randomUUID()+'@example.com',password='Passage!'+randomUUID();
const signup=await request('/auth/v1/signup',{body:{email:fresh,password}});
assert(!signup.data?.access_token,'Une inscription non confirmée ne doit pas donner de session');
const pending=await request(endpoint,{body:{email:fresh,password},allowError:true});
assert(!pending.ok&&!pending.data?.access_token,'Connexion avant confirmation interdite');
console.log('OK : inscription non confirmée sans session, connexion refusée');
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
