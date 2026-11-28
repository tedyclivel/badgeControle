import { createClient } from 'npm:@supabase/supabase-js@2';
import { extraireClePublique } from '../partage/cryptographie_qr.ts';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,apikey,x-client-info','access-control-allow-methods':'POST, OPTIONS','cache-control':'no-store'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return json({erreur:'Méthode interdite'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY');
    const key=Deno.env.get('CLE_PRIVEE_QR_JWK'),auth=req.headers.get('authorization');
    if(!url||!anon||!key)return json({erreur:'Préparation indisponible'},503);
    if(!auth?.startsWith('Bearer '))return json({erreur:'Authentification requise'},401);
    let raw:unknown;try{raw=await req.json();}catch{return json({erreur:'JSON invalide'},400);}
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return json({erreur:'Format invalide'},400);
    const x=raw as Record<string,unknown>;
    if(typeof x.deviceId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.deviceId)
      ||typeof x.clockTime!=='string'||!Number.isFinite(Date.parse(x.clockTime))||x.clockTime.length>40)
      return json({erreur:'Appareil ou heure invalide'},400);
    const db=createClient(url,anon,{global:{headers:{Authorization:auth}}});
    const {data,error}=await db.rpc('preparer_terminal_agent',{p_device:x.deviceId,p_clock_time:x.clockTime});
    if(error)return json({erreur:'Préparation refusée'},error.code==='42501'?403:400);
    return json({...data,publicKey:extraireClePublique(JSON.parse(key) as JsonWebKey)});
  }catch{return json({erreur:'Préparation indisponible'},500);}
});
