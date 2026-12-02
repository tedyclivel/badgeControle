import {useMemo,useState} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import type {Donnees} from '../depot'
import {calendarDays} from './calendarDays'

export function OperationalCalendar({data,today,studentIds}:{data:Donnees;today:string;studentIds:ReadonlySet<string>}){
  const [date,setDate]=useState(today),[view,setView]=useState<'day'|'week'>(()=>window.matchMedia('(max-width:700px)').matches?'day':'week')
  const {days,hours}=useMemo(()=>calendarDays(data,date,view,studentIds),[data,date,view,studentIds])
  function shift(direction:number){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+direction*(view==='week'?7:1));setDate(d.toISOString().slice(0,10))}
  return <section className="rd-card rd-calendar">
    <div className="rd-card-head rd-calendar-header"><div><h2>Calendrier des passages</h2><small>Planning configuré · {data.ecole.timezone}</small></div>
      <div className="rd-calendar-date"><button type="button" aria-label={view==='week'?'Semaine précédente':'Jour précédent'} onClick={()=>shift(-1)}><ChevronLeft size={15}/></button><input aria-label="Date du calendrier" type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/><button type="button" aria-label={view==='week'?'Semaine suivante':'Jour suivant'} onClick={()=>shift(1)}><ChevronRight size={15}/></button></div>
      <div className="rd-calendar-views">{(['day','week'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v==='day'?'Jour':'Semaine'}</button>)}</div>
    </div>
    <div className="rd-calendar-scroll" tabIndex={0} role="region" aria-label="Créneaux horaires par jour"><table className={'rd-schedule-table rd-schedule-'+view}><thead><tr><th scope="col">Heure</th>{days.map(d=><th key={d.day} scope="col" className={d.day===today?'rd-today':''}><span>{new Date(d.day+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',timeZone:'UTC'})}</span>{d.exceptions>0&&<small>{d.exceptions} exception(s)</small>}</th>)}</tr></thead><tbody>{hours.map(hour=><tr key={hour}><th scope="row">{String(hour).padStart(2,'0')}:00</th>{days.map(d=><td key={d.day} className={d.day===today?'rd-today':''}>{d.windows.filter(w=>Number(w.start.slice(0,2))===hour).map(w=><div key={w.key} className={'rd-slot rd-slot-'+w.kind} title={w.label+' · '+w.start.slice(0,5)+'–'+w.end.slice(0,5)+' · '+w.count+' créneau(x) élève'}><strong>{w.start.slice(0,5)}–{w.end.slice(0,5)}</strong><span>{w.label}</span><small>{w.count} créneau(x)</small></div>)}</td>)}</tr>)}</tbody></table></div>
    {days.every(d=>d.windows.length===0)&&<p className="rd-calendar-note">Aucun créneau configuré pour cette sélection.</p>}
    <p className="rd-calendar-note">Créneaux groupés par heure de début. Exceptions signalées séparément ; le contrôle de sécurité reste obligatoire.</p>
  </section>
}
