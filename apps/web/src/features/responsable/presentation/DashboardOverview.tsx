import {useMemo,useState} from 'react'
import {RefreshCw,ArrowRight} from 'lucide-react'
import type {Donnees} from '../depot'
import {indicateurs} from '../indicateurs'
import {OperationalCalendar} from './OperationalCalendar'
import {DashboardRail} from './DashboardRail'
import type {PageResponsable} from './navigationResponsable'

export type OuvrirRubrique=(page:PageResponsable,action?:string)=>void
const labels:Record<string,string>={ACCEPTED:'Validé',REJECTED:'Refusé',REVIEW:'À vérifier',RECEIVED:'Reçu',PROCESSED:'Traité'}
function Statut({value}:{value:string}){
  const tone=['ACCEPTED','PROCESSED'].includes(value)?'ok':value==='REJECTED'?'alerte':'attente'
  return <span className={'rd-tag '+tone}>{labels[value]??'À vérifier'}</span>
}
export function DashboardOverview({data,onPage,updatedAt,refreshing,onRefresh}:{data:Donnees;onPage:OuvrirRubrique;updatedAt:Date|null;refreshing:boolean;onRefresh:()=>void}){
  const [classe,setClasse]=useState(''),[jours,setJours]=useState(7)
  const v=useMemo(()=>indicateurs(data,classe,jours,updatedAt??new Date()),[data,classe,jours,updatedAt])
  const students=new Map(data.eleves.map(e=>[e.id,e])),classes=new Map(data.classes.map(c=>[c.id,c.name])),points=new Map(data.points.map(p=>[p.id,p.label]))
  const scoped=useMemo(()=>new Set(data.eleves.filter(e=>!classe||e.class_id===classe).map(e=>e.id)),[data.eleves,classe])
  const date=new Intl.DateTimeFormat('fr-FR',{timeZone:data.ecole.timezone,dateStyle:'medium',timeStyle:'short'})
  const cards=[{label:'Élèves inscrits',value:v.inscrits,scope:'Effectif actif actuel',tone:'pink',page:'eleves'},{label:'Élèves contrôlés',value:v.presents,scope:'Passage fiable aujourd’hui',tone:'yellow',page:'passages'},{label:'Passages validés',value:v.passagesValidesAujourdhui,scope:'Aujourd’hui · heure fiable',tone:'blue',page:'passages'}] as const
  return <section className="rd-overview" aria-label="Vue opérationnelle">
    <div className="rd-overview-toolbar">
      <div><strong>{data.ecole.name}</strong><span>{v.jourCourant} · {data.ecole.timezone}</span></div>
      <div className="rd-overview-controls">
        <label><span className="rd-visually-hidden">Classe</span><select value={classe} onChange={e=>setClasse(e.target.value)}><option value="">Toutes les classes</option>{data.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label><span className="rd-visually-hidden">Période des événements</span><select value={jours} onChange={e=>setJours(Number(e.target.value))}>{[7,14,30].map(n=><option key={n} value={n}>{n} derniers jours</option>)}</select></label>
        <button type="button" aria-label="Actualiser les données" title="Actualiser les données" disabled={refreshing} onClick={onRefresh}><RefreshCw size={16}/></button>
      </div>
    </div>
    <p className="rd-freshness" role="status">{refreshing?'Actualisation en cours…':updatedAt?'Mis à jour le '+date.format(updatedAt):'Données chargées'} · Les passages non transmis ne sont pas inclus.</p>
    <div className="rd-overview-layout">
      <div className="rd-overview-main">
        <div className="rd-kpis">{cards.map(c=><article key={c.label} className={'rd-kpi rd-kpi-'+c.tone}><div><h2>{c.label}</h2><button type="button" aria-label={'Consulter : '+c.label} onClick={()=>onPage(c.page)}><ArrowRight size={15}/></button></div><strong>{c.value}</strong><small>{c.scope}</small></article>)}</div>
        <div className="rd-attention-strip" aria-label="Points de vigilance">
          <button onClick={()=>onPage('anomalies')}><span>Passages manquants <small>Aujourd’hui</small></span><b>{v.manquantsAujourdhui}</b></button>
          <button onClick={()=>onPage('passages')}><span>Entrées tardives <small>Aujourd’hui</small></span><b>{v.retardsAujourdhui}</b></button>
          <button onClick={()=>onPage('anomalies')}><span>Anomalies ouvertes <small>{jours} derniers jours</small></span><b>{v.anomaliesOuvertes}</b></button>
        </div>
        <OperationalCalendar data={data} today={v.jourCourant} studentIds={scoped}/>
        <section className="rd-card rd-passage-preview">
          <div className="rd-card-head"><div><h2>Passages récents</h2><small>{jours} derniers jours · {v.passages.length} reçus</small></div><button type="button" onClick={()=>onPage('passages')}>Tout voir <ArrowRight size={14}/></button></div>
          <div className="rd-table-scroll" tabIndex={0} role="region" aria-label="Passages récents"><table><thead><tr>{['Élève','Point','Heure retenue','Validation','Synchronisation'].map(t=><th key={t} scope="col">{t}</th>)}</tr></thead><tbody>{v.passages.slice(0,5).map(p=>{
            const s=students.get(p.student_id),name=s?.full_name??'Élève'
            return <tr key={p.id}><td><div className="rd-person-cell"><span className="rd-person-initial" aria-hidden="true">{name.slice(0,1)}</span><div><strong>{name}</strong><small>{classes.get(s?.class_id??'')??'Sans classe'}</small></div></div></td><td>{points.get(p.checkpoint_id)??'—'}</td><td>{p.effective_time?date.format(new Date(p.effective_time)):'Non établie'}</td><td><Statut value={p.validation_status}/></td><td><Statut value={p.sync_status}/></td></tr>
          })}</tbody></table></div>
          {!v.passages.length&&<p className="rd-empty">Aucun passage reçu pour cette sélection.</p>}
          <p className="rd-preview-note">Un passage enregistré ne prouve pas une présence pendant toute la journée.</p>
        </section>
      </div>
      <DashboardRail data={data} studentIds={scoped} passages={v.passages} anomalies={v.anomalies} jours={jours} onPage={onPage}/>
    </div>
  </section>
}
