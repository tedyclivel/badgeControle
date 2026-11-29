// Uniquement pour les recettes fictives sur une instance locale explicite.
import assert from 'node:assert/strict';
const configured=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
assert(configured,'Définir SUPABASE_URL ou VITE_SUPABASE_URL (ne pas deviner le port)');
const url=new URL(configured);
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash,'Instance locale uniquement');
export const root=url.origin;
const apiKey=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
assert(apiKey&&!apiKey.startsWith('replace-')&&!apiKey.startsWith('sb_secret_'),'Définir la clé publique de Passage');
function safeCode(data){const code=data?.error_code??data?.code;return typeof code==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(code)?' ('+code+')':''}
export async function request(path,{token,body,method=body===undefined?'GET':'POST',allowError=false}={}){
  const res=await fetch(root+path,{method,headers:{apikey:apiKey,...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(60000)});
  let data=null;try{data=await res.json()}catch{}
  if(!res.ok&&!allowError)throw Error(path.split('?')[0]+' : HTTP '+res.status+safeCode(data));
  return {data,status:res.status,ok:res.ok};
}
export async function login(email,password='Passage2026!'){
  const {data}=await request('/auth/v1/token?grant_type=password',{body:{email,password}});
  assert(data?.access_token,'Session absente');
  return data.access_token;
}
export const rpc=(token,name,body={})=>request('/rest/v1/rpc/'+name,{token,body}).then(r=>r.data);
export const edge=(token,name,body)=>request('/functions/v1/'+name,{token,body}).then(r=>r.data);
export async function profil(token,id,role){
  const {data}=await request('/rest/v1/profiles?select=id,role,school_id&id=eq.'+id,{token});
  assert(Array.isArray(data)&&data.length===1&&data[0].id===id&&data[0].role===role,'Profil de démonstration attendu absent : mauvaise instance ou session invalide');
  return data[0];
}
export const demo={school:'00000000-0000-4000-8000-000000000001',manager:'00000000-0000-4000-8000-000000000011',agent:'00000000-0000-4000-8000-000000000012',parentA:'00000000-0000-4000-8000-000000000021',parentB:'00000000-0000-4000-8000-000000000022',studentA:'00000000-0000-4000-8000-000000000111',studentB:'00000000-0000-4000-8000-000000000113'};
// Vrai JPEG gris 8x8, généré artificiellement : transport/stockage uniquement, jamais une preuve de contrôle humain.
export const testJpeg='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z';
