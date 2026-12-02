import type {SupabaseClient} from '@supabase/supabase-js'
import {z} from 'zod'
const state=z.object({badge_id:z.string(),activation_status:z.enum(['BLOCKED','ACTIVATED','NOT_ISSUED','CANCELLED','SESSION_CLOSED','EXPIRED','PENDING']),pin_expires_at:z.string().nullable(),activated_at:z.string().nullable(),session_expires_at:z.string().nullable()})
export type ActivationState=z.infer<typeof state>
export const issuedPin=z.object({student_id:z.string(),badge_id:z.string(),activation_pin:z.string().regex(/^[0-9]{12}$/),expires_at:z.string()})
export type IssuedPin=z.infer<typeof issuedPin>
export async function readBadgeActivations(db:SupabaseClient,school:string){
  const states:ActivationState[]=[]
  for(let start=0;;start+=500){
    const {data,error}=await db.rpc('lire_etats_activation_badges',{p_ecole:school}).order('badge_id').range(start,start+499)
    if(error)throw error
    const rows=state.array().parse(data);states.push(...rows)
    if(rows.length<500)return states
  }
}
export async function renewBadgePin(db:SupabaseClient,badge:string){
  const {data,error}=await db.rpc('renouveler_pin_badge',{p_badge:badge})
  if(error)throw error
  return issuedPin.parse(z.array(issuedPin).length(1).parse(data)[0])
}

export async function replaceBadge(db:SupabaseClient,student:string){
  const {data,error}=await db.rpc('generer_activations_badges',{p_eleves:[student],p_reemission:true})
  if(error)throw error
  return issuedPin.parse(z.array(issuedPin).length(1).parse(data)[0])
}
