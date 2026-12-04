import Dexie,{type Table} from 'dexie'
import {z} from 'zod'
import type {SupabaseClient} from '@supabase/supabase-js'
import {BaseLocaleAgent} from '../../../infrastructure/persistance/base_locale_agent'
const uuid=z.string().uuid()
const point=z.object({id:uuid,label:z.string(),type:z.string()})
const prepSchema=z.object({schoolId:uuid,deviceId:uuid,clock:z.object({identifiantReferenceHorloge:uuid,heureServeur:z.string(),decalageHorlogeSecondes:z.number().int(),valableJusqua:z.string()}),checkpoints:z.array(point),revocations:z.array(z.object({badgeId:uuid})),revocationsComplete:z.literal(true),preparedAt:z.string(),sessionExpiresAt:z.string(),visualControlRequired:z.boolean(),publicKey:z.record(z.string(),z.unknown())})
const photosSchema=z.array(z.object({badge_id:uuid,photo_version:uuid,jpeg_base64:z.string().max(174764)})).max(25)
export type Point=z.infer<typeof point>
export type Service={id:string;agentId:string;schoolId:string;deviceId:string;point:Point;expiresAt:number;preparedAt:number;offset:number;reference:string;key:CryptoKey}
export type Portrait={badgeId:string;version:string;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
export type IdentiteSansPortrait={badgeId:string;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
class PortraitStore extends Dexie{
  services!:Table<Service,string>;portraits!:Table<Portrait,string>;
  constructor(scope:string){super('passage-portraits-v2:'+scope);this.version(1).stores({services:'id',portraits:'badgeId'})}
}
export const scopeAgent=(agentId:string,schoolId:string,deviceId:string)=>[agentId,schoolId,deviceId].join(':')
const ancienMagasin=(service:Pick<Service,'agentId'|'schoolId'|'deviceId'>)=>new PortraitStore(scopeAgent(service.agentId,service.schoolId,service.deviceId))
export function magasin(service:Pick<Service,'agentId'|'schoolId'|'deviceId'>){return new BaseLocaleAgent(scopeAgent(service.agentId,service.schoolId,service.deviceId))}
const LAST='passage:agent:service:v2'
export type ServiceLocal=Omit<Service,'key'>
export function dernierService():ServiceLocal|null{
  try{const v=JSON.parse(localStorage.getItem(LAST)??'null') as ServiceLocal|null;if(!v||!uuid.safeParse(v.agentId).success||!uuid.safeParse(v.schoolId).success||!uuid.safeParse(v.deviceId).success||!uuid.safeParse(v.reference).success||!point.safeParse(v.point).success||!Number.isFinite(v.expiresAt)||!Number.isFinite(v.preparedAt)||!Number.isInteger(v.offset))return null;return v}catch{return null}
}
export function serviceValide(s:ServiceLocal,now=Date.now()){return now-s.offset*1000<s.expiresAt&&now-s.offset*1000>=s.preparedAt-30000}
export async function effacerPortraits(s:ServiceLocal){
  const last=dernierService();if(last?.id===s.id)localStorage.removeItem(LAST)
  const db=magasin(s);try{await db.transaction('rw',db.services,db.portraits,db.identitesSansPortrait,async()=>{if(await db.services.get(s.id)){await db.services.delete(s.id);await db.portraits.clear();await db.identitesSansPortrait.clear()}})}finally{db.close()}
  const old=ancienMagasin(s);try{if(await Dexie.exists(old.name))await old.delete()}finally{old.close()}
}
export async function chargerService(agentId:string,schoolId:string):Promise<Service|null>{
  const last=dernierService();if(!last||last.agentId!==agentId||last.schoolId!==schoolId)return null;
  if(!serviceValide(last)){await effacerPortraits(last);return null}
  const db=magasin(last);try{
    const s=await db.services.get(last.id)
    if(s&&s.agentId===agentId&&s.schoolId===schoolId&&s.deviceId===last.deviceId&&serviceValide(s))return s
    // Le stockage effacé ou issu de l'ancien schéma impose une préparation en ligne.
    // Ne jamais recréer de passage ni accepter un portrait non lié au service.
    if(dernierService()?.id===last.id)localStorage.removeItem(LAST)
    return null
  }finally{db.close()}
}
export async function preparerService(db:SupabaseClient,agentId:string,schoolId:string,deviceId:string,pointId:string):Promise<Service>{
  const raw=await db.functions.invoke('preparer_terminal',{body:{deviceId,clockTime:new Date().toISOString()}})
  if(raw.error)throw raw.error
  const p=prepSchema.parse(raw.data),pt=p.checkpoints.find(x=>x.id===pointId);
  if(p.schoolId!==schoolId||p.deviceId!==deviceId||!pt)throw Error('scope')
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const s:Service={id:crypto.randomUUID(),agentId,schoolId,deviceId,point:pt,expiresAt:Math.min(Date.parse(p.clock.valableJusqua),Date.parse(p.sessionExpiresAt)),preparedAt:Date.parse(p.preparedAt),offset:p.clock.decalageHorlogeSecondes,reference:p.clock.identifiantReferenceHorloge,key}
  if(!serviceValide(s))throw Error('expired')
  const previous=dernierService();
  // Ne conserver un ancien service que pour le même périmètre autorisé.
  if(previous&&(previous.agentId!==agentId||previous.schoolId!==schoolId||previous.deviceId!==deviceId))await effacerPortraits(previous)
  // Demande de persistance au navigateur : un refus ne bloque pas le service.
  try{if(navigator.storage?.persist)await navigator.storage.persist()}catch{/* stockage non garanti */}
  const photos:Portrait[]=[];let after:string|null=null;
  for(let page=0;page<400;page++){
    const res=await db.rpc('lire_photos_controle',{p_device:deviceId,p_after:after,p_limit:25})
    if(res.error)throw res.error
    const rows=photosSchema.parse(res.data);
    for(const r of rows){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=Uint8Array.from(atob(r.jpeg_base64),c=>c.charCodeAt(0));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(r.badge_id+':'+r.photo_version)},key,bytes);
      photos.push({badgeId:r.badge_id,version:r.photo_version,iv,cipher})}
    if(rows.length<25)break
    const next=rows.at(-1)?.badge_id;if(!next||next===after||page===399)throw Error('pagination');after=next;
  }
  const identites:IdentiteSansPortrait[]=[];after=null
  for(let page=0;page<401;page++){
    const res=await db.rpc('lire_identites_sans_portrait_controle',{p_device:deviceId,p_after:after,p_limit:25})
    if(res.error)throw res.error
    const rows=z.array(z.object({badge_id:uuid,full_name:z.string().min(1).max(160),class_name:z.string().nullable()})).max(25).parse(res.data)
    for(const row of rows){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=new TextEncoder().encode(JSON.stringify({fullName:row.full_name,className:row.class_name}));const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(row.badge_id+':identity')},key,bytes);identites.push({badgeId:row.badge_id,iv,cipher})}
    if(rows.length<25)break
    const next=rows.at(-1)?.badge_id;if(!next||next===after||page===400)throw Error('pagination');after=next
  }
  if(!serviceValide(s))throw Error('expired')
  const store=magasin(s);try{await store.remplacerPreparation(s,p.publicKey as JsonWebKey,p.revocations.map(x=>x.badgeId),photos,identites)}finally{store.close()}
  const old=ancienMagasin(s);try{if(await Dexie.exists(old.name))await old.delete()}finally{old.close()}
  const metadata={id:s.id,agentId:s.agentId,schoolId:s.schoolId,deviceId:s.deviceId,point:s.point,expiresAt:s.expiresAt,preparedAt:s.preparedAt,offset:s.offset,reference:s.reference}
  try{localStorage.setItem(LAST,JSON.stringify(metadata))}catch(error){await effacerPortraits(s);throw error}return s
}
export async function lireIdentiteSansPortrait(s:Service,badgeId:string){
  if(!serviceValide(s))return null
  const store=magasin(s);try{const row=await store.identitesSansPortrait.get(badgeId);if(!row||!(await store.services.get(s.id)))return null;const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(badgeId+':identity')},s.key,row.cipher);const parsed=z.object({fullName:z.string().min(1).max(160),className:z.string().nullable()}).parse(JSON.parse(new TextDecoder().decode(bytes)));return parsed}finally{store.close()}
}
export async function lirePortrait(s:Service,badgeId:string){
  if(!serviceValide(s))return null
  const store=magasin(s);try{const p=await store.portraits.get(badgeId);if(!p||!(await store.services.get(s.id)))return null;const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:p.iv,additionalData:new TextEncoder().encode(badgeId+':'+p.version)},s.key,p.cipher);return {url:URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'})),version:p.version}}finally{store.close()}
}
