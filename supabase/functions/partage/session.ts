import { createClient } from 'npm:@supabase/supabase-js@2';

/** Utilise le JWT du demandeur, jamais la clé service pour ce contrôle. */
export async function verifierSession(url:string,anon:string,token:string):Promise<boolean>{
  const userDb=createClient(url,anon,{global:{headers:{Authorization:'Bearer '+token}}});
  const {data,error}=await userDb.rpc('session_est_active');
  return !error&&data===true;
}
