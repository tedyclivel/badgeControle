import { createClient } from 'npm:@supabase/supabase-js@2';
import { genererCodesQr } from '../partage/generer_codes.ts';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,apikey,x-client-info','access-control-allow-methods':'POST, OPTIONS','cache-control':'no-store'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return json({erreur:'Méthode interdite'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if(!url||!service)return json({erreur:'Configuration serveur absente'},500);
    let raw:unknown;try{raw=await req.json();}catch{return json({erreur:'Format invalide'},400);}
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return json({erreur:'Format invalide'},400);
    const v=raw as Record<string,unknown>;
    if(!['ACTIVER','BADGE','FERMER'].includes(String(v.action)))return json({erreur:'Accès indisponible'},403);
    const db=createClient(url,service);
    if(v.action==='ACTIVER'){
      if(typeof v.pin!=='string'||!/^([0-9]{12}|[0-9]{16})$/.test(v.pin))return json({erreur:'Code invalide'},400);
      const {data,error}=await db.rpc('activer_acces_eleve',{p_pin:v.pin});
      if(error)return json({erreur:'Activation temporairement indisponible'},503);
      if(data?.rateLimited)return json({erreur:'Trop de tentatives. Réessayez dans une minute.'},429);
      return !data?json({erreur:'Activation non disponible'},403):json(data);
    }
    if(typeof v.token!=='string'||!/^[0-9a-f]{64}$/.test(v.token))return json({erreur:'Accès indisponible'},403);
    if(v.action==='FERMER'){
      const {error}=await db.rpc('fermer_acces_eleve',{p_token:v.token});
      return error?json({erreur:'Accès indisponible'},500):json({ferme:true});
    }
    const count=v.quantite??1;
    if(typeof count!=='number'||!Number.isInteger(count)||count<1||count>12)return json({erreur:'Quantité invalide'},400);
    const {data:badge,error}=await db.rpc('lire_badge_eleve_session',{p_token:v.token});
    if(error?.code==='42501')return json({erreur:'Accès badge indisponible'},403);
    if(error)return json({erreur:'Badge temporairement indisponible'},503);
    if(!badge)return json({erreur:'Accès badge indisponible'},403);
    const signingKey=Deno.env.get('CLE_PRIVEE_QR_JWK');
    if(!signingKey)return json({erreur:'Badge temporairement indisponible'},503);
    return json(await genererCodesQr(db,badge,count,JSON.parse(signingKey) as JsonWebKey,v.token));
  }catch(cause){if(cause&&typeof cause==='object'&&'code' in cause&&cause.code==='42501')return json({erreur:'Accès badge indisponible'},403);return json({erreur:'Badge temporairement indisponible'},500);}
});
