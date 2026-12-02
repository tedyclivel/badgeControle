import {useEffect,useRef,useState} from 'react'
import {useSearchParams,useNavigate,useLocation} from 'react-router-dom'
import {Plus} from 'lucide-react'
import {z} from 'zod'
import {StatusBadge} from '../../../design-system/StatusBadge'
import {secondaryPages,actionLabels} from './secondaryPages'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {Donnees} from '../depot'
import {rubriques,type PageResponsable} from './navigationResponsable'
import {ManagementRegistry} from './ManagementRegistry'
import {BadgeRegistry} from './BadgeRegistry'
import {RecordLink} from './RecordLink'
import {ClassSchedules} from './ClassSchedules'
import {SettingsPanel} from './SettingsPanel'
import {Facts,Related,readable,dateTime,studentName,className,pointName,EventStatus} from './RecordDetails'
import {StudentDetails} from './StudentDetails'
import {RegistryTable} from './RegistryTable'
import {readManagementDirectory,type ManagementDevice} from '../infrastructure/managementDirectory'
import {PortraitInput} from './PortraitInput'
import {StudentSelection} from './StudentSelection'
import type {Activation} from './ActivationBatch'
import {ManagementForm as Bloc,ManagementFeedbackProvider} from './ManagementForm'
import {lireCsv,CsvImportError,MAX_CSV_BYTES,MAX_CSV_STUDENTS} from '../csv'
import {messageRepli} from '../messageRepli'
import {messageErreurGestion} from '../erreurGestion'
import './gestion.css'
type Option={id:string;label:string}
const importResult=z.object({applique:z.boolean(),total:z.number().int().nonnegative(),valides:z.number().int().nonnegative(),nouveaux:z.number().int().nonnegative(),erreurs:z.array(z.object({ligne:z.number().int(),code:z.string()}))})
type ImportResult=z.infer<typeof importResult>
async function portrait(file:File){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10_000_000)throw Error('photo');
  const img=await createImageBitmap(file);try{
    const canvas=document.createElement('canvas');const scale=Math.min(1,320/Math.max(img.width,img.height));
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const context=canvas.getContext('2d');if(!context)throw Error('photo');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',.8).split(',')[1];if(!data||data.length>174764)throw Error('photo');return data;
  }finally{img.close()}
}
function Choix({name,label,options,optional=false,initial=''}:{name:string;label:string;options:Option[];optional?:boolean;initial?:string}){
  return <label>{label}<select name={name} required={!optional} defaultValue={options.some(x=>x.id===initial)?initial:""}><option value="">{optional?'Tous / aucun':'Sélectionner'}</option>{options.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
}
export function Gestion({db,d,ecole,page,recharger,nom,deconnecter}:{db:SupabaseClient;d:Donnees;ecole:string;page:PageResponsable;recharger:()=>void;nom:string;deconnecter:()=>void}){
  const [params,setParams]=useSearchParams()
  const navigate=useNavigate(),location=useLocation()
  const [preselected,setPreselected]=useState<string[]>(()=>{const value=(location.state as {students?:unknown}|null)?.students;return Array.isArray(value)?value.filter((id):id is string=>typeof id==='string'):params.get('student')?[params.get('student')!]:[]})
  function actionSelection(ids:string[],action:'classe'|'badges'|'planning',classId?:string){
    if(action==='planning'&&classId){navigate('/responsable/itineraires?'+new URLSearchParams({'classe-horaires':classId}));return}
    if(!ids.length)return
    if(ids.length>100){setError(true);setMessage('Sélectionnez au maximum 100 élèves par opération. Utilisez les filtres pour préparer plusieurs lots.');return}
    if(action==='classe'){setPreselected(ids);ouvrirAction('Affecter plusieurs élèves');return}
    if(action==='badges'&&page==='badges'){setPreselected(ids);ouvrirAction('Préparer des fiches d’activation');return}
    const title=action==='badges'?'Préparer des fiches d’activation':'Configurer un itinéraire'
    navigate('/responsable/'+(action==='badges'?'badges':'itineraires')+'?'+new URLSearchParams({action:title}),{state:{students:ids}})
  }
  const intro=secondaryPages[page]
  function ouvrirAction(title:string){if(title==='Import CSV'){csvRead.current++;setCsv('');setCsvName('');setCsvLoading(false);setPreview(null);setCsvAccepted(false)}const next=new URLSearchParams(params);next.set('action',title);setMessage('');setError(false);setParams(next)}
  const verrou=useRef(false)
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(false);
  const [agents,setAgents]=useState<(Option&{active:boolean})[]>([]),[parents,setParents]=useState<(Option&{active:boolean})[]>([]),[activations,setActivations]=useState<Activation[]>([]),[invitation,setInvitation]=useState(''),[csv,setCsv]=useState(''),[preview,setPreview]=useState<ImportResult|null>(null)
  const [csvName,setCsvName]=useState(''),[csvLoading,setCsvLoading]=useState(false)
  const csvRead=useRef(0)
  const [registryVersion,setRegistryVersion]=useState(0)
  const [csvAccepted,setCsvAccepted]=useState(false)
  const [linkedStudent,setLinkedStudent]=useState<string|null>(null)
  const [eleveEdition,setEleveEdition]=useState('')
  const [parentLinks,setParentLinks]=useState<{parent_id:string;student_id:string}[]>([])
  const [devices,setDevices]=useState<ManagementDevice[]>([])
  const [deviceFilter,setDeviceFilter]=useState('')
  const [historique,setHistorique]=useState<{student:string;offset:number;rows:{date_modification:string;ancienne_classe:string|null;nouvelle_classe:string|null}[]}|null>(null)
  const [chronologie,setChronologie]=useState<{student:string;day:string;rows:{passage_id:string;heure:string;point:string;precedent:string}[]}|null>(null)
  const [windows,setWindows]=useState([{pointId:'',start:'07:00',end:'07:45',weekdays:[1,2,3,4,5]}])
  const [messages,setMessages]=useState<{id:string;student_id:string;anomaly_id:string;parent_id:string;created_at:string;text:string;status:string;kind:string;suppression_reason:string|null}[]>([])
  const [summary,setSummary]=useState<{text:string;source:string;fallback_reason:string|null}|null>(null)
  const eleves=d.eleves.filter(x=>x.active).map(x=>({id:x.id,label:x.full_name+' · '+(d.classes.find(c=>c.id===x.class_id)?.name??'Sans classe')}))
  const classes=d.classes.map(c=>({id:c.id,label:c.name})),points=d.points.map(p=>({id:p.id,label:p.label})),badges=d.badges.map(b=>({id:b.id,label:(d.eleves.find(e=>e.id===b.student_id)?.full_name??'Élève')+' · '+({ACTIVE:'Actif',SUSPENDED:'Suspendu',LOST:'Perdu',REVOKED:'Révoqué'}[b.status]??'Indisponible')}))
  const anomalyFilter=page==='rapports'?params.get('anomalie'):null;
  useEffect(()=>{let active=true;void readManagementDirectory(db,ecole,anomalyFilter).then(result=>{if(!active)return;setAgents(result.agents.map(a=>({id:a.id,label:a.full_name,active:a.active})));setParents(result.parents.map(p=>({id:p.parent_id,label:p.full_name,active:p.active})));setDevices(result.devices);setParentLinks(result.links);setMessages(result.messages)}).catch(()=>{if(active){setError(true);setMessage('Impossible de charger les agents, parents, terminaux ou notifications. Réessayez en ouvrant à nouveau cette rubrique.')}});return()=>{active=false}},[db,ecole,d,anomalyFilter])
  const rpc=async(name:string,args:Record<string,unknown>={})=>{const {data,error}=await db.rpc(name,args);if(error)throw error;return data}
  const run=(fn:(f:FormData)=>Promise<void|string>)=>async(f:FormData)=>{if(verrou.current)return;verrou.current=true;setBusy(true);setError(false);setMessage('');try{const resultat=await fn(f);setMessage(resultat??'Opération effectuée.');if(!resultat)recharger()}catch(e){if(e instanceof Error&&e.message==='annule')return;setError(true);setMessage(messageErreurGestion(e))}finally{verrou.current=false;setBusy(false)}}
  const str=(f:FormData,k:string)=>String(f.get(k)??'').trim();
  const field=(name:string,label:string,type='text')=><label>{label}<input name={name} type={type} defaultValue={type==='date'?(params.get('day')??new Intl.DateTimeFormat('sv-SE',{timeZone:d.ecole.timezone}).format(new Date())):undefined} required /></label>;
  const confirm=()=>{if(!window.confirm('Confirmer cette opération ?'))throw Error('annule')};
  const student=<Choix name="student" label="Élève" options={eleves} initial={params.get('student')??''}/>;

  return <ManagementFeedbackProvider value={{message,error,actionsEnEntete:true,beginAction:()=>{setMessage('');setError(false)}}}><div className="gestion"><header className="gestion-intro"><div><p className="rd-section-eyebrow">Gestion de l’établissement</p><h2>{rubriques.find(r=>r.id===page)?.label}</h2><p>{intro?.description??'Consultez les informations de votre établissement.'}</p></div>{(intro?.action||intro?.otherActions?.length)&&<div className="rd-page-actions" role="group" aria-label="Actions de la rubrique">{intro.action&&<button type="button" className="rd-page-primary" onClick={()=>ouvrirAction(intro.action!)}><Plus size={18} aria-hidden="true"/>{intro.button}</button>}{intro.otherActions?.map(title=><button key={title} type="button" className="rd-page-action" onClick={()=>ouvrirAction(title)}>{actionLabels[title]??title}</button>)}</div>}</header><div className="gestion-resume">{page==='eleves'?<><span><b>{d.eleves.length}</b> élèves enregistrés</span><span><b>{eleves.length}</b> élèves actifs</span></>:page==='classes'?<><span><b>{d.classes.length}</b> classes</span><span><b>{eleves.length}</b> élèves actifs</span><span><b>{agents.filter(a=>a.active).length}</b> agents actifs</span></>:page==='badges'?<><span><b>{d.badges.filter(b=>b.status==='ACTIVE').length}</b> badges actifs</span><span><b>{d.badges.length}</b> badges enregistrés</span></>:page==='controles'?<><span><b>{d.points.length}</b> points de contrôle</span><span><b>{d.trajets.filter(t=>t.active).length}</b> itinéraires actifs</span></>:page==='rapports'?<span><b>{d.messagesEnAttente}</b> messages en attente</span>:null}</div>{message&&<p className={error?'gestion-feedback erreur':'gestion-feedback'} role={error?'alert':'status'}>{message}</p>}
    {page==='badges'?<BadgeRegistry db={db} school={ecole} data={d} disabled={busy} items={activations} onSelect={ids=>actionSelection(ids,'badges')} onMessage={(text,failed)=>{setMessage(text);setError(failed)}} onIssued={pin=>{setActivations(items=>[pin,...items.filter(a=>a.student_id!==pin.student_id)]);setError(false);setMessage('Nouveau PIN généré. Ouvrez le badge pour le copier.');recharger()}}/>:<ManagementRegistry key={registryVersion} data={d} page={page} selectionActions={[{label:'Changer de classe',run:ids=>actionSelection(ids,'classe'),disabled:busy},{label:'Générer les badges',run:ids=>actionSelection(ids,'badges'),disabled:busy},{label:'Configurer les horaires',run:ids=>actionSelection(ids,'planning'),disabled:busy}]} onClassSelection={actionSelection}/> }
    {page==='agents'&&<RegistryTable title="Agents de contrôle" columns={['Nom','État','Terminaux enregistrés']} rows={agents.map(a=>({id:a.id,search:a.label,detailTitle:'Agent · '+a.label,detail:<><Facts items={[["Nom",a.label],['État',a.active?'Actif':'Inactif'],['Passages reçus (32 jours)',d.passages.filter(p=>p.agent_id===a.id).length]]}/><Related title="Terminaux associés">{devices.filter(t=>t.agent_id===a.id).map(t=><li key={t.id}><RecordLink page="terminaux" id={t.id}>{t.label}</RecordLink> · {t.active?'Autorisé':t.approval_pending?'En attente':'Révoqué'}</li>)}</Related><Related title="Derniers passages reçus">{d.passages.filter(p=>p.agent_id===a.id).sort((x,y)=>y.server_received_at.localeCompare(x.server_received_at)).slice(0,10).map(p=><li key={p.id}><RecordLink page="passages" id={p.id}>{studentName(d,p.student_id)} · {pointName(d,p.checkpoint_id)} · {dateTime(d,p.effective_time)}</RecordLink> <EventStatus value={p.validation_status}/></li>)}</Related>{a.active&&<button type="button" disabled={busy} onClick={()=>void run(async()=>{confirm();await rpc('desactiver_agent',{p_agent:a.id})})(new FormData())}>Désactiver cet agent</button>}</>,cells:[a.label,<StatusBadge tone={a.active?'success':'neutral'}>{a.active?'Actif':'Inactif'}</StatusBadge>,devices.filter(t=>t.agent_id===a.id).map(t=>t.label).join(', ')||'Aucun']}))}/>}
    {page==='parents'&&<RegistryTable title="Parents rattachés à l’établissement" columns={['Nom','État','Enfants associés']} rows={parents.map(p=>({id:p.id,search:p.label,detailTitle:'Parent · '+p.label,detail:<><Facts items={[["Nom",p.label],['État',p.active?'Actif':'Inactif'],['Enfants associés',parentLinks.filter(l=>l.parent_id===p.id).length]]}/><Related title="Enfants associés">{parentLinks.filter(l=>l.parent_id===p.id).map(l=><li key={l.student_id}><button className="rd-detail-link" onClick={()=>setLinkedStudent(l.student_id)}>{studentName(d,l.student_id)} · {className(d,l.student_id)}</button></li>)}</Related></>,cells:[p.label,<StatusBadge tone={p.active?'success':'neutral'}>{p.active?'Actif':'Inactif'}</StatusBadge>,parentLinks.filter(l=>l.parent_id===p.id).map(l=>studentName(d,l.student_id)).join(', ')||'Aucun']}))}/>}
    {page==='terminaux'&&<section className="rd-card rd-device-summary"><div><strong>{devices.filter(t=>t.approval_pending).length}</strong> demande(s) en attente</div><button type="button" disabled={busy} onClick={recharger}>Actualiser les demandes</button></section>}
    {page==='terminaux'&&<RegistryTable title="Terminaux enregistrés" filters={<label>Autorisation<select value={deviceFilter} onChange={e=>setDeviceFilter(e.target.value)}><option value="">Tous les appareils</option><option value="pending">En attente</option><option value="active">Autorisés</option><option value="revoked">Révoqués</option></select></label>} columns={['Nom','Agent','Autorisation','Enregistrement']} rows={devices.filter(t=>!deviceFilter||(deviceFilter==='pending'?t.approval_pending:deviceFilter==='active'?t.active:!t.active&&!t.approval_pending)).sort((a,b)=>Number(b.approval_pending)-Number(a.approval_pending)||b.registered_at.localeCompare(a.registered_at)).map(t=>({id:t.id,search:t.label+' '+(agents.find(a=>a.id===t.agent_id)?.label??''),detailTitle:'Appareil · '+t.label,detail:<><Facts items={[["Nom",t.label],['Agent',<RecordLink page="agents" id={t.agent_id}>{agents.find(a=>a.id===t.agent_id)?.label??'Agent indisponible'}</RecordLink>],['Autorisation',t.active?'Autorisé':t.approval_pending?'En attente':'Révoqué'],['Enregistré le',dateTime(d,t.registered_at)],['Passages reçus (32 jours)',d.passages.filter(p=>p.device_id===t.id).length]]}/>{(t.active||t.approval_pending)&&<div className="rd-selection-toolbar">{t.approval_pending&&<button type="button" disabled={busy||!agents.some(a=>a.id===t.agent_id&&a.active)} onClick={()=>void run(async()=>{confirm();await rpc('decider_appareil_agent',{p_device:t.id,p_allow:true})})(new FormData())}>Autoriser cet appareil</button>}<button type="button" disabled={busy} onClick={()=>void run(async()=>{confirm();await rpc('decider_appareil_agent',{p_device:t.id,p_allow:false})})(new FormData())}>{t.approval_pending?'Refuser la demande':'Révoquer cet appareil'}</button></div>}<Related title="Derniers passages reçus">{d.passages.filter(p=>p.device_id===t.id).sort((x,y)=>y.server_received_at.localeCompare(x.server_received_at)).slice(0,10).map(p=><li key={p.id}><RecordLink page="passages" id={p.id}>{studentName(d,p.student_id)} · {pointName(d,p.checkpoint_id)} · {dateTime(d,p.server_received_at)}</RecordLink> <EventStatus value={p.sync_status}/></li>)}</Related></>,cells:[t.label,agents.find(a=>a.id===t.agent_id)?.label??'Agent inactif ou indisponible',<StatusBadge tone={t.active?'success':t.approval_pending?'warning':'neutral'}>{t.active?'Autorisé':t.approval_pending?'En attente':'Révoqué'}</StatusBadge>,new Date(t.registered_at).toLocaleDateString('fr-FR')]}))}/>}
    {linkedStudent&&d.eleves.some(e=>e.id===linkedStudent)&&<StudentDetails data={d} student={d.eleves.find(e=>e.id===linkedStudent)!} onClose={()=>setLinkedStudent(null)}/>}
    {page==='classes'&&<>
      <Bloc title="Créer une classe" busy={busy} submit={run(async f=>{await rpc('creer_classe',{p_nom:str(f,'name')})})}>{field('name','Nom de la classe')}</Bloc>
      <Bloc title="Renommer une classe" busy={busy} submit={run(async f=>{confirm();await rpc('renommer_classe',{p_classe:str(f,'class'),p_nom:str(f,'name')})})}><Choix name="class" label="Classe" options={classes}/><label>Nouveau nom<input name="name" required maxLength={80}/></label></Bloc>
    </>}
    {page==='eleves'&&<>
      <Bloc title="Inscrire un élève" busy={busy} submit={run(async f=>{await rpc('creer_eleve',{p_reference:str(f,'ref')||null,p_nom:str(f,'name'),p_classe:str(f,'class')})})}><label>Matricule (facultatif)<input name="ref" maxLength={80} placeholder="Laisser vide si aucun matricule"/></label>{field('name','Nom complet')}<Choix name="class" label="Classe" options={classes}/></Bloc>
      <Bloc title="Modifier un élève" busy={busy} submit={run(async f=>{confirm();await rpc('modifier_eleve',{p_student:eleveEdition,p_nom:str(f,'name'),p_classe:str(f,'class')});setEleveEdition('')})}>
        <label>Élève à modifier<select required value={eleveEdition} onChange={e=>setEleveEdition(e.target.value)}><option value="">Sélectionner</option>{eleves.map(e=><option key={e.id} value={e.id}>{e.label}</option>)}</select></label>
        {eleveEdition&&<div key={eleveEdition}><label>Nom complet<input name="name" required minLength={2} maxLength={160} defaultValue={d.eleves.find(e=>e.id===eleveEdition)?.full_name}/></label><label>Classe<select name="class" required defaultValue={d.eleves.find(e=>e.id===eleveEdition)?.class_id??''}><option value="">Sélectionner</option>{classes.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label></div>}
      </Bloc>
      <Bloc title="Affecter plusieurs élèves" busy={busy} submit={run(async f=>{const ids=f.getAll('students').map(String);if(!ids.length||ids.length>100)throw Error('lot');confirm();await rpc('affecter_eleves',{p_eleves:ids,p_classe:str(f,'class')})})}><StudentSelection data={d} initial={preselected}/><Choix name="class" label="Classe de destination" options={classes}/></Bloc>
      <Bloc title="Désactiver un élève" busy={busy} submit={run(async f=>{if(!window.confirm('Désactiver cet élève et révoquer définitivement ses badges ?'))throw Error('annule');await rpc('desactiver_eleve',{p_eleve:str(f,'student')})})}>{student}<p>Les badges et accès seront révoqués. L’historique des passages sera conservé.</p></Bloc>
      <Bloc title="Historique des affectations" busy={busy} action="Consulter" submit={run(async f=>{const id=str(f,'student');setHistorique({student:id,offset:0,rows:await rpc('historique_affectations',{p_eleve:id,p_offset:0})})})}><Choix name="student" label="Élève" options={d.eleves.map(e=>({id:e.id,label:e.full_name+(e.active?'':' (inactif)')}))}/></Bloc>
      {historique&&<article className="gestion-bloc"><h2>Changements de classe — {d.eleves.find(e=>e.id===historique.student)?.full_name}</h2>{!historique.rows.length&&<p>Aucun changement sur cette page.</p>}<ul>{historique.rows.map((r,i)=><li key={i}>{new Date(r.date_modification).toLocaleString('fr-FR')} : {r.ancienne_classe??'Sans classe'} → {r.nouvelle_classe??'Sans classe'}</li>)}</ul>{[-50,50].map(delta=><button key={delta} disabled={busy||(delta<0?historique.offset===0:historique.rows.length<50)} onClick={()=>void run(async()=>{const offset=historique.offset+delta;setHistorique({...historique,offset,rows:await rpc('historique_affectations',{p_eleve:historique.student,p_offset:offset})})})(new FormData())}>{delta<0?'Précédent':'Suivant'}</button>)}</article>}
      <Bloc title="Import CSV" busy={busy||csvLoading} action={preview&&!preview.erreurs.length?'Importer '+preview.total.toLocaleString('fr-FR')+' élèves':'Vérifier le fichier'} submit={run(async()=>{
        if(csvLoading)throw new CsvImportError('La lecture du fichier est en cours.')
        if(!csv)throw new CsvImportError('Sélectionnez un fichier CSV.')
        const rows=lireCsv(csv)
        if(!preview||preview.erreurs.length){
          setPreview(null);setCsvAccepted(false)
          const result=importResult.parse(await rpc('importer_eleves',{p_rows:rows,p_preview:true}))
          setPreview(result)
          return result.erreurs.length?'Aucun élève ajouté. Corrigez les lignes signalées.':'Vérification terminée : aucun élève ajouté pour le moment. Cliquez sur « Importer '+result.total.toLocaleString('fr-FR')+' élèves ».'
        }
        if(rows.some(r=>!r.reference)&&!csvAccepted)throw new CsvImportError('Confirmez que les élèves sans matricule doivent être ajoutés comme nouveaux dossiers.')
        const result=importResult.parse(await rpc('importer_eleves',{p_rows:rows,p_preview:false}))
        if(!result.applique||result.erreurs.length){setPreview(result);setCsvAccepted(false);throw new CsvImportError('Importation refusée par le serveur. Aucun ajout confirmé : vérifiez les erreurs.')}
        setPreview(null);setCsv('');setCsvName('');setCsvAccepted(false)
        const next=new URLSearchParams(params);next.delete('action');setParams(next,{replace:true})
        setRegistryVersion(v=>v+1);recharger()
        return result.nouveaux===0?'Importation terminée : les '+result.total+' dossiers sont déjà enregistrés. Aucun doublon ajouté.':'Importation terminée : '+result.nouveaux+' nouvel(aux) élève(s) enregistré(s) sur '+result.total+' lignes. Actualisation du registre.'
      })}>
        <p>Colonnes : matricule, nom, classe (ou nom, classe). Le matricule est facultatif. {MAX_CSV_STUDENTS.toLocaleString('fr-FR')} élèves maximum par fichier.</p>
        <input aria-label="Fichier CSV" type="file" accept=".csv,text/csv" disabled={busy} onChange={async e=>{const f=e.target.files?.[0],id=++csvRead.current;setPreview(null);setCsvAccepted(false);setCsv('');setCsvName(f?.name??'');setMessage('');setError(false);setCsvLoading(false);if(!f)return;if(f.size>MAX_CSV_BYTES){setError(true);setMessage('Le fichier dépasse 2 Mo. Choisissez un fichier plus petit.');return}setCsvLoading(true);try{const value=await f.text();if(csvRead.current===id)setCsv(value)}catch{if(csvRead.current===id){setError(true);setMessage('Impossible de lire le fichier CSV.')}}finally{if(csvRead.current===id)setCsvLoading(false)}}}/>
        {csvName&&<p>{csvName}{csvLoading?' · Lecture en cours…':''}</p>}
        {preview&&<section className="rd-csv-preview" aria-label="Résultat de la vérification">
          <div className="rd-csv-metrics"><div><strong>{preview.total}</strong><span>Élèves</span></div><div><strong>{preview.nouveaux}</strong><span>Nouveaux</span></div><div><strong>{preview.erreurs.length}</strong><span>Erreurs</span></div></div>
          {preview.erreurs.length>0?<div role="alert"><p>Les données n’ont pas été importées.</p><ul>{preview.erreurs.slice(0,50).map(x=><li key={x.ligne}>Élève ligne {x.ligne} : {({FORMAT:'Format incorrect',VALEURS_INVALIDES:'Nom, classe ou matricule invalide',REFERENCE_DUPLIQUEE:'Matricule répété dans le fichier',REFERENCE_EN_CONFLIT:'Matricule déjà attribué à un dossier différent'} as Record<string,string>)[x.code]??'Donnée invalide'}</li>)}</ul>{preview.erreurs.length>50&&<p>{preview.erreurs.length-50} autre(s) erreur(s).</p>}</div>:<><p>Prêt à importer : {preview.nouveaux} nouveau(x) dossier(s), {preview.valides-preview.nouveaux} déjà présent(s). La vérification seule n’ajoute aucun élève.</p>{lireCsv(csv).some(r=>!r.reference)&&<label><input type="checkbox" checked={csvAccepted} onChange={e=>setCsvAccepted(e.target.checked)} required/> Je confirme que les élèves sans matricule doivent être ajoutés comme nouveaux dossiers.</label>}</>}

        </section>}
      </Bloc>
    </>}
    {page==='parents'&&<>
      <Bloc title="Inviter un parent" busy={busy} submit={run(async f=>{setInvitation(await rpc('inviter_utilisateur',{p_email:str(f,'email'),p_role:'PARENT',p_eleve:str(f,'student')}))})}>{student}{field('email','Adresse e-mail','email')}<label><input type="checkbox" required/> Autorité légale vérifiée</label></Bloc>
    </>}
    {page==='agents'&&<>
      <Bloc title="Inviter un agent" busy={busy} submit={run(async f=>{setInvitation(await rpc('inviter_utilisateur',{p_email:str(f,'email'),p_role:'AGENT',p_eleve:null}))})}>{field('email','Adresse e-mail','email')}</Bloc>
    </>}
      {invitation&&<div className="gestion-fiche"><h2>Code d’invitation</h2><p>À remettre uniquement à la personne invitée. Valable 24 h.</p><output>{invitation}</output><button onClick={()=>setInvitation('')}>Masquer le code</button></div>}
    {page==='parents'&&<>
      <Bloc title="Retirer un lien parental" busy={busy} submit={run(async f=>{confirm();await rpc('retirer_lien_parent',{p_parent:str(f,'parent'),p_eleve:str(f,'student')})})}><Choix name="parent" label="Parent" options={parents}/>{student}</Bloc>
    </>}
    {page==='agents'&&<>
      <Bloc title="Désactiver un agent" busy={busy} submit={run(async f=>{confirm();await rpc('desactiver_agent',{p_agent:str(f,'agent')})})}><Choix name="agent" label="Agent" options={agents.filter(a=>a.active)}/></Bloc>

    </>}
    {page==='badges'&&<>
      <Bloc title="Préparer des fiches d’activation" busy={busy} action="Créer les fiches" submit={run(async f=>{const ids=f.getAll('students').map(String);if(!ids.length||ids.length>100)throw Error('lot');if(!window.confirm('Générer les PIN pour '+ids.length+' élève(s) ? Pour les badges déjà attribués, les anciens PIN et sessions seront annulés.'))throw Error('annule');const result=await rpc('generer_activations_badges',{p_eleves:ids,p_reemission:f.has('reissue')}) as Activation[];setActivations(previous=>[...result,...previous.filter(a=>!ids.includes(a.student_id))])})}><StudentSelection data={d} initial={preselected}/><label><input type="checkbox" name="reissue"/> Remplacer les badges existants</label></Bloc>
      <Bloc title="État d’un badge" busy={busy} submit={run(async f=>{confirm();await rpc('modifier_etat_badge',{identifiant_badge:str(f,'badge'),nouvel_etat:str(f,'status')})})}><Choix name="badge" label="Badge" options={badges}/><Choix name="status" label="Nouvel état" options={[{id:'ACTIVE',label:'Actif'},{id:'SUSPENDED',label:'Suspendu'},{id:'LOST',label:'Perdu'},{id:'REVOKED',label:'Révoqué'}]}/></Bloc>
      <Bloc title="Révoquer l’accès élève" busy={busy} submit={run(async f=>{confirm();await rpc('revoquer_acces_eleve',{p_eleve:str(f,'student')})})}>{student}</Bloc>
      <Bloc title="Portrait de référence" busy={busy} submit={run(async f=>{const file=f.get('photo');if(!(file instanceof File))throw Error('photo');await rpc('enregistrer_photo_controle',{p_student:str(f,'student'),p_jpeg_base64:await portrait(file)})})}>{student}<PortraitInput/><p>Photo réservée au contrôle visuel par les agents autorisés.</p></Bloc>
      <Bloc title="Supprimer un portrait" busy={busy} submit={run(async f=>{confirm();await rpc('supprimer_photo_controle',{p_student:str(f,'student')})})}>{student}</Bloc>
    </>}
    {page==='parametres'&&<><SettingsPanel data={d} name={nom} onAction={ouvrirAction} onLogout={deconnecter}/>
      <Bloc title="Activer le contrôle visuel" busy={busy} submit={run(async()=>{confirm();await rpc('activer_controle_visuel')})}><p>Activer après avoir préparé les portraits et les terminaux. La confirmation visuelle devient obligatoire.</p></Bloc>
    </>}
    {page==='controles'&&<>
      <Bloc title="Créer un point de contrôle" busy={busy} submit={run(async f=>{await rpc('creer_point_controle',{p_label:str(f,'name'),p_type:str(f,'type')})})}>{field('name','Libellé')}<Choix name="type" label="Type" options={[{id:'ENTRY',label:'Entrée'},{id:'EXIT',label:'Sortie'},{id:'BUS',label:'Autobus'}]}/></Bloc>
    </>}

    {page==='itineraires'&&<><ClassSchedules db={db} school={ecole} data={d} onSaved={recharger}/>
      <Bloc title="Configurer un itinéraire" busy={busy} submit={run(async f=>{const ids=f.getAll('students').map(String);if(!ids.length||ids.length>100)throw Error('lot');confirm();await rpc('configurer_itineraires_lot',{p_eleves:ids,p_start:str(f,'start'),p_end:str(f,'end')||null,p_windows:windows})})}><StudentSelection data={d} initial={preselected}/><p>Les mêmes horaires seront appliqués à tous les élèves sélectionnés. Un conflit avec un itinéraire existant annule tout le lot.</p>{field('start','Date de début','date')}<label>Date de fin (facultative)<input name="end" type="date"/></label>{windows.map((w,i)=><fieldset key={i}><legend>Étape {i+1}</legend><label>Point<select required value={w.pointId} onChange={e=>setWindows(x=>x.map((v,j)=>j===i?{...v,pointId:e.target.value}:v))}><option value="">Sélectionner</option>{points.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>{(['start','end'] as const).map(k=><label key={k}>{k==='start'?'Début':'Fin'}<input type="time" required value={w[k]} onChange={e=>setWindows(x=>x.map((v,j)=>j===i?{...v,[k]:e.target.value}:v))}/></label>)}<div className="gestion-jours">{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].map((day,j)=><label key={day}><input type="checkbox" checked={w.weekdays.includes(j+1)} onChange={e=>setWindows(x=>x.map((v,k)=>k===i?{...v,weekdays:e.target.checked?[...v.weekdays,j+1]:v.weekdays.filter(n=>n!==j+1)}:v))}/>{day}</label>)}</div>{windows.length>1&&<button type="button" onClick={()=>setWindows(x=>x.filter((_,j)=>j!==i))}>Retirer cette étape</button>}</fieldset>)}<button type="button" disabled={windows.length>=20} onClick={()=>setWindows(x=>[...x,{pointId:'',start:'15:30',end:'16:15',weekdays:[1,2,3,4,5]}])}>Ajouter une étape</button></Bloc>
      <Bloc title="Désactiver un itinéraire" busy={busy} submit={run(async f=>{confirm();await rpc('desactiver_itineraire',{p_id:str(f,'itinerary')})})}><Choix name="itinerary" label="Itinéraire" options={d.trajets.filter(t=>t.active).map(t=>({id:t.id,label:(eleves.find(e=>e.id===t.student_id)?.label??'Élève')+' · '+t.valid_from}))}/></Bloc>
      <Bloc title="Vérifier la chronologie" busy={busy} action="Vérifier" submit={run(async f=>{setChronologie(null);const student=str(f,'student'),day=str(f,'day');setChronologie({student,day,rows:await rpc('verifier_chronologie_eleve',{p_student:student,p_day:day})})})}>{student}{field('day','Date','date')}</Bloc>
      {chronologie&&<article className="gestion-bloc"><h2>Diagnostic — {d.eleves.find(e=>e.id===chronologie.student)?.full_name} · {chronologie.day}</h2><p>Diagnostic indicatif, recalculé après chaque consultation. Les passages non synchronisés ne sont pas inclus.</p>{chronologie.rows.length===0?<p>Aucune répétition entrée/sortie détectée.</p>:<ul>{chronologie.rows.map(r=><li key={r.passage_id}>{r.heure} — {r.point==='ENTRY'?'Entrées successives':'Sorties successives'} : à vérifier</li>)}</ul>}</article>}
    </>}
    {page==='exceptions'&&<>
      <Bloc title="Déclarer une exception" busy={busy} submit={run(async f=>{await rpc('creer_exception',{p_student:str(f,'student')||null,p_day:str(f,'day'),p_type:str(f,'type'),p_reason:str(f,'reason')||null})})}><Choix name="student" label="Élève (vide pour jour férié)" options={eleves} initial={params.get('student')??''} optional/>{field('day','Date','date')}<Choix name="type" label="Motif" options={[{id:'HOLIDAY',label:'Jour férié'},{id:'EXCUSED_ABSENCE',label:'Absence justifiée'},{id:'EARLY_EXIT',label:'Sortie anticipée'}]}/><label>Précision facultative<input name="reason" maxLength={500}/></label></Bloc>
    </>}
    {(page==='rapports'||page==='parametres')&&<Bloc title="Plafond quotidien des notifications" busy={busy} submit={run(async f=>{await rpc('configurer_plafond_notifications',{p_limit:Number(f.get('limit'))})})}><label>Messages maximum par élève<input type="number" min="0" max="1000" name="limit" defaultValue={d.ecole.daily_message_limit} required/></label><p>Les notifications restent simulées.</p></Bloc>}
    {page==='rapports'&&<><article className="gestion-bloc"><p>Les notifications sont préparées et traitées automatiquement par le serveur. Aucun SMS réel n’est envoyé.</p>{anomalyFilter&&<div><p>Notifications de l’anomalie sélectionnée.</p><button type="button" onClick={()=>{const next=new URLSearchParams(params);next.delete('anomalie');setParams(next,{replace:true})}}>Afficher toutes les notifications</button></div>}</article><RegistryTable title="Historique des notifications" columns={['Élève','Message','État','Type']} rows={messages.filter(m=>!anomalyFilter||m.anomaly_id===anomalyFilter).map(m=>({id:m.id,search:studentName(d,m.student_id)+' '+m.text+' '+readable(m.status),detailTitle:'Notification · '+studentName(d,m.student_id),detail:<><Facts items={[["Élève",studentName(d,m.student_id)],['Classe',className(d,m.student_id)],['État',<EventStatus value={m.status}/>],['Type',m.kind==='RECTIFICATION'?'Rectification':'Notification'],['Parent',<RecordLink page="parents" id={m.parent_id}>{parents.find(p=>p.id===m.parent_id)?.label??'Parent associé'}</RecordLink>],['Date',dateTime(d,m.created_at)],['Anomalie',<RecordLink page="anomalies" id={m.anomaly_id}>Consulter l’anomalie</RecordLink>],['Motif de non-envoi',m.suppression_reason??'—']]}/><section className="rd-related"><h3>Message</h3><p className="rd-message-body">{m.text}</p></section><p className="rd-detail-note">Envoi simulé, aucun SMS réel.</p></>,cells:[studentName(d,m.student_id),<span key="msg" className="rd-message-preview">{m.text}</span>,<EventStatus value={m.status}/>,m.kind==='RECTIFICATION'?'Rectification':'Notification']}))}/></>}
    {page==='syntheses'&&<><Bloc title="Produire une synthèse" busy={busy} action="Générer" submit={run(async f=>{setSummary(null);const {data,error}=await db.functions.invoke('generer_synthese',{body:{classId:str(f,'class'),day:str(f,'day')}});if(error)throw error;if(data?.etat==='EN_COURS')return 'Une synthèse identique est en cours. Réessayez dans quelques instants avec la même classe et la même journée.';if(typeof data?.text!=='string')throw Error('synthese');setSummary(data)})}><Choix name="class" label="Classe" options={classes}/>{field('day','Journée','date')}</Bloc>{summary&&<article className="gestion-bloc"><h2>{summary.source==='MODEL'?'Synthèse assistée':'Synthèse standard'}</h2><p>{summary.text}</p>{summary.fallback_reason&&<p>{messageRepli(summary.fallback_reason)}</p>}</article>}</>}
  </div></ManagementFeedbackProvider>
}
