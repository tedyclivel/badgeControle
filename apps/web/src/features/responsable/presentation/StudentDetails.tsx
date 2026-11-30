import {useState} from 'react'
import type {Donnees} from '../depot'
import {DetailDialog} from './DetailDialog'

export function StudentDetails({data,student,onClose}:{data:Donnees;student:Donnees['eleves'][number];onClose:()=>void}){
  const [tab,setTab]=useState('Informations')
  const tabs=['Informations','Badges','Itinéraires','Passages','Anomalies']
  const badges=data.badges.filter(b=>b.student_id===student.id),routes=data.trajets.filter(t=>t.student_id===student.id),passages=data.passages.filter(p=>p.student_id===student.id),anomalies=data.anomalies.filter(a=>a.student_id===student.id)
  const date=(value:string)=>new Date(value).toLocaleString('fr-FR',{timeZone:data.ecole.timezone,dateStyle:'short',timeStyle:'short'})
  return <DetailDialog title={student.full_name} onClose={onClose}><nav className="rd-detail-tabs" aria-label="Informations de l’élève">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav><section aria-label={tab}>
    {tab==='Informations'&&<dl><dt>Référence scolaire</dt><dd>{student.school_reference??'Non renseignée'}</dd><dt>Classe</dt><dd>{data.classes.find(c=>c.id===student.class_id)?.name??'Sans classe'}</dd><dt>État</dt><dd>{student.active?'Actif':'Inactif'}</dd></dl>}
    {tab==='Badges'&&<><p>Le code d’activation personnel permet à l’élève d’ouvrir son espace. Son QR de passage est dynamique et ne doit pas être imprimé comme badge permanent.</p>{badges.length===0?<p>Aucun badge attribué.</p>:<ul>{badges.map(b=><li key={b.id}>{({ACTIVE:'Actif',SUSPENDED:'Suspendu',LOST:'Perdu',REVOKED:'Révoqué'} as Record<string,string>)[b.status]??'À vérifier'}</li>)}</ul>}</>}
    {tab==='Itinéraires'&&(routes.length===0?<p>Aucun itinéraire configuré.</p>:routes.map(r=><article key={r.id}><h3>À partir du {r.valid_from} · {r.active?'Actif':'Inactif'}</h3><ol>{data.fenetres.filter(w=>w.itinerary_id===r.id).sort((a,b)=>a.position-b.position).map(w=><li key={w.id}>{data.points.find(p=>p.id===w.checkpoint_id)?.label} · {w.starts_at.slice(0,5)}–{w.ends_at.slice(0,5)}</li>)}</ol></article>))}
    {tab==='Passages'&&<><p>Passages reçus sur les 32 derniers jours : {passages.length}.</p><ul>{passages.map(p=><li key={p.id}>{date(p.effective_time??p.server_received_at)} · {data.points.find(c=>c.id===p.checkpoint_id)?.label} · {p.validation_status==='ACCEPTED'?'Validé':p.validation_status==='REJECTED'?'Refusé':'À vérifier'}</li>)}</ul></>}
    {tab==='Anomalies'&&<><p>{anomalies.length} anomalie(s) sur les 32 derniers jours. Un passage manquant ne confirme pas une absence scolaire.</p><ul>{anomalies.map((a,i)=><li key={i}>{date(a.detected_at)} · {({MISSING:'Passage manquant',OUTSIDE_WINDOW:'Hors créneau',UNEXPECTED_CHECKPOINT:'Point inattendu',DUPLICATE_SCAN:'Double scan',UNRELIABLE_CLOCK:'Horloge non fiable',QR_DUPLICATION:'Réutilisation du QR'} as Record<string,string>)[a.type]??'Anomalie à vérifier'} · {a.status==='OPEN'?'Ouverte':'Résolue'}</li>)}</ul></>}
  </section></DetailDialog>
}
