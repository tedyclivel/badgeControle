import {PieChart,Pie,Cell,ResponsiveContainer,Tooltip} from 'recharts'
import {Plus,ArrowRight,ScanLine,CircleAlert,CheckCircle,Clock} from 'lucide-react'
import type {Donnees} from '../depot'
import type {OuvrirRubrique} from './DashboardOverview'

const badgeStates=[{status:'ACTIVE',name:'Actifs',color:'#ffd369'},{status:'SUSPENDED',name:'Suspendus',color:'#f6a8b6'},{status:'LOST',name:'Perdus',color:'#c7e0fc'},{status:'REVOKED',name:'Révoqués',color:'#cdb6f5'}]
export function DashboardRail({data,studentIds,passages,anomalies,jours,openCount,onPage}:{data:Donnees;studentIds:ReadonlySet<string>;passages:Donnees['passages'];anomalies:Donnees['anomalies'];jours:number;openCount:number;onPage:OuvrirRubrique}){
  const badges=data.badges.filter(b=>studentIds.has(b.student_id))
  const distribution=badgeStates.map(s=>({...s,value:badges.filter(b=>b.status===s.status).length}))
  const events=[...passages.map(p=>({key:'p'+p.id,time:p.server_received_at,label:p.validation_status==='ACCEPTED'?'Passage validé':p.validation_status==='REJECTED'?'Passage refusé':'Passage à vérifier',student:p.student_id,type:p.validation_status,page:'passages' as const})),...anomalies.map((a,i)=>({key:'a'+i,time:a.detected_at,label:'Anomalie détectée',student:a.student_id,type:'ANOMALIE',page:'anomalies' as const}))].sort((a,b)=>b.time.localeCompare(a.time)).slice(0,6)
  const active=data.eleves.filter(s=>s.active&&studentIds.has(s.id))
  const equipped=new Set(badges.filter(b=>b.status==='ACTIVE').map(b=>b.student_id))
  const covered=active.filter(s=>equipped.has(s.id)).length
  return <aside className="rd-dashboard-rail">
    <section className="rd-quick-actions" aria-label="Actions rapides">
      <button className="rd-primary-quick" aria-label="Ajouter un élève" onClick={()=>onPage('eleves','Inscrire un élève')}>Ajouter un élève <Plus size={16}/></button>
      <button aria-label="Inviter un agent" onClick={()=>onPage('agents','Inviter un agent')}>Inviter un agent <Plus size={16}/></button>
      <button className="rd-wide-quick" onClick={()=>onPage('parents','Inviter un parent')}>Inviter un parent <Plus size={16}/></button>
    </section>
    <section className="rd-card rd-activity-card">
      <div className="rd-card-head"><h2>Activité récente</h2><small>{jours} j.</small></div>
      <ul className="rd-recent-events">{events.map(e=>{const Icon=e.type==='ACCEPTED'?CheckCircle:e.type==='ANOMALIE'?CircleAlert:e.type==='REJECTED'?ScanLine:Clock;const name=data.eleves.find(s=>s.id===e.student)?.full_name??'Élève';return <li key={e.key}><span className={'rd-event-dot rd-event-'+e.type} aria-hidden="true"><Icon size={15}/></span><div><span className="rd-event-text" title={e.label+' · '+name}><strong>{e.type==='ANOMALIE'?'Anomalie':e.type==='ACCEPTED'?'Validé':e.type==='REJECTED'?'Refusé':'À vérifier'}</strong><span> · {name}</span></span><time dateTime={e.time} title={new Date(e.time).toLocaleString('fr-FR',{timeZone:data.ecole.timezone,dateStyle:'short',timeStyle:'short'})}>{new Date(e.time).toLocaleTimeString('fr-FR',{timeZone:data.ecole.timezone,hour:'2-digit',minute:'2-digit'})}</time></div></li>})}</ul>
      {!events.length&&<p className="rd-rail-empty">Aucun événement sur la période.</p>}
      <button className="rd-rail-link" onClick={()=>onPage('anomalies')}><span>{openCount} anomalies ouvertes · {jours} j.</span><ArrowRight size={14}/></button>
    </section>
    <section className="rd-card rd-badge-card"><div className="rd-card-head"><h2>État des badges</h2><small>À ce jour</small></div>
      {badges.length?<><div className="rd-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie isAnimationActive={false} data={distribution} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="94%" paddingAngle={3} cornerRadius={5} stroke="none">{distribution.map(d=><Cell key={d.status} fill={d.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="rd-donut-total"><strong>{badges.length}</strong><span>badges</span></div></div><ul className="rd-chart-legend">{distribution.map(d=><li key={d.status}><span style={{background:d.color}}/>{d.name}<strong>{d.value}</strong><small>{Math.round(d.value*100/badges.length)} %</small></li>)}</ul></>:<p className="rd-rail-empty">Aucun badge enregistré.</p>}
      <p className="rd-coverage"><strong>{covered}/{active.length}</strong> élèves actifs équipés</p><button className="rd-rail-link" onClick={()=>onPage('badges')}>Gérer les badges <ArrowRight size={14}/></button>
    </section>
  </aside>
}
