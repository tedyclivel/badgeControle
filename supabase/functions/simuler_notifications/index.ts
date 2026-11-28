import { verifierSession } from '../partage/session.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { FournisseurSimule, traiterNotifications, type Notification } from './service.ts';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,apikey,x-client-info','access-control-allow-methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return json({erreur:'Méthode interdite'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL')!, anon=Deno.env.get('SUPABASE_ANON_KEY')!, service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const token=req.headers.get('authorization');
    if(!token?.startsWith('Bearer '))return json({erreur:'Authentification requise'},401);
    const {data:user,error}=await createClient(url,anon).auth.getUser(token.slice(7));
    if(error||!user.user)return json({erreur:'Authentification requise'},401);
    if(!await verifierSession(url,anon,token.slice(7)))return json({erreur:'Session expirée'},401);
    const db=createClient(url,service);
    const {data:profile,error:profileError}=await db.from('profiles').select('role,active,school_id').eq('id',user.user.id).maybeSingle();
    if(profileError||!profile?.active||profile.role!=='MANAGER')return json({erreur:'Action réservée au responsable'},403);
    let body:unknown;try{body=await req.json();}catch{return json({erreur:'JSON invalide'},400);}
    if(!body||typeof body!=='object'||Array.isArray(body))return json({erreur:'Format invalide'},400);
    const limit=(body as Record<string,unknown>).limite??20;
    if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>100)return json({erreur:'Limite invalide'},400);
    const result=await traiterNotifications({
      async reserver(limite){
        const {data,error}=await db.rpc('reserver_notifications',{p_school:profile.school_id,p_limit:limite});
        if(error)throw error;
        return data as Notification[];
      },
      async terminer(message,succes){
        const {data,error}=await db.rpc('terminer_notification',{p_school:profile.school_id,p_message:message.message_id,p_claim:message.claim_id,p_succes:succes});
        if(error)throw error;
        return data===true;
      }
    },new FournisseurSimule(),limit);
    return json(result);
  }catch{return json({erreur:'Simulation indisponible'},500);}
});
