import {useState} from 'react'
import type {Donnees} from '../depot'
import {DetailDialog} from './DetailDialog'
import {StudentDetails} from './StudentDetails'
import {PassageFacts,AnomalyFacts,readable,type Passage,type Anomaly} from './RecordDetails'
export type EventSelection={kind:'passage';value:Passage}|{kind:'anomaly';value:Anomaly}|{kind:'student';value:string}
export function EventDetails({data,selection,onClose}:{data:Donnees;selection:EventSelection;onClose:()=>void}){
 const [history,setHistory]=useState<EventSelection[]>([selection])
 const current=history.at(-1)??selection
 const back=()=>history.length>1?setHistory(h=>h.slice(0,-1)):onClose()
 const student=(id:string)=>setHistory(h=>[...h,{kind:'student',value:id}])
 const passage=(value:Passage)=>setHistory(h=>[...h,{kind:'passage',value}])
 const anomaly=(value:Anomaly)=>setHistory(h=>[...h,{kind:'anomaly',value}])
 if(current.kind==='student'){const s=data.eleves.find(e=>e.id===current.value);if(s)return <StudentDetails data={data} student={s} onClose={back}/>}
 return <DetailDialog title={current.kind==='passage'?'Détail du passage':current.kind==='anomaly'?readable(current.value.type):'Élève indisponible'} onClose={onClose}>{history.length>1&&<button className="rd-detail-link" onClick={back}>← Retour au détail précédent</button>}{current.kind==='passage'?<PassageFacts data={data} passage={current.value} onAnomaly={anomaly} onStudent={student}/>:current.kind==='anomaly'?<AnomalyFacts data={data} anomaly={current.value} onPassage={passage} onStudent={student}/>:<p>Le dossier n’est pas disponible.</p>}</DetailDialog>
}
