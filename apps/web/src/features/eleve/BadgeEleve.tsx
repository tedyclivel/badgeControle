import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Link} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {QRCodeSVG} from 'qrcode.react'
import Dexie,{type Table} from 'dexie'
import {z} from 'zod'
import {InstallPWAPrompt} from '../agent/presentation/InstallPWAPrompt'
import {codeCourant,codesRestants,responseBadge,type Code} from './badge'
import './badge.css'
type Acces={id:string;token:string;expiresAt:string;codes:Code[];downloadedAt:number}
class BadgeStore extends Dexie{sessions!:Table<Acces,string>;constructor(){super('passage-badge-eleve');this.version(1).stores({sessions:'id'})}}
const store=new BadgeStore()
const activation=z.object({sessionToken:z.string().regex(/^[a-f0-9]{64}$/),expiresAt:z.string()})
export default function BadgeEleve({db}:{db:SupabaseClient}){
  const [acces,setAcces]=useState<Acces|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(Date.now()),[online,setOnline]=useState(navigator.onLine)
  const current=useRef<Acces|null>(null),inflight=useRef(false),generation=useRef(0)
  async function enregistrer(a:Acces|null){current.current=a;setAcces(a);if(a)await store.sessions.put(a);else await store.sessions.clear()}
  useEffect(()=>{let active=true;void store.sessions.get('current').then(a=>{if(!active)return;if(a&&Date.parse(a.expiresAt)>Date.now()){const next={...a,codes:codesRestants(a.codes,Date.now())};current.current=next;setAcces(next);void store.sessions.put(next)}else void store.sessions.clear();setReady(true)}).catch(()=>{if(active){setReady(true);setError('Stockage indisponible sur cet appareil.')}});return()=>{active=false}},[])
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);const on=()=>setOnline(true),off=()=>setOnline(false);window.addEventListener('online',on);window.addEventListener('offline',off);return()=>{clearInterval(t);window.removeEventListener('online',on);window.removeEventListener('offline',off)}},[])
  async function actualiser(a:Acces){
    if(inflight.current||!navigator.onLine)return
    inflight.current=true;setBusy(true);setError('');const g=generation.current
    try{
      const {data,error}=await db.functions.invoke('badge_eleve',{body:{action:'BADGE',token:a.token,quantite:12}})
      if(g!==generation.current)return
      if(error){const status=(error as {context?:{status?:number}}).context?.status;if(status===403){await enregistrer(null);setError('Votre accès n’est plus disponible. Demandez une activation à votre établissement.');return}throw error}
      const codes=codesRestants(responseBadge.parse(data).codes,Date.now())
      await enregistrer({...a,codes,downloadedAt:Date.now()})
    }catch{if(g===generation.current)setError('Renouvellement indisponible. Les codes déjà téléchargés restent utilisables jusqu’à leur expiration.')}
    finally{inflight.current=false;setBusy(false)}
  }
  useEffect(()=>{if(!ready||!acces)return;if(Date.parse(acces.expiresAt)<=now){generation.current++;void enregistrer(null);setError('Votre accès a expiré. Demandez une nouvelle activation.');return}
    if(online&&now-acces.downloadedAt>60_000&&!inflight.current){const timer=setTimeout(()=>{void actualiser(acces)},1000);return()=>clearTimeout(timer)}
  // L'état de session et l'horloge pilotent les renouvellements.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,acces,online,Math.floor(now/15000)])
  async function activer(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');const token=new URLSearchParams(window.location.hash.slice(1)).get('jeton')??'';const pin=String(new FormData(e.currentTarget).get('pin')).trim();try{const {data,error}=await db.functions.invoke('badge_eleve',{body:{action:'ACTIVER',token,pin}});if(error)throw error;const s=activation.parse(data);const a={id:'current',token:s.sessionToken,expiresAt:s.expiresAt,codes:[],downloadedAt:0};await enregistrer(a);window.history.replaceState(null,'',window.location.pathname+window.location.search);await actualiser(a)}catch{setError('Activation impossible. Vérifiez le code à 4 chiffres et votre connexion. Après cinq essais, demandez une nouvelle fiche.')}finally{setBusy(false)}}
  async function fermer(){if(!acces)return;generation.current++;setBusy(true);let failed=false;try{const {error}=await db.functions.invoke('badge_eleve',{body:{action:'FERMER',token:acces.token}});failed=!!error}catch{failed=true}finally{await enregistrer(null);setBusy(false);if(failed)setError('Accès effacé sur cet appareil. La révocation à distance n’a pas été confirmée : contactez votre établissement.')}}
  const code=acces&&Date.parse(acces.expiresAt)>now?codeCourant(acces.codes,now):undefined
  const lienActivation=/^[a-f0-9]{64}$/.test(new URLSearchParams(window.location.hash.slice(1)).get('jeton')??'')
  return <div className="student-badge"><header><Link to="/">Passage</Link><span>Mon badge</span></header><main>
    {!ready?<p role="status">Ouverture…</p>:!acces?<><h1>Activer mon badge</h1>{lienActivation?<><p>Saisissez le code à 4 chiffres de votre fiche personnelle.</p><form onSubmit={activer}><label>Code d’activation<input name="pin" type="text" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="one-time-code" required /></label><button disabled={busy||!online}>Activer</button></form></>:<p>Cette interface ne possède pas encore de fiche d’activation. Depuis l’espace Responsable, générez une fiche puis choisissez « Ouvrir le parcours élève sur cet ordinateur », ou scannez son QR avec le téléphone de l’élève.</p>}</>:<>
    <h1>Mon badge</h1><InstallPWAPrompt/><p className="badge-network">{online?'Connexion disponible':'Hors ligne'}</p>
    {code?<><div className="badge-qr"><QRCodeSVG value={JSON.stringify({donnees:code.donnees_signees,signatureBase64:code.signature_base64})} size={280} level="L" marginSize={4}/></div><p><strong>Présentez votre badge à l’agent.</strong></p><p>Renouvellement dans {Math.max(0,Math.ceil((Date.parse(code.valable_jusqu_a)-now)/1000))} secondes.</p></>:<p role="status">Aucun badge valable disponible. Connectez-vous pour actualiser ou contactez votre établissement.</p>}
    <button disabled={busy||!online} onClick={()=>void actualiser(acces)}>Actualiser mon badge</button><button className="badge-secondary" disabled={busy} onClick={()=>void fermer()}>Fermer mon accès</button></>}
    {error&&<p role="alert">{error}</p>}
  </main></div>
}
