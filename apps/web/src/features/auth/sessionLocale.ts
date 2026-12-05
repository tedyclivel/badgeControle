import type {Session,SupabaseClient} from '@supabase/supabase-js'
import {dernierService,effacerPortraits,serviceValide} from '../agent/application/preparation'
import {effacerEspaceLocal} from './accesLocal'
import {effacerCacheResponsable} from '../responsable/cacheLocal'
const BLOCK='passage:auth:closed', ACCOUNT='passage:auth:last-account', EXPIRY='passage:auth:expires-at'
export function expirationLocale(id:string){try{return !sessionFermee()&&localStorage.getItem(ACCOUNT)===id?Number(localStorage.getItem(EXPIRY)??0):0}catch{return 0}}
export function compteLocalAutorise(){try{const id=localStorage.getItem(ACCOUNT);return id&&expirationLocale(id)>Date.now()?id:null}catch{return null}}
export const SESSION_EVENT='passage:auth:changed'
export const sessionFermee=()=>localStorage.getItem(BLOCK)==='1'
export function ouvrirSession(session:Session){
  localStorage.removeItem(BLOCK)
  sessionStorage.removeItem('passage:logout:notice')
  adopterSession(session)
  window.dispatchEvent(new Event(SESSION_EVENT))
}
export function adopterSession(session:Session){
  if(sessionFermee())return
  const last=dernierService()
  if(last&&last.agentId!==session.user.id)void effacerPortraits(last).catch(()=>{})
  const previous=localStorage.getItem(ACCOUNT)
  if(previous&&previous!==session.user.id){effacerEspaceLocal();void effacerCacheResponsable(previous).catch(()=>{})}
  localStorage.setItem(ACCOUNT,session.user.id)
  localStorage.setItem(EXPIRY,String((session.expires_at??0)*1000))
}
export function agentLocalAutorise(horsLigne=!navigator.onLine){
  const last=dernierService()
  return !sessionFermee()&&horsLigne&&last&&last.agentId===localStorage.getItem(ACCOUNT)&&serviceValide(last)?last:null
}
export function invaliderSession(){
  const previous=localStorage.getItem(ACCOUNT)
  localStorage.removeItem(ACCOUNT);localStorage.removeItem(EXPIRY)
  effacerEspaceLocal();void effacerCacheResponsable(previous??undefined).catch(()=>{})
  const last=dernierService()
  if(last)void effacerPortraits(last).catch(()=>{})
}
// Ne jamais rouvrir une session bloquée par une déconnexion locale.
export async function reprendreDeconnexion(db:SupabaseClient){
  if(!sessionFermee())return
  const {error}=await db.auth.signOut({scope:'local'})
  if(error&&error.name!=='AuthSessionMissingError')throw error
  sessionStorage.removeItem('passage:logout:notice')
}
export async function deconnecterSession(db:SupabaseClient){
  localStorage.setItem(BLOCK,'1');invaliderSession()
  window.dispatchEvent(new Event(SESSION_EVENT))
  try{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error}
  catch{sessionStorage.setItem('passage:logout:notice','Accès fermé sur cet appareil. La fermeture à distance n’a pas été confirmée.');window.dispatchEvent(new Event(SESSION_EVENT))}
}
