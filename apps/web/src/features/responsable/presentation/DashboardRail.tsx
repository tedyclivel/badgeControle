import {PieChart,Pie,Cell,ResponsiveContainer,Tooltip} from 'recharts'
import {Plus} from 'lucide-react'
import type {Donnees} from '../depot'
import type {PageResponsable} from './navigationResponsable'

const colors=['#ffd779','#f6a8b6','#c9ddf9','#cdb6f5']
export function DashboardRail({data,onPage,classId}:{data:Donnees;onPage:(page:PageResponsable)=>void;classId:string}){
  const ids=new Set(data.eleves.filter(e=>!classId||e.class_id===classId).map(e=>e.id))
  const badges=data.badges.filter(b=>ids.has(b.student_id))
  const distribution=[['ACTIVE','Actifs'],['SUSPENDED','Suspendus'],['LOST','Perdus'],['REVOKED','Révoqués']].map(([status,name])=>({name,value:badges.filter(b=>b.status===status).length}))
  return <aside className="rd-dashboard-rail"><section className="rd-quick-actions" aria-label="Accès rapides"><button onClick={()=>onPage('eleves')}>Gérer les élèves <Plus size={17}/></button><button onClick={()=>onPage('classes')}>Gérer les classes <Plus size={17}/></button><button onClick={()=>onPage('agents')}>Gérer les agents <Plus size={17}/></button><button onClick={()=>onPage('parents')}>Gérer les parents <Plus size={17}/></button><button onClick={()=>onPage('badges')}>Gérer les badges <Plus size={17}/></button><button onClick={()=>onPage('syntheses')}>Consulter les synthèses <Plus size={17}/></button></section><section className="rd-card"><h2>État des badges</h2><p>Badges enregistrés · classe sélectionnée ou établissement</p>{badges.length>0?<><div className="rd-donut"><ResponsiveContainer width="100%" height={220}><PieChart><Pie isAnimationActive={false} data={distribution} dataKey="value" nameKey="name" innerRadius="65%" outerRadius="90%" paddingAngle={4} cornerRadius={7}>{distribution.map((d,i)=><Cell key={d.name} fill={colors[i]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="rd-donut-total"><strong>{badges.length}</strong><span>badges</span></div></div><ul className="rd-chart-legend">{distribution.map((d,i)=><li key={d.name}><span style={{background:colors[i]}}/>{d.name}<strong>{d.value}</strong></li>)}</ul></>:<p>Aucun badge enregistré.</p>}</section></aside>
}
