import {useState} from 'react'
import type {Donnees} from '../depot'

export function OperationalCalendar({data,today,classId}:{data:Donnees;today:string;classId:string}){
  const [date,setDate]=useState(today),[view,setView]=useState<'day'|'week'>('week')
  const studentIds=new Set(data.eleves.filter(e=>!classId||e.class_id===classId).map(e=>e.id))
  const start=new Date(date+'T12:00:00Z')
  if(view==='week')start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7))
  const days=Array.from({length:view==='day'?1:7},(_,i)=>{const d=new Date(start);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)})
  return <section className="rd-card rd-calendar"><div className="rd-card-head"><h2>Fenêtres de passage</h2><input aria-label="Date du calendrier" type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/><div className="rd-calendar-views">{(['day','week'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v==='day'?'Jour':'Semaine'}</button>)}</div></div><p className="rd-calendar-note">Créneaux planifiés (avant prise en compte des exceptions) · {data.ecole.timezone}. Les exceptions ne dispensent pas des contrôles de sécurité.</p><div className="rd-calendar-scroll"><div className="rd-calendar-grid" style={{gridTemplateColumns:`repeat(${days.length},minmax(100px,1fr))`}}>{days.map(day=>{
    const weekday=new Date(day+'T12:00:00Z').getUTCDay()||7
    const routes=new Set(data.trajets.filter(t=>studentIds.has(t.student_id)&&t.active&&t.valid_from<=day&&(!t.valid_until||t.valid_until>=day)).map(t=>t.id))
    const windows=data.fenetres.filter(w=>routes.has(w.itinerary_id)&&w.weekdays.includes(weekday)).sort((a,b)=>a.starts_at.localeCompare(b.starts_at))
    const groups=new Map<string,{label:string;start:string;end:string;count:number}>()
    for(const w of windows){const key=[w.checkpoint_id,w.starts_at,w.ends_at].join('|'),old=groups.get(key);groups.set(key,{label:data.points.find(p=>p.id===w.checkpoint_id)?.label??'Point de contrôle',start:w.starts_at,end:w.ends_at,count:(old?.count??0)+1})}
    const exceptions=data.exceptions.filter(e=>e.day===day&&(!e.student_id||studentIds.has(e.student_id)))
    return <div className="rd-calendar-day" key={day}><h3>{new Date(day+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',timeZone:'UTC'})}</h3>{exceptions.length>0&&<p className="rd-calendar-exception">{exceptions.length} exception(s) scolaire(s)</p>}{[...groups.entries()].map(([key,w],i)=><article key={key} className={`rd-window rd-window-${i%3}`}><strong>{w.start.slice(0,5)}–{w.end.slice(0,5)}</strong><span>{w.label}</span><small>{w.count} créneau(x) élève</small></article>)}{groups.size===0&&<p className="rd-calendar-empty">Aucun créneau</p>}</div>
  })}</div></div></section>
}
