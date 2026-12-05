import {useEffect,useRef,useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {z} from 'zod'
import type {Donnees} from '../depot'
import {RegistryTable} from './RegistryTable'
import {DetailDialog} from './DetailDialog'
import {messageErreurGestion} from '../erreurGestion'
const windowSchema=z.object({pointId:z.string().uuid(),start:z.string(),end:z.string(),weekdays:z.array(z.number())})
const templateSchema=z.object({class_id:z.string().uuid(),windows:z.array(windowSchema),updated_at:z.string()})
type Window=z.infer<typeof windowSchema>
type Template=z.infer<typeof templateSchema>
const emptyWindow=():Window=>({pointId:'',start:'07:00',end:'07:45',weekdays:[1,2,3,4,5]})
function suggestedWindows(data:Donnees):Window[]{const entries=data.points.filter(p=>p.type==='ENTRY'),exits=data.points.filter(p=>p.type==='EXIT');return [{...emptyWindow(),pointId:entries.length===1?entries[0].id:''},{...emptyWindow(),pointId:exits.length===1?exits[0].id:'',start:'15:30',end:'16:15'}]}
export function ClassSchedules({db,school,data,onSaved}:{db:SupabaseClient;school:string;data:Donnees;onSaved:()=>void}){
 const [params,setParams]=useSearchParams()
 const target=params.get('classe-horaires')
 const [templates,setTemplates]=useState<Template[]>([]),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[retry,setRetry]=useState(0)
 const [draft,setDraft]=useState<Window[]>([]),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[failed,setFailed]=useState(false)
 const lock=useRef(false)
 useEffect(()=>{let live=true;setLoading(true);setLoadError('');void (async()=>{try{const {data,error}=await db.from('class_schedule_templates').select('class_id,windows,updated_at').eq('school_id',school);if(error)throw error;if(live)setTemplates(templateSchema.array().parse(data))}catch{if(live)setLoadError('Impossible de charger les horaires de classe.')}finally{if(live)setLoading(false)}})();return()=>{live=false}},[db,school,retry])
 const selected=data.classes.find(c=>c.id===target)
 const active=templates.find(t=>t.class_id===target)
 useEffect(()=>{if(!loading&&selected){setDraft(active?active.windows.map(w=>({...w,weekdays:[...w.weekdays]})):suggestedWindows(data));setFeedback('');setFailed(false)}},[target,loading,active,selected?.id])
 function open(id:string){const next=new URLSearchParams(params);next.set('classe-horaires',id);next.delete('action');setParams(next)}
 function close(){if(busy)return;const next=new URLSearchParams(params);next.delete('classe-horaires');setParams(next,{replace:true})}
 function change(index:number,patch:Partial<Window>){setDraft(old=>old.map((w,i)=>i===index?{...w,...patch}:w))}
 async function save(){
  if(!selected||lock.current||loading||loadError||!draft.length)return
  if(!window.confirm('Appliquer ces horaires aux élèves de cette classe ? Les itinéraires personnalisés sont conservés.'))return
  lock.current=true;setBusy(true);setFeedback('');setFailed(false)
  try{
   const {data:result,error}=await db.rpc('configurer_horaires_classe',{p_class:selected.id,p_windows:draft});if(error)throw error
   const r=z.object({applied:z.number(),custom:z.number(),unchanged:z.number()}).parse(result)
   const next=new URLSearchParams(params);next.delete('classe-horaires');setParams(next,{replace:true})
   setFeedback(r.applied+' élève(s) mis à jour · '+r.custom+' itinéraire(s) personnalisé(s) conservé(s) · '+r.unchanged+' déjà à jour.')
   setRetry(x=>x+1);onSaved()
  }catch(e){setFailed(true);setFeedback(messageErreurGestion(e))}
  finally{setBusy(false);lock.current=false}
 }
 return <section className="rd-class-schedules">{feedback&&!selected&&<p role="status" className="gestion-feedback">{feedback}</p>}{loadError&&<p role="alert">{loadError} <button onClick={()=>setRetry(x=>x+1)}>Réessayer</button></p>}
 <RegistryTable title="Horaires par classe" columns={['Classe','Élèves actifs','Horaires de classe','Actions']} rows={data.classes.map(c=>{const t=templates.find(x=>x.class_id===c.id);return {id:c.id,search:c.name,onOpen:()=>{if(!loading&&!loadError)open(c.id)},cells:[c.name,data.eleves.filter(e=>e.class_id===c.id&&e.active).length,loading?'Chargement…':loadError?'Indisponibles':t?t.windows.length+' créneau(x)':'Non configurés',<button key="edit" type="button" disabled={loading||!!loadError} onClick={()=>open(c.id)}>Configurer</button>]}})}/>
 {selected&&!loading&&!loadError&&<DetailDialog title={'Horaires · '+selected.name} onClose={close}><form className="rd-management-form" onSubmit={e=>{e.preventDefault();void save()}}><p>Les horaires proposés (07:00–07:45 et 15:30–16:15, lundi à vendredi) sont modifiables avant enregistrement. Les nouveaux élèves héritent de ce planning. Les changements sont appliqués à partir d’aujourd’hui, sans modifier l’historique.</p>{draft.map((w,i)=><fieldset key={i}><legend>Étape {i+1}</legend><label>Point de contrôle<select required value={w.pointId} onChange={e=>change(i,{pointId:e.target.value})}><option value="">Sélectionner un point</option>{data.points.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label><label>Début<input required type="time" value={w.start} onChange={e=>change(i,{start:e.target.value})}/></label><label>Fin<input required type="time" value={w.end} onChange={e=>change(i,{end:e.target.value})}/></label><div className="gestion-jours">{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].map((day,j)=><label key={day}><input type="checkbox" checked={w.weekdays.includes(j+1)} onChange={e=>change(i,{weekdays:e.target.checked?[...w.weekdays,j+1].sort():w.weekdays.filter(n=>n!==j+1)})}/>{day}</label>)}</div>{draft.length>1&&<button type="button" onClick={()=>setDraft(old=>old.filter((_,j)=>i!==j))}>Retirer cette étape</button>}</fieldset>)}<button type="button" disabled={draft.length>=20} onClick={()=>setDraft(old=>[...old,{...emptyWindow(),start:'15:30',end:'16:15'}])}>Ajouter une étape</button>{feedback&&<p role={failed?'alert':'status'}>{feedback}</p>}<div className="rd-form-actions"><button type="button" disabled={busy} onClick={close}>Fermer</button><button type="submit" disabled={busy||!draft.length||draft.some(w=>!w.pointId||!w.weekdays.length)}>{busy?'Application…':'Enregistrer les horaires'}</button></div></form></DetailDialog>}
 </section>
}
