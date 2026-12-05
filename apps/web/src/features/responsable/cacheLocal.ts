import Dexie,{type Table} from 'dexie'
import type {Donnees} from './depot'
const CLE='passage:responsable:cache:v1'
type Instantane={data:Donnees;updatedAt:Date}
type Entree={id:string;account:string;school:string;expiresAt:number;updatedAt:number;key:CryptoKey;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer}
class CacheResponsable extends Dexie{
  snapshots!:Table<Entree,string>
  constructor(){super('passage-responsable-local-v1');this.version(1).stores({snapshots:'id,account,expiresAt'})}
}
function identifiant(creer=false){
  try{let id=sessionStorage.getItem(CLE);if(!id&&creer){id=crypto.randomUUID();sessionStorage.setItem(CLE,id)}return id}catch{return null}
}
export async function effacerCacheResponsable(account?:string){
  const id=identifiant();try{sessionStorage.removeItem(CLE)}catch{/* stockage indisponible */}
  if(!id&&!account)return
  const db=new CacheResponsable()
  try{if(id)await db.snapshots.delete(id);if(account)await db.snapshots.where('account').equals(account).delete()}finally{db.close()}
}
const aad=(id:string,account:string,school:string,expiresAt:number)=>new TextEncoder().encode(JSON.stringify([id,account,school,expiresAt]))
export async function memoriserDashboard(account:string,school:string,data:Donnees,updatedAt:Date,expiresAt:number,autorise:()=>boolean){
  if(!globalThis.isSecureContext||!globalThis.crypto?.subtle||!autorise())return
  const id=identifiant(true);if(!id)return
  expiresAt=Math.min(expiresAt,updatedAt.getTime()+900000);if(expiresAt<=Date.now())return
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const iv=crypto.getRandomValues(new Uint8Array(12))
  // Le cache ne contient ni PIN, ni portrait, ni contact parental, ni secret Auth.
  const minimal={...data,eleves:data.eleves.map(e=>({...e,school_reference:null})),exceptions:data.exceptions.map(e=>({...e,reason:null}))}
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id,account,school,expiresAt)},key,new TextEncoder().encode(JSON.stringify(minimal)))
  if(!autorise()||identifiant()!==id)return
  const db=new CacheResponsable()
  try{
    await db.snapshots.where('expiresAt').belowOrEqual(Date.now()).delete()
    await db.snapshots.put({id,account,school,expiresAt,updatedAt:updatedAt.getTime(),key,iv,cipher})
    if(!autorise()||identifiant()!==id)await db.snapshots.delete(id)
  }finally{db.close()}
}
export async function lireDashboardLocal(account:string,school:string,expiresAt:number):Promise<Instantane|null>{
  const id=identifiant();if(!id||expiresAt<=Date.now()||!globalThis.crypto?.subtle)return null
  const db=new CacheResponsable()
  try{
    const v=await db.snapshots.get(id)
    if(!v||v.account!==account||v.school!==school||Date.now()>=Math.min(v.expiresAt,expiresAt)||Date.now()<v.updatedAt)return null
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:v.iv,additionalData:aad(id,account,school,v.expiresAt)},v.key,v.cipher)
    if(identifiant()!==id||Date.now()>=Math.min(v.expiresAt,expiresAt))return null
    return {data:JSON.parse(new TextDecoder().decode(plain)) as Donnees,updatedAt:new Date(v.updatedAt)}
  }catch{return null}finally{db.close()}
}
