import {useCallback,useEffect,useRef,useState} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {Donnees} from '../depot'
import {readBadgeActivations,renewBadgePin,replaceBadge,type ActivationState,type IssuedPin} from '../infrastructure/badgeActivation'
import {StatusBadge,type StatusTone} from '../../../design-system/StatusBadge'
import {RegistryTable} from './RegistryTable'
import {StudentDetails} from './StudentDetails'
import {DetailDialog} from './DetailDialog'
import {ActivationPin,ActivationTools,type Activation} from './ActivationBatch'
import {messageErreurGestion} from '../erreurGestion'

const labels:Record<ActivationState['activation_status'],{label:string;tone:StatusTone}>={
  BLOCKED:{label:'Bloqué',tone:'error'},
  ACTIVATED:{label:'Activé',tone:'success'},
  NOT_ISSUED:{label:'PIN non généré',tone:'neutral'},
  CANCELLED:{label:'PIN annulé',tone:'warning'},
  SESSION_CLOSED:{label:'Accès fermé ou expiré',tone:'warning'},
  EXPIRED:{label:'PIN expiré',tone:'warning'},
  PENDING:{label:'En attente d’activation',tone:'info'}
}
const badgeLabels:Record<string,string>={ACTIVE:'Actif',SUSPENDED:'Suspendu',LOST:'Perdu',REVOKED:'Révoqué'}
export function BadgeRegistry({db,school,data,onIssued,disabled,items,onMessage,onSelect,onChanged}:{db:SupabaseClient;school:string;data:Donnees;onIssued:(pin:IssuedPin)=>void;disabled:boolean;items:Activation[];onMessage:(message:string,error:boolean)=>void;onSelect?:(students:string[])=>void;onChanged:()=>void}){
  const [states,setStates]=useState<ActivationState[]|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState<string|null>(null),[filter,setFilter]=useState(''),[busy,setBusy]=useState(false)
  const [showStudent,setShowStudent]=useState(false)
  const lock=useRef(false),sequence=useRef(0)
  const refresh=useCallback(async()=>{
    const request=++sequence.current
    setLoading(true)
    try{const result=await readBadgeActivations(db,school);if(request===sequence.current){setStates(result);setError('')}}
    catch{if(request===sequence.current){setStates(null);setError('Impossible de lire les états d’activation. Réessayez.')}}
    finally{if(request===sequence.current)setLoading(false)}
  },[db,school])
  useEffect(()=>{void refresh();return()=>{sequence.current++}},[refresh,data])
  const byId=new Map(states?.map(s=>[s.badge_id,s]))
  const badge=data.badges.find(b=>b.id===selected),state=badge?byId.get(badge.id):undefined
  const available=items.filter(a=>Date.parse(a.expires_at)>Date.now()&&(!byId.has(a.badge_id)||(byId.get(a.badge_id)?.activation_status==='PENDING'&&Date.parse(byId.get(a.badge_id)?.pin_expires_at??'')===Date.parse(a.expires_at))))
  const pin=available.find(a=>a.badge_id===selected)
  const student=(id:string)=>data.eleves.find(s=>s.id===id)
  const name=(id:string)=>student(id)?.full_name??'Élève'
  const className=(id:string)=>data.classes.find(c=>c.id===student(id)?.class_id)?.name??'Sans classe'
  const date=(value:string|null|undefined)=>value?new Date(value).toLocaleString('fr-FR',{timeZone:data.ecole.timezone,dateStyle:'short',timeStyle:'short'}):'—'
  function status(id:string){
    const value=byId.get(id)
    return value?<StatusBadge tone={labels[value.activation_status].tone}>{labels[value.activation_status].label}</StatusBadge>:<StatusBadge>{loading?'Chargement…':'Non disponible'}</StatusBadge>
  }
  async function renew(){
    if(!badge||lock.current||disabled||badge.status!=='ACTIVE'||!student(badge.student_id)?.active)return
    if(!window.confirm('Générer un nouveau PIN ? L’ancien PIN et l’accès actuel de cet élève seront annulés.'))return
    lock.current=true;setBusy(true);setError('')
    try{const pin=await renewBadgePin(db,badge.id);onIssued(pin);setStates(null);void refresh()}
    catch(e){setError(messageErreurGestion(e))}
    finally{setBusy(false);lock.current=false}
  }
  async function changeStatus(next:'ACTIVE'|'SUSPENDED'|'LOST'|'REVOKED'){
    if(!badge||lock.current||disabled)return
    const label=badgeLabels[next]
    if(!window.confirm('Modifier le badge de '+name(badge.student_id)+' : '+label+' ?'+(next==='REVOKED'?' Cette opération est définitive.':'')))return
    lock.current=true;setBusy(true);setError('')
    try{
      const {error}=await db.rpc('modifier_etat_badge',{identifiant_badge:badge.id,nouvel_etat:next})
      if(error)throw error
      setSelected(null);setStates(null);onChanged();void refresh()
    }catch(e){setError(messageErreurGestion(e))}
    finally{setBusy(false);lock.current=false}
  }
  async function reissue(){
    if(!badge||lock.current||disabled||!student(badge.student_id)?.active)return
    if(badge.status==='REVOKED'&&data.badges.some(b=>b.student_id===badge.student_id&&b.status!=='REVOKED'))return
    if(!window.confirm('Réémettre le badge de '+name(badge.student_id)+' ? L’ancien badge sera définitivement révoqué.'))return
    lock.current=true;setBusy(true);setError('')
    try{const pin=await replaceBadge(db,badge.student_id);setSelected(null);onIssued(pin);setStates(null);void refresh()}
    catch(e){setError(messageErreurGestion(e))}
    finally{setBusy(false);lock.current=false}
  }
  return <>
    <ActivationTools items={available} name={name} onMessage={onMessage}/>
    {error&&!selected&&<p role="alert" className="gestion-feedback erreur">{error}</p>}
    <RegistryTable title="Registre des badges" selectionActions={onSelect?[{label:"Renouveler les PIN sélectionnés",disabled:busy||disabled,run:ids=>onSelect(data.badges.filter(b=>ids.includes(b.id)&&b.status==="ACTIVE"&&student(b.student_id)?.active).map(b=>b.student_id))}]:undefined} selectionUniverse={data.badges.filter(b=>b.status==="ACTIVE"&&student(b.student_id)?.active).map(b=>b.id)} columns={['Élève','Classe','État du badge','Activation','Expiration du PIN','Actions']} filters={<><label>Activation<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Tous les états</option>{Object.entries(labels).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></label><button type="button" disabled={loading||busy} onClick={()=>void refresh()}>{loading?'Actualisation…':'Actualiser les états'}</button></>} rows={[...data.badges].sort((a,b)=>Number(available.some(x=>x.badge_id===b.id))-Number(available.some(x=>x.badge_id===a.id))||(Date.parse(byId.get(b.id)?.pin_expires_at??'')||0)-(Date.parse(byId.get(a.id)?.pin_expires_at??'')||0)||a.id.localeCompare(b.id)).filter(b=>!filter||byId.get(b.id)?.activation_status===filter).map(b=>({id:b.id,selectable:b.status==='ACTIVE'&&!!student(b.student_id)?.active,onOpen:()=>setSelected(b.id),search:name(b.student_id)+' '+className(b.student_id)+' '+(student(b.student_id)?.school_reference??'')+' '+(labels[byId.get(b.id)?.activation_status??'NOT_ISSUED'].label),cells:[name(b.student_id),className(b.student_id),<StatusBadge tone={b.status==='ACTIVE'?'success':'neutral'}>{badgeLabels[b.status]??'À vérifier'}</StatusBadge>,status(b.id),date(byId.get(b.id)?.pin_expires_at),<button key="view" type="button" onClick={()=>setSelected(b.id)}>Voir le badge</button>]}))}/>
    {badge&&!showStudent&&<DetailDialog title={'Badge de '+name(badge.student_id)} onClose={()=>{if(!busy)setSelected(null)}}><dl className="rd-record-details"><div><dt>Élève</dt><dd><button className="rd-detail-link" onClick={()=>setShowStudent(true)}>{name(badge.student_id)}</button></dd></div><div><dt>Classe</dt><dd>{className(badge.student_id)}</dd></div><div><dt>État du badge</dt><dd>{badgeLabels[badge.status]??'À vérifier'}</dd></div><div><dt>Activation</dt><dd>{status(badge.id)}</dd></div><div><dt>Expiration du PIN</dt><dd>{date(state?.pin_expires_at)}</dd></div><div><dt>Activé le</dt><dd>{date(state?.activated_at)}</dd></div><div><dt>Accès valable jusqu’au</dt><dd>{date(state?.session_expires_at)}</dd></div></dl>{pin?<ActivationPin item={pin} name={name(badge.student_id)} onMessage={onMessage}/>:<p>Le badge reste enregistré. Le PIN n’est affiché qu’à sa génération. S’il est perdu, créez-en un nouveau.</p>}{error&&<p role="alert">{error}</p>}<button type="button" disabled={busy||disabled||badge.status!=='ACTIVE'||!student(badge.student_id)?.active} onClick={()=>void renew()}>{busy?'Génération…':'Générer un nouveau PIN'}</button><section className="rd-related"><h3>Cycle de vie du badge</h3><div className="rd-selection-toolbar">{badge.status==='ACTIVE'&&<button disabled={busy||disabled} onClick={()=>void changeStatus('SUSPENDED')}>Suspendre</button>}{badge.status==='SUSPENDED'&&student(badge.student_id)?.active&&<button disabled={busy||disabled} onClick={()=>void changeStatus('ACTIVE')}>Réactiver</button>}{['ACTIVE','SUSPENDED'].includes(badge.status)&&<button disabled={busy||disabled} onClick={()=>void changeStatus('LOST')}>Déclarer perdu</button>}{badge.status!=='REVOKED'&&<button disabled={busy||disabled} onClick={()=>void changeStatus('REVOKED')}>Révoquer</button>}{student(badge.student_id)?.active&&(badge.status!=='REVOKED'||!data.badges.some(b=>b.student_id===badge.student_id&&b.status!=='REVOKED'))&&<button disabled={busy||disabled} onClick={()=>void reissue()}>Réémettre le badge</button>}</div><p className="rd-detail-note">La réémission invalide l’ancien badge. Renouveler le PIN ne remplace pas le badge.</p></section></DetailDialog>}
    {badge&&showStudent&&student(badge.student_id)&&<StudentDetails data={data} student={student(badge.student_id)!} onClose={()=>setShowStudent(false)}/>}
  </>
}
