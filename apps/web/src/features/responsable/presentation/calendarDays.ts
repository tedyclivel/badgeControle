import type {Donnees} from '../depot'

export type CalendarWindow={key:string;label:string;start:string;end:string;count:number;kind:string}
const minutes=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3,5))

// Le calendrier montre la version active la plus récente qui couvre la date choisie.
export function itineraryIdsForDay(data:Donnees,day:string,studentIds:ReadonlySet<string>){
  const activeStudents=new Set(data.eleves.filter(s=>s.active&&studentIds.has(s.id)).map(s=>s.id))
  const latest=new Map<string,Donnees['trajets'][number]>()
  for(const route of data.trajets.filter(t=>t.active&&activeStudents.has(t.student_id)&&t.valid_from<=day&&(!t.valid_until||t.valid_until>=day))){
    const previous=latest.get(route.student_id)
    if(!previous||Date.parse(route.recorded_from)>Date.parse(previous.recorded_from)||(route.recorded_from===previous.recorded_from&&route.id>previous.id))latest.set(route.student_id,route)
  }
  return new Set([...latest.values()].map(route=>route.id))
}

// Projection du planning actuellement configuré, pas une reconstitution historique.
export function calendarDays(data:Donnees,date:string,view:'day'|'week',studentIds:ReadonlySet<string>){
  const start=new Date(date+'T12:00:00Z')
  if(view==='week')start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7))
  const points=new Map(data.points.map(p=>[p.id,p]))
  const days=Array.from({length:view==='day'?1:7},(_,i)=>{
    const d=new Date(start);d.setUTCDate(d.getUTCDate()+i)
    const day=d.toISOString().slice(0,10),weekday=d.getUTCDay()||7
    const routes=itineraryIdsForDay(data,day,studentIds)
    const groups=new Map<string,CalendarWindow>()
    for(const w of data.fenetres.filter(w=>routes.has(w.itinerary_id)&&w.weekdays.includes(weekday))){
      const key=[w.checkpoint_id,w.starts_at,w.ends_at].join('|'),old=groups.get(key),point=points.get(w.checkpoint_id)
      groups.set(key,{key,label:point?.label??'Point de contrôle',start:w.starts_at,end:w.ends_at,count:(old?.count??0)+1,kind:point?.type??'OTHER'})
    }
    const exceptions=data.exceptions.filter(e=>e.day===day&&(!e.student_id||studentIds.has(e.student_id)))
    return {day,windows:[...groups.values()].sort((a,b)=>a.start.localeCompare(b.start)||a.label.localeCompare(b.label)),exceptions:exceptions.length}
  })
  const windows=days.flatMap(d=>d.windows)
  const hours=windows.length?Array.from({length:Math.max(...windows.map(w=>Math.floor(minutes(w.start)/60)))-Math.min(...windows.map(w=>Math.floor(minutes(w.start)/60)))+1},(_,i)=>i+Math.min(...windows.map(w=>Math.floor(minutes(w.start)/60)))):[7,8,9,10,11,12,13,14,15,16]
  return {days,hours}
}
