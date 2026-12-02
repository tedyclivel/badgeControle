import {useMemo,useState} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import type {Donnees} from '../depot'
import {DetailDialog} from './DetailDialog'
import {Facts,Related,studentName,className,readable} from './RecordDetails'
import {ActionLink} from './RecordLink'
import {StudentDetails} from './StudentDetails'
import {calendarDays,type CalendarWindow} from './calendarDays'

export function OperationalCalendar({data,today,studentIds}:{data:Donnees;today:string;studentIds:ReadonlySet<string>}){
  const [date,setDate]=useState(today),[view,setView]=useState<'day'|'week'>(()=>window.matchMedia('(max-width:700px)').matches?'day':'week')
  const [selected,setSelected]=useState<{day:string;window?:CalendarWindow}|null>(null),[student,setStudent]=useState<string|null>(null)
  const {days,hours}=useMemo(()=>calendarDays(data,date,view,studentIds),[data,date,view,studentIds])
  function shift(direction:number){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+direction*(view==='week'?7:1));setDate(d.toISOString().slice(0,10))}
  const matches=selected?data.fenetres.filter(w=>{const t=data.trajets.find(t=>t.id===w.itinerary_id);return t?.active&&data.eleves.some(s=>s.id===t.student_id&&s.active&&studentIds.has(s.id))&&t.valid_from<=selected.day&&(!t.valid_until||t.valid_until>=selected.day)&&w.weekdays.includes(new Date(selected.day+'T12:00:00Z').getUTCDay()||7)&&(!selected.window||[w.checkpoint_id,w.starts_at,w.ends_at].join('|')===selected.window.key)}):[]
  const selectedStudent=data.eleves.find(s=>s.id===student)
  return <section className="rd-card rd-calendar">
    <div className="rd-card-head rd-calendar-header"><div><h2>Calendrier des passages</h2></div>
      <div className="rd-calendar-date"><button type="button" aria-label={view==='week'?'Semaine précédente':'Jour précédent'} onClick={()=>shift(-1)}><ChevronLeft size={15}/></button><input aria-label="Date du calendrier" type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/><button type="button" aria-label={view==='week'?'Semaine suivante':'Jour suivant'} onClick={()=>shift(1)}><ChevronRight size={15}/></button></div>
      <div className="rd-calendar-views">{(['day','week'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v==='day'?'Jour':'Semaine'}</button>)}</div>
    </div>
    <div className="rd-calendar-scroll" tabIndex={0} role="region" aria-label="Créneaux horaires par jour"><table className={'rd-schedule-table rd-schedule-'+view}><thead><tr><th scope="col">Heure</th>{days.map(d=><th key={d.day} scope="col" className={d.day===today?'rd-today':''}><button type="button" className="rd-detail-link" onClick={()=>setSelected({day:d.day})}>{new Date(d.day+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',timeZone:'UTC'})}</button>{d.exceptions>0&&<small>{d.exceptions} exception(s)</small>}</th>)}</tr></thead><tbody>{hours.map(hour=><tr key={hour}><th scope="row">{String(hour).padStart(2,'0')}:00</th>{days.map(d=><td key={d.day} className={d.day===today?'rd-today':''}>{d.windows.filter(w=>Number(w.start.slice(0,2))===hour).map(w=><button type="button" onClick={()=>setSelected({day:d.day,window:w})} key={w.key} className={'rd-slot rd-slot-'+w.kind} title={w.label+' · '+w.start.slice(0,5)+'–'+w.end.slice(0,5)+' · '+w.count+' créneau(x) élève'}><strong>{w.start.slice(0,5)}–{w.end.slice(0,5)}</strong><span>{w.count} · {w.label}</span></button>)}</td>)}</tr>)}</tbody></table></div>
    {days.every(d=>d.windows.length===0)&&<p className="rd-calendar-note">Aucun créneau configuré pour cette sélection.</p>}
    <p className="rd-calendar-note">Planning configuré · début du créneau · exceptions signalées séparément.</p>
    {selected&&!selectedStudent&&<DetailDialog title={selected.window?.label??'Planning du '+selected.day} onClose={()=>setSelected(null)}><Facts items={[["Date",selected.day],['Créneau',selected.window?selected.window.start.slice(0,5)+'–'+selected.window.end.slice(0,5):'Journée entière'],['Créneaux élèves',matches.length]]}/><Related title="Élèves et créneaux prévus">{matches.map(w=>{const id=data.trajets.find(t=>t.id===w.itinerary_id)!.student_id;return <li key={w.id}><button className="rd-detail-link" onClick={()=>setStudent(id)}>{studentName(data,id)} · {className(data,id)}</button><small> {w.starts_at.slice(0,5)}–{w.ends_at.slice(0,5)}</small></li>})}</Related><Related title="Exceptions de la journée">{data.exceptions.filter(e=>e.day===selected.day&&(!e.student_id||studentIds.has(e.student_id))).map((e,i)=><li key={i}>{e.student_id?studentName(data,e.student_id):'Établissement'} · {readable(e.type)}{e.reason?' · '+e.reason:''}</li>)}</Related><ActionLink page="exceptions" action="Déclarer une exception" day={selected.day}>Déclarer une exception pour cette journée</ActionLink><p className="rd-detail-note">Planning configuré, pas une confirmation de présence.</p></DetailDialog>}
    {selectedStudent&&<StudentDetails data={data} student={selectedStudent} onClose={()=>setStudent(null)}/>}
  </section>
}
