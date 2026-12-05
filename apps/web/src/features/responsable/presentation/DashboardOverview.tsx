import {useMemo,useState} from 'react'
import {EventDetails,type EventSelection} from './EventDetails'
import {DetailDialog} from './DetailDialog'
import {Facts,Related,dateTime,studentName,pointName} from './RecordDetails'
import {StatusBadge} from '../../../design-system/StatusBadge'
import {ArrowRight,Ellipsis} from 'lucide-react'
import type {Donnees} from '../depot'
import {indicateurs} from '../indicateurs'
import {OperationalCalendar} from './OperationalCalendar'
import {DashboardRail} from './DashboardRail'
import {AnimatedValue} from './AnimatedValue'
import type {PageResponsable} from './navigationResponsable'

export type OuvrirRubrique=(page:PageResponsable,action?:string)=>void
const labels:Record<string,string>={ACCEPTED:'Validé',REJECTED:'Refusé',REVIEW:'À vérifier',RECEIVED:'Reçu',PROCESSED:'Traité'}
function Statut({value}:{value:string}){
  const tone=['ACCEPTED','PROCESSED'].includes(value)?'success':value==='REJECTED'?'error':value==='RECEIVED'?'info':'warning'
  return <StatusBadge tone={tone}>{labels[value]??'À vérifier'}</StatusBadge>
}
export function DashboardOverview({data,onPage,updatedAt,refreshing,classe,jours}:{data:Donnees;onPage:OuvrirRubrique;updatedAt:Date|null;refreshing:boolean;classe:string;jours:number}){
  const [event,setEvent]=useState<EventSelection|null>(null),[metric,setMetric]=useState<string|null>(null)
  const v=useMemo(()=>indicateurs(data,classe,jours,updatedAt??new Date()),[data,classe,jours,updatedAt])
  const students=new Map(data.eleves.map(e=>[e.id,e])),classes=new Map(data.classes.map(c=>[c.id,c.name])),points=new Map(data.points.map(p=>[p.id,p.label]))
  const scoped=useMemo(()=>new Set(data.eleves.filter(e=>!classe||e.class_id===classe).map(e=>e.id)),[data.eleves,classe])
  const date=new Intl.DateTimeFormat('fr-FR',{timeZone:data.ecole.timezone,dateStyle:'short',timeStyle:'short'})
  const activeIds=new Set(data.eleves.filter(e=>e.active&&scoped.has(e.id)).map(e=>e.id))
  const equipped=new Set(data.badges.filter(b=>b.status==='ACTIVE'&&activeIds.has(b.student_id)).map(b=>b.student_id)).size
  const cards=[
    {label:'Élèves inscrits',value:v.inscrits,scope:'Effectif actif',tone:'pink',page:'eleves',detail:equipped+' équipés',detailLabel:equipped+' élèves équipés d’un badge actif',detailPage:'badges'},
    {label:'Élèves contrôlés',value:v.presents,scope:'Aujourd’hui',tone:'yellow',page:'passages',detail:v.manquantsAujourdhui+' passages manquants',detailLabel:v.manquantsAujourdhui+' passages manquants',detailPage:'anomalies'},
    {label:'Passages validés',value:v.passagesValidesAujourdhui,scope:'Aujourd’hui',tone:'blue',page:'passages',detail:v.retardsAujourdhui+' retards',detailLabel:v.retardsAujourdhui+' entrées tardives',detailPage:'passages'}
  ] as const
  const validToday=v.passages.filter(p=>p.validation_status==='ACCEPTED'&&p.clock_status!=='UNRELIABLE'&&p.effective_time&&new Intl.DateTimeFormat('sv-SE',{timeZone:data.ecole.timezone}).format(new Date(p.effective_time))===v.jourCourant)
  const controlled=new Set(validToday.map(p=>p.student_id))
  return <section className="rd-overview" aria-label="Vue opérationnelle">
    <div className="rd-overview-layout">
      <div className="rd-overview-main">
        <div className="rd-kpis">{cards.map(c=><article key={c.label} className={'rd-kpi rd-kpi-'+c.tone}><div><h2>{c.label}</h2><button type="button" aria-label={'Consulter : '+c.label} onClick={()=>onPage(c.page)}><Ellipsis size={17}/></button></div><button type="button" className="rd-kpi-value" aria-label={'Détails : '+c.label} onClick={()=>setMetric(c.label)}><strong><AnimatedValue value={c.value}/></strong></button><footer><small>{c.scope}</small><button className="rd-kpi-detail" type="button" aria-label={c.detailLabel} title={c.detailLabel} onClick={()=>onPage(c.detailPage)}><AnimatedValue value={c.detail}/></button></footer></article>)}</div>
        <OperationalCalendar data={data} today={v.jourCourant} studentIds={scoped}/>
        <section className="rd-card rd-passage-preview">
          <div className="rd-card-head"><h2>Passages récents</h2><div className="rd-table-heading-tools"><small>{jours===1?'Aujourd’hui':jours+' derniers jours'}</small><button type="button" onClick={()=>onPage('passages')}>Tout voir <ArrowRight size={14}/></button></div></div>
          <div className="rd-table-scroll" tabIndex={0} role="region" aria-label="Passages récents"><table><thead><tr>{['Élève','Point','Heure retenue','Validation','Synchronisation'].map(t=><th key={t} scope="col">{t}</th>)}</tr></thead><tbody>{v.passages.slice(0,5).map(p=>{
            const s=students.get(p.student_id),name=s?.full_name??'Élève'
            return <tr key={p.id} className="rd-clickable-row" onClick={e=>{if(!(e.target as HTMLElement).closest('button'))setEvent({kind:'passage',value:p})}}><td><div className="rd-person-cell"><span className="rd-person-initial" aria-hidden="true">{name.slice(0,1)}</span><div><button className="rd-detail-link" onClick={()=>setEvent({kind:'passage',value:p})}><strong>{name}</strong></button><small>{classes.get(s?.class_id??'')??'Sans classe'}</small></div></div></td><td>{points.get(p.checkpoint_id)??'—'}</td><td>{p.effective_time&&p.clock_status!=='UNRELIABLE'?date.format(new Date(p.effective_time)):'Non établie'}</td><td><Statut value={p.validation_status}/></td><td><Statut value={p.sync_status}/></td></tr>
          })}</tbody></table></div>
          {!v.passages.length&&<p className="rd-empty">Aucun passage reçu pour cette sélection.</p>}
          <p className="rd-preview-scroll-note">Faites défiler le tableau pour consulter toutes les colonnes.</p><p className="rd-preview-note">Un passage ne prouve pas une présence toute la journée.</p>
        </section>
      </div>
      <DashboardRail data={data} studentIds={scoped} passages={v.passages} anomalies={v.anomalies} jours={jours} openCount={v.anomaliesOuvertes} onPage={onPage} onEvent={setEvent}/>
    </div>
    <footer className="rd-overview-footer"><span>{classes.get(classe)??'Toutes les classes'} · {jours} derniers jours · {v.jourCourant} · {data.ecole.timezone}</span><span role="status">{refreshing?'Actualisation…':updatedAt?'Mis à jour le '+date.format(updatedAt):'Données chargées'} · Données reçues par le serveur ; horloge fiable pour les indicateurs de passage.</span></footer>
    {event&&<EventDetails data={data} selection={event} onClose={()=>setEvent(null)}/>}
    {metric&&<DetailDialog title={metric} onClose={()=>setMetric(null)}><Facts items={[["Périmètre",classes.get(classe)??'Toutes les classes'],['Date',v.jourCourant],['Total',cards.find(c=>c.label===metric)?.value??0]]}/>{metric==='Élèves inscrits'||metric==='Élèves contrôlés'?<Related title={metric==='Élèves inscrits'?'Élèves actifs':'Élèves contrôlés aujourd’hui'}>{data.eleves.filter(s=>metric==='Élèves inscrits'?activeIds.has(s.id):controlled.has(s.id)).map(s=><li key={s.id}><button className="rd-detail-link" onClick={()=>{setMetric(null);setEvent({kind:'student',value:s.id})}}>{s.full_name}</button></li>)}</Related>:<Related title="Passages validés aujourd’hui">{validToday.map(p=><li key={p.id}><button className="rd-detail-link" onClick={()=>{setMetric(null);setEvent({kind:'passage',value:p})}}>{studentName(data,p.student_id)} · {pointName(data,p.checkpoint_id)} · {dateTime(data,p.effective_time)}</button></li>)}</Related>}<button onClick={()=>onPage(metric==='Élèves inscrits'?'eleves':'passages')}>Ouvrir le registre</button></DetailDialog>}
  </section>
}
