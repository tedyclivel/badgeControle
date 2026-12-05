import type {SupabaseClient} from '@supabase/supabase-js'
import {z} from 'zod'

const person=z.object({id:z.string(),full_name:z.string(),active:z.boolean()})
const device=z.object({id:z.string(),agent_id:z.string(),label:z.string(),active:z.boolean(),approval_pending:z.boolean(),registered_at:z.string()})
export type ManagementDevice=z.infer<typeof device>
export async function readManagementDirectory(db:SupabaseClient,schoolId:string,anomalyId?:string|null){
  const messagesQuery=db.from('outgoing_messages').select('id,student_id,anomaly_id,parent_id,created_at,text,status,kind,suppression_reason').eq('school_id',schoolId)
  if(anomalyId)messagesQuery.eq('anomaly_id',anomalyId)
  const [agents,parents,devices,messages,links]=await Promise.all([
    db.from('profiles').select('id,full_name,active').eq('school_id',schoolId).eq('role','AGENT').order('full_name').limit(1000).throwOnError(),
    db.from('responsable_parents').select('parent_id,full_name,active').eq('school_id',schoolId).order('full_name').limit(1000).throwOnError(),
    db.from('devices').select('id,agent_id,label,active,approval_pending,registered_at').eq('school_id',schoolId).order('label').limit(1000).throwOnError(),
    messagesQuery.order('created_at',{ascending:false}).limit(100).throwOnError(),
    db.from('parent_students').select('parent_id,student_id').eq('school_id',schoolId).limit(1000).throwOnError(),
  ])
  return {
    agents:person.array().parse(agents.data),
    parents:z.object({parent_id:z.string(),full_name:z.string(),active:z.boolean()}).array().parse(parents.data),
    devices:device.array().parse(devices.data),
    links:z.object({parent_id:z.string(),student_id:z.string()}).array().parse(links.data),
    messages:z.object({id:z.string(),student_id:z.string(),anomaly_id:z.string(),parent_id:z.string(),created_at:z.string(),text:z.string(),status:z.string(),kind:z.string(),suppression_reason:z.string().nullable()}).array().parse(messages.data),
  }
}
