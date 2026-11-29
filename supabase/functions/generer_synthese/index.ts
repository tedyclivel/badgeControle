import { verifierSession } from '../partage/session.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { empreinteSynthese,lireDemande,lireFaits } from './regles.ts';
import { cout,FournisseurOpenAI,MAX_INPUT_ESTIMATE,MAX_OUTPUT } from './provider.ts';
import { choisirFormulations } from './service.ts';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,apikey,x-client-info','access-control-allow-methods':'POST, OPTIONS'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return json({erreur:'Méthode interdite'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if(!url||!anon||!service)return json({erreur:'Configuration serveur absente'},500);
    const token=req.headers.get('authorization');
    if(!token?.startsWith('Bearer '))return json({erreur:'Authentification requise'},401);
    const {data:user,error:userError}=await createClient(url,anon).auth.getUser(token.slice(7));
    if(userError||!user.user)return json({erreur:'Authentification requise'},401);
    if(!await verifierSession(url,anon,token.slice(7)))return json({erreur:'Session expirée'},401);
    const actor=user.user.id,db=createClient(url,service);
    const {data:profile,error:profileError}=await db.from('profiles').select('school_id,role,active').eq('id',actor).maybeSingle();
    if(profileError||!profile?.active||profile.role!=='MANAGER')return json({erreur:'Accès refusé'},403);
    let raw:unknown;try{raw=await req.json();}catch{return json({erreur:'JSON invalide'},400);}
    const demande=lireDemande(raw);if(!demande)return json({erreur:'Classe ou date invalide'},400);
    const school=profile.school_id;
    if(demande.schoolId&&demande.schoolId!==school)return json({erreur:'Accès refusé'},403);
    const {data:rawFacts,error:factsError}=await db.rpc('calculer_faits_synthese',{p_school:school,p_class:demande.classId,p_day:demande.day});
    if(factsError)return json({erreur:factsError.code==='42501'?'Classe non autorisée':'Calcul des chiffres impossible'},factsError.code==='42501'?403:500);
    const facts=lireFaits(rawFacts);if(!facts)return json({erreur:'Chiffres incohérents'},500);
    const key=Deno.env.get('OPENAI_API_KEY'),model=Deno.env.get('OPENAI_MODEL')??'gpt-4o-mini';
    const inputRaw=Deno.env.get('AI_INPUT_USD_PER_MILLION'),outputRaw=Deno.env.get('AI_OUTPUT_USD_PER_MILLION');
    const tarifs={input:Number(inputRaw),output:Number(outputRaw)};
    const pricing=Boolean(inputRaw&&outputRaw)&&Number.isFinite(tarifs.input)&&Number.isFinite(tarifs.output)&&tarifs.input>0&&tarifs.output>0;
    const maxReserve=pricing?2*cout(MAX_INPUT_ESTIMATE,MAX_OUTPUT,tarifs):0;
    const configured=Boolean(key)&&pricing&&maxReserve>0&&maxReserve<=100;
    const reason=!key?'NO_API_KEY':!configured?'PRICING_UNCONFIGURED':null;
    const hash=await empreinteSynthese({school,classe:demande.classId,day:demande.day,facts,version:2,model:configured?model:'template'});
    const {data:reservation,error:reservationError}=await db.rpc('reserver_synthese',{
      p_school:school,p_class:demande.classId,p_day:demande.day,p_hash:hash,p_facts:facts,
      p_model:configured?model:'template',p_reserve:configured?maxReserve:0,p_fallback:reason,p_actor:actor});
    if(reservationError?.code==='PT429')return Response.json({erreur:'Trop de demandes de synthèse. Réessayez dans une minute.'},{status:429,headers:{...cors,'retry-after':'60'}});
    if(reservationError||!reservation)return json({erreur:'Réservation de synthèse impossible'},500);
    if(reservation.status==='CACHED')return json({...reservation.summary,cached:true});
    if(reservation.status==='BUSY')return json({etat:'EN_COURS',message:'Une synthèse identique est déjà en cours.'},202);
    let choix=null, fallback:string|null=reservation.reason??null;
    if(reservation.status==='OWNER_MODEL'&&key){
      const requestId=reservation.requestId;
      const r=await choisirFormulations(facts,new FournisseurOpenAI(key,model),{
        async commencer(attempt,estimation){
          const {data,error}=await db.from('ai_call_logs').insert({school_id:school,request_id:requestId,request_hash:hash,attempt,model,input_tokens:estimation.input,output_tokens:estimation.output,estimated_cost:estimation.cost,status:'STARTED_USAGE_ESTIMATED'}).select('id').single();
          if(error||!data)throw new Error('JOURNAL_UNAVAILABLE');return data.id;
        },
        async terminer(id,r){
          const {error}=await db.from('ai_call_logs').update({input_tokens:r.input,output_tokens:r.output,estimated_cost:r.cost,status:r.status}).eq('id',id).eq('request_id',requestId);
          if(error)throw new Error('JOURNAL_UNAVAILABLE');
        }
      },tarifs);
      choix=r.choices;fallback=r.reason;
    }
    const {data:summary,error:finalError}=await db.rpc('finaliser_synthese',{p_request:reservation.requestId,p_lease:reservation.lease,p_choices:choix,p_reason:fallback,p_actor:actor});
    if(finalError||!summary)return json({erreur:'Finalisation de synthèse impossible'},500);
    return json({...summary,cached:false});
  }catch{return json({erreur:'Synthèse indisponible'},500);}
});
