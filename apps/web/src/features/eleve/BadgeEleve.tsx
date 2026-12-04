import {StatusBadge} from '../../design-system/StatusBadge'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Link} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {QRCodeSVG} from 'qrcode.react'
import Dexie,{type Table} from 'dexie'
import {z} from 'zod'
import {InstallPWAPrompt} from '../agent/presentation/InstallPWAPrompt'
import {codeCourant,codesRestants,responseBadge,type Code} from './badge'
import {AuthLayout,AuthSubmit} from '../auth/AuthLayout'
import './badge.css'
type Acces={id:string;token:string;expiresAt:string;codes:Code[];downloadedAt:number;serverOffsetMs:number}
class BadgeStore extends Dexie{sessions!:Table<Acces,string>;constructor(){super('passage-badge-eleve');this.version(1).stores({sessions:'id'})}}
const store=new BadgeStore()
const activation=z.object({sessionToken:z.string().regex(/^[a-f0-9]{64}$/),expiresAt:z.string()})
export default function BadgeEleve({db}:{db:SupabaseClient}){
  const [acces,setAcces]=useState<Acces|null>(null),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[now,setNow]=useState(Date.now()),[online,setOnline]=useState(navigator.onLine)
  const current=useRef<Acces|null>(null),inflight=useRef(false),generation=useRef(0)
  async function enregistrer(a:Acces|null){current.current=a;setAcces(a);if(a)await store.sessions.put(a);else await store.sessions.clear()}
  useEffect(()=>{let active=true;void store.sessions.get('current').then(a=>{if(!active)return;if(a&&Date.parse(a.expiresAt)>Date.now()+(Number.isFinite(a.serverOffsetMs)?a.serverOffsetMs:0)){const next={...a,serverOffsetMs:Number.isFinite(a.serverOffsetMs)?a.serverOffsetMs:0,codes:codesRestants(a.codes,Date.now()+(Number.isFinite(a.serverOffsetMs)?a.serverOffsetMs:0))};current.current=next;setAcces(next);void store.sessions.put(next)}else void store.sessions.clear();setReady(true)}).catch(()=>{if(active){setReady(true);setError('Stockage indisponible sur cet appareil.')}});return()=>{active=false}},[])
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);const on=()=>setOnline(true),off=()=>setOnline(false);window.addEventListener('online',on);window.addEventListener('offline',off);return()=>{clearInterval(t);window.removeEventListener('online',on);window.removeEventListener('offline',off)}},[])
  async function actualiser(a:Acces){
    if(inflight.current||!navigator.onLine)return
    inflight.current=true;setBusy(true);setError('');const g=generation.current
    try{
      const requestStarted=Date.now();const {data,error}=await db.functions.invoke('badge_eleve',{body:{action:'BADGE',token:a.token,quantite:360}});const requestEnded=Date.now()
      if(g!==generation.current)return
      if(error){const status=(error as {context?:{status?:number}}).context?.status;if(status===403){await enregistrer(null);setError('Votre accès n’est plus disponible. Demandez une activation à votre établissement.');return}throw error}
      const response=responseBadge.parse(data),serverTime=Date.parse(response.heureServeur)
      if(!Number.isFinite(serverTime))throw Error('server-time')
      const serverOffsetMs=serverTime-(requestStarted+requestEnded)/2
      if(Math.abs(serverOffsetMs)>86400000)throw Error('server-clock')
      const codes=codesRestants(response.codes,requestEnded+serverOffsetMs)
      await enregistrer({...a,codes,downloadedAt:requestEnded,serverOffsetMs})
    }catch{if(g===generation.current)setError('Renouvellement indisponible. Les codes déjà téléchargés restent utilisables jusqu’à leur expiration.')}
    finally{inflight.current=false;setBusy(false)}
  }
  useEffect(()=>{if(!ready||!acces)return;if(Date.parse(acces.expiresAt)<=now+(acces.serverOffsetMs??0)){generation.current++;void enregistrer(null);setError('Votre accès a expiré. Demandez une nouvelle activation.');return}
    if(online&&codesRestants(acces.codes,now+(acces.serverOffsetMs??0)).length<=36&&!inflight.current){const timer=setTimeout(()=>{void actualiser(acces)},250);return()=>clearTimeout(timer)}
  // L'état de session et l'horloge pilotent les renouvellements.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ready,acces,online,Math.floor(now/15000)])
  const [pin,setPin]=useState('')
  const activating=useRef(false)
  async function activer(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(activating.current||!/^(\d{12}|\d{16})$/.test(pin))return;
    activating.current=true;setBusy(true);setError('');
    try{
      const {data,error}=await db.functions.invoke('badge_eleve',{body:{action:'ACTIVER',pin}})
      if(error){const status=(error as {context?:{status?:number}}).context?.status;
        setError(status===429?'Trop de tentatives. Réessayez dans une minute.':status===403?'PIN incorrect, expiré ou déjà utilisé. Demandez un nouveau PIN à votre établissement.':'Activation indisponible. Vérifiez votre connexion et réessayez.');return}
      const session=activation.parse(data);const a={id:'current',token:session.sessionToken,expiresAt:session.expiresAt,codes:[],downloadedAt:0,serverOffsetMs:0};
      await enregistrer(a);setPin('');await actualiser(a)
    }catch{setError('Activation indisponible. Vérifiez votre connexion et réessayez.')}
    finally{activating.current=false;setBusy(false)}
  }
  async function fermer(){if(!acces)return;generation.current++;setBusy(true);let failed=false;try{const {error}=await db.functions.invoke('badge_eleve',{body:{action:'FERMER',token:acces.token}});failed=!!error}catch{failed=true}finally{await enregistrer(null);setBusy(false);if(failed)setError('Accès effacé sur cet appareil. La révocation à distance n’a pas été confirmée : contactez votre établissement.')}}
  const heureBadge=now+(acces?.serverOffsetMs??0)
  const code=acces&&Date.parse(acces.expiresAt)>heureBadge?codeCourant(acces.codes,heureBadge):undefined
  if(!ready||!acces)return <AuthLayout scene="badge" title="Activer mon badge" description="Saisissez le PIN remis par votre établissement." nav={<Link to="/">Accueil</Link>}>{!ready?<p role="status">Ouverture…</p>:<form onSubmit={activer}><label>Code PIN<input name="pin" type="text" inputMode="numeric" value={pin.match(/.{1,4}/g)?.join(' ')??''} onChange={e=>setPin(e.target.value.replace(/\D/g,'').slice(0,16))} placeholder="0000 0000 0000" autoComplete="one-time-code" required/></label><AuthSubmit busy={busy} disabled={!online||![12,16].includes(pin.length)}>Activer mon badge</AuthSubmit>{!online&&<p role="status">Connectez-vous à Internet pour activer votre badge.</p>}</form>}{error&&<p role="alert">{error}</p>}</AuthLayout>
  return <div className="student-badge"><header><Link to="/">Passage</Link><span>Mon badge</span></header><main><>
    <h1>Mon badge</h1><InstallPWAPrompt/><p className="badge-network" role="status"><StatusBadge tone={online?'success':'warning'}>{online?'Connexion disponible':'Hors ligne'}</StatusBadge></p>
    {code?<><div className="badge-qr"><QRCodeSVG title="Badge numérique personnel à présenter à un agent" value={JSON.stringify({donnees:code.donnees_signees,signatureBase64:code.signature_base64})} size={280} level="L" marginSize={4}/></div><p><strong>Présentez votre badge à l’agent.</strong></p><p className="badge-countdown">Renouvellement dans <strong>{Math.max(0,Math.ceil((Date.parse(code.valable_jusqu_a)-heureBadge)/1000))} s</strong></p></>:<p role="status">Aucun badge valable disponible. Connectez-vous pour actualiser ou contactez votre établissement.</p>}
    <button disabled={busy||!online} onClick={()=>void actualiser(acces)}>{busy?'Actualisation…':'Actualiser mon badge'}</button><button className="badge-secondary" disabled={busy} onClick={()=>void fermer()}>Fermer mon accès</button></>
    {error&&<p role="alert">{error}</p>}
  </main></div>
}
