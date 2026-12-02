import type {SupabaseClient} from '@supabase/supabase-js'
import {z} from 'zod'
const uuid=z.string().uuid()
const response=z.object({id:uuid,label:z.string(),status:z.enum(['APPROVED','PENDING','REVOKED'])})
export type InstallationAgent=z.infer<typeof response>
export async function demanderAppareil(db:SupabaseClient,agent:string,school:string){
 const key='passage:installation:v1:'+school+':'+agent
 let id=localStorage.getItem(key)
 if(!uuid.safeParse(id).success){id=crypto.randomUUID();localStorage.setItem(key,id)}
 const {data,error}=await db.rpc('demander_appareil_agent',{p_installation:id})
 if(error)throw error
 return response.parse(data)
}
