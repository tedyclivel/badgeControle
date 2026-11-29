import type {SupabaseClient} from '@supabase/supabase-js'
import {z} from 'zod'
const s=z.string(),id=z.string().uuid()
export const enfantSchema=z.object({id,full_name:s,school_name:s,class_name:s.nullable(),timezone:s})
export type Enfant=z.infer<typeof enfantSchema>
const passageSchema=z.object({id,student_id:id,checkpoint_label:s,checkpoint_type:s,effective_time:s.nullable(),server_received_at:s,clock_status:s,validation_status:s,control_mode:s})
const anomalieSchema=z.object({id,student_id:id,day:s,type:s,status:s,detected_at:s,resolved_at:s.nullable()})
const messageSchema=z.object({id,student_id:id,day:s,kind:s,text:s,status:s,created_at:s,processed_at:s.nullable(),read_at:s.nullable()})
export const PAGE=20
export async function lireEnfants(db:SupabaseClient){
  const {data,error}=await db.from('parent_enfants').select('id,full_name,school_name,class_name,timezone').order('full_name').order('id')
  if(error)throw error;return enfantSchema.array().parse(data)
}
export async function lireHistorique(db:SupabaseClient,student:string,page:number,tab:'passages'|'anomalies'|'messages'){
  const start=page*PAGE,end=start+PAGE
  if(tab==='passages'){const {data,error}=await db.from('parent_passages_detail').select('id,student_id,checkpoint_label,checkpoint_type,effective_time,server_received_at,clock_status,validation_status,control_mode').eq('student_id',student).order('effective_time',{ascending:false,nullsFirst:false}).order('server_received_at',{ascending:false}).order('id').range(start,end);if(error)throw error;const rows=passageSchema.array().parse(data);return {tab,rows:rows.slice(0,PAGE),next:rows.length>PAGE} as const}
  if(tab==='anomalies'){const {data,error}=await db.from('parent_anomalies').select('id,student_id,day,type,status,detected_at,resolved_at').eq('student_id',student).order('detected_at',{ascending:false}).order('id').range(start,end);if(error)throw error;const rows=anomalieSchema.array().parse(data);return {tab,rows:rows.slice(0,PAGE),next:rows.length>PAGE} as const}
  const {data,error}=await db.from('parent_messages').select('id,student_id,day,kind,text,status,created_at,processed_at,read_at').eq('student_id',student).order('created_at',{ascending:false}).order('id').range(start,end);if(error)throw error;const rows=messageSchema.array().parse(data);return {tab,rows:rows.slice(0,PAGE),next:rows.length>PAGE} as const
}
