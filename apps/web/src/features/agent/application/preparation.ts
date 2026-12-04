import Dexie,{type Table} from 'dexie'
import {z} from 'zod'
import type {SupabaseClient} from '@supabase/supabase-js'
import {BaseLocaleAgent} from '../../../infrastructure/persistance/base_locale_agent'
const uuid=z.string().uuid()
const point=z.object({id:uuid,label:z.string(),type:z.string()})
const prepSchema=z.object({schoolId:uuid,deviceId:uuid,clock:z.object({identifiantReferenceHorloge:uuid,heureServeur:z.string(),decalageHorlogeSecondes:z.number().int(),valableJusqua:z.string()}),checkpoints:z.array(point),revocations:z.array(z.object({badgeId:uuid})),revocationsComplete:z.literal(true),preparedAt:z.string(),sessionExpiresAt:z.string(),visualControlRequired:z.boolean(),publicKey:z.record(z.string(),z.unknown())})
const photosSchema=z.array(z.object({badge_id:uuid,full_name:z.string().min(1).max(200),class_name:z.string().max(120).nullable(),photo_version:uuid.nullable(),jpeg_base64:z.string().max(174764).nullable()})).max(25)
export type Point=z.infer<typeof point>
export type Service={id:string;agentId:string;schoolId:string;deviceId:string;point:Point;expiresAt:number;preparedAt:number;offset:number;reference:string;key:CryptoKey}
export type IdentiteChiffree={badgeId:string;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
type IdentiteDechiffree={fullName:string;className:string|null;version:string|null;jpegBase64:string|null}
type PortraitLegacy={badgeId:string;version:string;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
class PortraitStore extends Dexie{
  services!:Table<Service,string>;portraits!:Table<PortraitLegacy,string>;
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
  const db=magasin(s);try{await db.transaction('rw',db.services,db.identities,async()=>{await db.services.delete(s.id);await db.identities.clear()})}finally{db.close()}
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
/** Web Crypto est requis pour chiffrer les portraits conservés sur le terminal. */
export function exigerContexteSecurise():void{
  if(!globalThis.isSecureContext||!globalThis.crypto?.subtle)throw Error('secure-context-required')
}
export async function preparerService(db:SupabaseClient,agentId:string,schoolId:string,deviceId:string,pointId:string):Promise<Service>{
  exigerContexteSecurise()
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
  const identities:IdentiteChiffree[]=[];let after:string|null=null;
  for(let page=0;page<400;page++){
    const res=await db.rpc('lire_photos_controle',{p_device:deviceId,p_after:after,p_limit:25})
    if(res.error)throw res.error
    const rows=photosSchema.parse(res.data);
    for(const r of rows){if(Boolean(r.photo_version)!==Boolean(r.jpeg_base64))throw Error('photo');const iv=crypto.getRandomValues(new Uint8Array(12));const payload:IdentiteDechiffree={fullName:r.full_name,className:r.class_name,version:r.photo_version,jpegBase64:r.jpeg_base64};const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(r.badge_id)},key,new TextEncoder().encode(JSON.stringify(payload)));identities.push({badgeId:r.badge_id,iv,cipher})}
    if(rows.length<25)break
    const next=rows.at(-1)?.badge_id;if(!next||next===after||page===399)throw Error('pagination');after=next;
  }
  if(!serviceValide(s))throw Error('expired')
  const store=magasin(s);try{await store.remplacerPreparation(s,p.publicKey as JsonWebKey,p.revocations.map(x=>x.badgeId),identities)}finally{store.close()}
  const old=ancienMagasin(s);try{if(await Dexie.exists(old.name))await old.delete()}finally{old.close()}
  const metadata={id:s.id,agentId:s.agentId,schoolId:s.schoolId,deviceId:s.deviceId,point:s.point,expiresAt:s.expiresAt,preparedAt:s.preparedAt,offset:s.offset,reference:s.reference}
  try{localStorage.setItem(LAST,JSON.stringify(metadata))}catch(error){await effacerPortraits(s);throw error}return s
}
export async function lireIdentite(s:Service,badgeId:string){
  if(!serviceValide(s))return null
  const db=magasin(s);try{const row=await db.identities.get(badgeId);if(!row||!(await db.services.get(s.id)))return null;const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(badgeId)},s.key,row.cipher);const value=JSON.parse(new TextDecoder().decode(plain)) as IdentiteDechiffree;if(typeof value.fullName!=='string'||(value.className!==null&&typeof value.className!=='string')||(value.version!==null&&typeof value.version!=='string')||(value.jpegBase64!==null&&typeof value.jpegBase64!=='string'))return null;return {fullName:value.fullName,className:value.className,version:value.version,url:value.jpegBase64?URL.createObjectURL(new Blob([Uint8Array.from(atob(value.jpegBase64),c=>c.charCodeAt(0))],{type:'image/jpeg'})):null}}finally{db.close()}
}
