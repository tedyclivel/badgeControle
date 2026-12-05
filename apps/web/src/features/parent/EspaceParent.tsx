import {StatusBadge} from '../../design-system/StatusBadge'
import {useEffect,useRef,useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {ArrowLeft,ArrowRight,Bell,Clock3,LogOut,RefreshCw,School,Users} from 'lucide-react'
import {lireEnfants,lireHistorique,type Enfant} from './historique'
import './famille.css'
type Onglet='passages'|'anomalies'|'messages'
const anomalies:Record<string,string>={MISSING:'Passage manquant',OUTSIDE_WINDOW:'Passage hors créneau',UNEXPECTED_CHECKPOINT:'Point de contrôle inattendu',DUPLICATE_SCAN:'Passage répété',UNRELIABLE_CLOCK:'Heure à vérifier',QR_DUPLICATION:'Badge présenté plusieurs fois'}
const validation:Record<string,string>={ACCEPTED:'Validé',REJECTED:'Refusé',REVIEW:'À vérifier'}
const envois:Record<string,string>={PENDING:'En attente',SIMULATED:'Envoi simulé',SUPPRESSED:'Non envoyé',FAILED:'Non transmis'}
export default function EspaceParent({db,nom,deconnecter}:{readonly db:SupabaseClient;readonly nom:string;readonly deconnecter:()=>void}){
  const [params,setParams]=useSearchParams()
  const requested=params.get('enfant')
  const [enfants,setEnfants]=useState<Enfant[]|null>(null),[error,setError]=useState(''),[tab,setTab]=useState<Onglet>('passages'),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0)
  const [historyKey,setHistoryKey]=useState(''),[history,setHistory]=useState<Awaited<ReturnType<typeof lireHistorique>>|null>(null),[latest,setLatest]=useState<Awaited<ReturnType<typeof lireHistorique>>|null>(null),[historyError,setHistoryError]=useState('')
  useEffect(()=>{let active=true;void lireEnfants(db).then(x=>{if(active){setEnfants(x);setError('')}}).catch(()=>{if(active){setEnfants(null);setError('Votre espace est momentanément indisponible.')}});return()=>{active=false}},[db,refresh])
  const enfant=enfants?.find(e=>e.id===requested)??(!requested?enfants?.[0]:undefined)
  const selected=enfant?.id
  const selectionRef=useRef(selected);selectionRef.current=selected
  const [lecture,setLecture]=useState<string|null>(null)
  const activeKey=selected+':'+tab+':'+page+':'+refresh
  useEffect(()=>{let active=true;if(!selected)return;void Promise.all([lireHistorique(db,selected,page,tab),lireHistorique(db,selected,0,'passages')]).then(([h,l])=>{if(active){setHistory(h);setLatest(l);setHistoryKey(activeKey);setHistoryError('')}}).catch(()=>{if(active){setHistory(null);setLatest(null);setHistoryError('Impossible de charger cet historique.')}});return()=>{active=false}},[db,selected,page,tab,refresh,activeKey])
  useEffect(()=>{const timer=window.setInterval(()=>{if(document.visibilityState==='visible'&&navigator.onLine)setRefresh(x=>x+1)},60000);return()=>window.clearInterval(timer)},[])
  async function marquerLue(id:string){if(lecture)return;const enfantId=selectionRef.current;setLecture(id);try{const {data,error}=await db.rpc('marquer_notification_lue',{p_message:id});if(error||!data)throw Error('lecture');if(selectionRef.current===enfantId)setRefresh(x=>x+1)}catch{if(selectionRef.current===enfantId)setHistoryError('Impossible de confirmer la lecture. Actualisez votre espace.')}finally{setLecture(null)}}
  function changer(id:string){setHistory(null);setLatest(null);setPage(0);setHistoryError('');setParams({enfant:id})}
  function changerTab(t:Onglet){setHistory(null);setTab(t);setPage(0);setHistoryError('')}
  function changerPage(n:number){setHistory(null);setPage(n)}
  const format=(v:string|null)=>{if(!v)return 'Heure non confirmée';return new Intl.DateTimeFormat('fr-FR',{timeZone:enfant?.timezone??'Africa/Douala',dateStyle:'medium',timeStyle:'short'}).format(new Date(v))}
  const recent=historyKey===activeKey&&latest?.tab==='passages'?latest.rows.find(x=>x.validation_status==='ACCEPTED'&&x.clock_status!=='UNRELIABLE'&&x.effective_time):undefined
  return <div className="family-app"><header className="family-top"><strong>Passage</strong><span>Espace famille</span><button aria-label="Déconnexion" onClick={deconnecter}><LogOut size={17}/> <span>Déconnexion</span></button></header><main className="family-main">
    <div className="family-heading"><div><h1>Bonjour, {nom.split(' ')[0]}</h1><p>Retrouvez les informations de suivi de vos enfants.</p></div><button className="family-button" onClick={()=>{setEnfants(null);setHistory(null);setLatest(null);setRefresh(x=>x+1)}}><RefreshCw size={17}/> Actualiser</button></div>
    {error&&<p role="alert" className="family-notice">{error}</p>}{!enfants&&!error&&<p role="status">Chargement de votre espace…</p>}
    {enfants&&<div className="family-layout"><aside className="family-children"><h2><Users size={19}/> Mes enfants</h2>{enfants.length===0?<p>Aucun enfant rattaché. Contactez votre établissement.</p>:<nav aria-label="Choisir un enfant">{enfants.map(e=><button key={e.id} aria-current={e.id===selected?'true':undefined} onClick={()=>changer(e.id)}><span className="family-initials">{e.full_name.split(' ').slice(0,2).map(x=>x[0]).join('')}</span><span><strong>{e.full_name}</strong><small>{e.school_name}{e.class_name?' · '+e.class_name:''}</small></span><ArrowRight size={16}/></button>)}</nav>}</aside>
    <section className="family-content">{requested&&!enfant?<div className="family-panel"><h2>Enfant indisponible</h2><p>Vous n’avez pas accès à cet espace.</p>{enfants[0]&&<button className="family-button" onClick={()=>changer(enfants[0].id)}>Retour à mes enfants</button>}</div>:enfant&&<>
      <div className="family-student"><div><h2>{enfant.full_name}</h2><p><School size={17}/> {enfant.school_name}{enfant.class_name?' · '+enfant.class_name:''}</p></div></div>
      <div className="family-latest"><span>Dernier passage fiable enregistré</span>{recent?<><strong>{recent.checkpoint_label}</strong><p>{format(recent.effective_time)}</p></>:<p>Aucun passage fiable récent affiché.</p>}<small>Un passage enregistré ne garantit pas la présence pendant toute la journée.</small></div>
      <div className="family-panel"><nav className="family-tabs" aria-label="Historique">{([{id:'passages',label:'Passages',Icon:Clock3},{id:'anomalies',label:'Anomalies',Icon:School},{id:'messages',label:'Notifications',Icon:Bell}] as const).map(({id,label,Icon})=><button key={id} aria-current={tab===id?'page':undefined} onClick={()=>changerTab(id)}><Icon size={17}/>{label}</button>)}</nav>
      {historyError?<p role="alert">{historyError}</p>:!history||historyKey!==activeKey?<p role="status">Chargement de l’historique…</p>:<>
      {history.rows.length===0&&<p className="family-empty">Aucun élément dans cet historique.</p>}
      <ul className="family-timeline">{history.tab==='passages'?history.rows.map(r=><li key={r.id}><div><strong>{r.checkpoint_label}</strong><small>{r.checkpoint_type==='ENTRY'?'Entrée':r.checkpoint_type==='EXIT'?'Sortie':'Transport scolaire'}{r.control_mode==='MANUAL'?' · Contrôle manuel':''}</small><p>{r.clock_status==='UNRELIABLE'||!r.effective_time?'Heure à vérifier · reçu le '+format(r.server_received_at):format(r.effective_time)}</p></div><StatusBadge tone={r.validation_status==='ACCEPTED'?'success':r.validation_status==='REJECTED'?'error':'warning'}>{validation[r.validation_status]??'À vérifier'}</StatusBadge></li>):history.tab==='anomalies'?history.rows.map(r=><li key={r.id}><div><strong>{anomalies[r.type]??'Anomalie à vérifier'}</strong><p>Signalée le {format(r.detected_at)}</p>{r.resolved_at&&<p>Rectifiée le {format(r.resolved_at)}</p>}</div><StatusBadge tone={r.status==='RESOLVED'?'success':'warning'}>{r.status==='RESOLVED'?'Résolue':'À examiner'}</StatusBadge></li>):history.rows.map(r=><li key={r.id}><div><strong>{r.kind==='RECTIFICATION'?'Rectification':'Information de suivi'}</strong><p>{r.text}</p><small>{format(r.created_at)}</small>{r.status==='SIMULATED'&&<p>{r.read_at?'Lue':<button className="family-button" disabled={lecture!==null} onClick={()=>void marquerLue(r.id)}>Marquer comme lue</button>}</p>}</div><span className="family-state">{envois[r.status]??'À vérifier'}</span></li>)}</ul>
      <div className="family-pages"><button className="family-button" disabled={page===0} onClick={()=>changerPage(page-1)}><ArrowLeft size={16}/> Précédent</button><span>Page {page+1}</span><button className="family-button" disabled={!history.next} onClick={()=>changerPage(page+1)}>Suivant <ArrowRight size={16}/></button></div>
      </>}</div>
    </>}</section></div>}
  </main></div>
}
