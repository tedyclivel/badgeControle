import {useEffect,useRef,useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import {Plus} from 'lucide-react'
import {StatusBadge} from '../../../design-system/StatusBadge'
import {secondaryPages} from './secondaryPages'
import type {SupabaseClient} from '@supabase/supabase-js'
import {QRCodeSVG} from 'qrcode.react'
import type {Donnees} from '../depot'
import {rubriques,type PageResponsable} from './navigationResponsable'
import {ManagementRegistry} from './ManagementRegistry'
import {RegistryTable} from './RegistryTable'
import {readManagementDirectory,type ManagementDevice} from '../infrastructure/managementDirectory'
import {PortraitInput} from './PortraitInput'
import {StudentSelection} from './StudentSelection'
import {printActivationSheets} from './printActivationSheets'
import {ManagementForm as Bloc,ManagementFeedbackProvider} from './ManagementForm'
import {lireCsv} from '../csv'
import {messageRepli} from '../messageRepli'
import {messageErreurGestion} from '../erreurGestion'
import './gestion.css'
type Option={id:string;label:string}
type Activation={student_id:string;activation_token:string;activation_pin:string;expires_at:string}
async function portrait(file:File){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10_000_000)throw Error('photo');
  const img=await createImageBitmap(file);try{
    const canvas=document.createElement('canvas');const scale=Math.min(1,320/Math.max(img.width,img.height));
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const context=canvas.getContext('2d');if(!context)throw Error('photo');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',.8).split(',')[1];if(!data||data.length>174764)throw Error('photo');return data;
  }finally{img.close()}
}
function Choix({name,label,options,optional=false}:{name:string;label:string;options:Option[];optional?:boolean}){
  return <label>{label}<select name={name} required={!optional} defaultValue=""><option value="">{optional?'Tous / aucun':'Sélectionner'}</option>{options.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
}
export function Gestion({db,d,ecole,page,recharger,nom,deconnecter}:{db:SupabaseClient;d:Donnees;ecole:string;page:PageResponsable;recharger:()=>void;nom:string;deconnecter:()=>void}){
  const [params,setParams]=useSearchParams()
  const intro=secondaryPages[page]
  function ouvrirAction(title:string){const next=new URLSearchParams(params);next.set('action',title);setMessage('');setError(false);setParams(next)}
  const verrou=useRef(false)
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(false);
  const [agents,setAgents]=useState<(Option&{active:boolean})[]>([]),[parents,setParents]=useState<(Option&{active:boolean})[]>([]),[activations,setActivations]=useState<Activation[]>([]),[invitation,setInvitation]=useState(''),[csv,setCsv]=useState(''),[preview,setPreview]=useState<{valides:number;nouveaux:number;erreurs:{ligne:number;code:string}[]}|null>(null)
  const [eleveEdition,setEleveEdition]=useState('')
  const [parentLinks,setParentLinks]=useState<{parent_id:string;student_id:string}[]>([])
  const [devices,setDevices]=useState<ManagementDevice[]>([])
  const [historique,setHistorique]=useState<{student:string;offset:number;rows:{date_modification:string;ancienne_classe:string|null;nouvelle_classe:string|null}[]}|null>(null)
  const [chronologie,setChronologie]=useState<{student:string;day:string;rows:{passage_id:string;heure:string;point:string;precedent:string}[]}|null>(null)
  const [windows,setWindows]=useState([{pointId:'',start:'07:00',end:'07:45',weekdays:[1,2,3,4,5]}])
  const [messages,setMessages]=useState<{id:string;student_id:string;text:string;status:string;kind:string;suppression_reason:string|null}[]>([])
  const [summary,setSummary]=useState<{text:string;source:string;fallback_reason:string|null}|null>(null)
  const eleves=d.eleves.filter(x=>x.active).map(x=>({id:x.id,label:x.full_name+' · '+(d.classes.find(c=>c.id===x.class_id)?.name??'Sans classe')}))
  const classes=d.classes.map(c=>({id:c.id,label:c.name})),points=d.points.map(p=>({id:p.id,label:p.label})),badges=d.badges.map(b=>({id:b.id,label:(d.eleves.find(e=>e.id===b.student_id)?.full_name??'Élève')+' · '+({ACTIVE:'Actif',SUSPENDED:'Suspendu',LOST:'Perdu',REVOKED:'Révoqué'}[b.status]??'Indisponible')}))
  useEffect(()=>{let active=true;void readManagementDirectory(db,ecole).then(result=>{if(!active)return;setAgents(result.agents.map(a=>({id:a.id,label:a.full_name,active:a.active})));setParents(result.parents.map(p=>({id:p.parent_id,label:p.full_name,active:p.active})));setDevices(result.devices);setParentLinks(result.links);setMessages(result.messages)}).catch(()=>{if(active){setError(true);setMessage('Impossible de charger les agents, parents, terminaux ou notifications. Réessayez en ouvrant à nouveau cette rubrique.')}});return()=>{active=false}},[db,ecole,d])
  const rpc=async(name:string,args:Record<string,unknown>={})=>{const {data,error}=await db.rpc(name,args);if(error)throw error;return data}
  const run=(fn:(f:FormData)=>Promise<void|string>)=>async(f:FormData)=>{if(verrou.current)return;verrou.current=true;setBusy(true);setError(false);setMessage('');try{const resultat=await fn(f);setMessage(resultat??'Opération effectuée.');if(!resultat)recharger()}catch(e){if(e instanceof Error&&e.message==='annule')return;setError(true);setMessage(messageErreurGestion(e))}finally{verrou.current=false;setBusy(false)}}
  const str=(f:FormData,k:string)=>String(f.get(k)??'').trim();
  const field=(name:string,label:string,type='text')=><label>{label}<input name={name} type={type} required /></label>;
  const confirm=()=>{if(!window.confirm('Confirmer cette opération ?'))throw Error('annule')};
  const student=<Choix name="student" label="Élève" options={eleves}/>;
  return <ManagementFeedbackProvider value={{message,error,actionsEnEntete:true,beginAction:()=>{setMessage('');setError(false)}}}><div className="gestion"><header className="gestion-intro"><div><p className="rd-section-eyebrow">Gestion de l’établissement</p><h2>{rubriques.find(r=>r.id===page)?.label}</h2><p>{intro?.description??'Consultez les informations de votre établissement.'}</p></div>{(intro?.action||intro?.otherActions?.length)&&<div className="rd-page-actions" role="group" aria-label="Actions de la rubrique">{intro.action&&<button type="button" className="rd-page-primary" onClick={()=>ouvrirAction(intro.action!)}><Plus size={18} aria-hidden="true"/>{intro.button}</button>}{intro.otherActions?.map(title=><button key={title} type="button" className="rd-page-action" onClick={()=>ouvrirAction(title)}>{title}</button>)}</div>}</header><div className="gestion-resume">{page==='classes'?<><span><b>{d.classes.length}</b> classes</span><span><b>{eleves.length}</b> élèves actifs</span><span><b>{agents.filter(a=>a.active).length}</b> agents actifs</span></>:page==='badges'?<><span><b>{d.badges.filter(b=>b.status==='ACTIVE').length}</b> badges actifs</span><span><b>{d.badges.length}</b> badges enregistrés</span></>:page==='controles'?<><span><b>{d.points.length}</b> points de contrôle</span><span><b>{d.trajets.filter(t=>t.active).length}</b> itinéraires actifs</span></>:page==='rapports'?<span><b>{d.messagesEnAttente}</b> messages en attente</span>:null}</div>{message&&<p className={error?'gestion-feedback erreur':'gestion-feedback'} role={error?'alert':'status'}>{message}</p>}
    <ManagementRegistry data={d} page={page}/>
    {page==='agents'&&<RegistryTable title="Agents de contrôle" columns={['Nom','État','Terminaux enregistrés']} rows={agents.map(a=>({id:a.id,search:a.label,cells:[a.label,<StatusBadge tone={a.active?'success':'neutral'}>{a.active?'Actif':'Inactif'}</StatusBadge>,devices.filter(t=>t.agent_id===a.id).map(t=>t.label).join(', ')||'Aucun']}))}/>}
    {page==='parents'&&<RegistryTable title="Parents rattachés à l’établissement" columns={['Nom','État','Enfants associés']} rows={parents.map(p=>({id:p.id,search:p.label,cells:[p.label,<StatusBadge tone={p.active?'success':'neutral'}>{p.active?'Actif':'Inactif'}</StatusBadge>,parentLinks.filter(l=>l.parent_id===p.id).map(l=>eleves.find(e=>e.id===l.student_id)?.label??'Élève inactif').join(', ')]}))}/>}
    {page==='terminaux'&&<RegistryTable title="Terminaux enregistrés" columns={['Nom','Agent','Autorisation','Enregistrement']} rows={devices.map(t=>({id:t.id,search:t.label+' '+(agents.find(a=>a.id===t.agent_id)?.label??''),cells:[t.label,agents.find(a=>a.id===t.agent_id)?.label??'Agent inactif ou indisponible',<StatusBadge tone={t.active?'success':'neutral'}>{t.active?'Autorisé':'Désactivé'}</StatusBadge>,new Date(t.registered_at).toLocaleDateString('fr-FR')]}))}/>}
    {page==='classes'&&<>
      <Bloc title="Créer une classe" busy={busy} submit={run(async f=>{await rpc('creer_classe',{p_nom:str(f,'name')})})}>{field('name','Nom de la classe')}</Bloc>
      <Bloc title="Renommer une classe" busy={busy} submit={run(async f=>{confirm();await rpc('renommer_classe',{p_classe:str(f,'class'),p_nom:str(f,'name')})})}><Choix name="class" label="Classe" options={classes}/><label>Nouveau nom<input name="name" required maxLength={80}/></label></Bloc>
    </>}
    {page==='eleves'&&<>
      <Bloc title="Inscrire un élève" busy={busy} submit={run(async f=>{await rpc('creer_eleve',{p_reference:str(f,'ref'),p_nom:str(f,'name'),p_classe:str(f,'class')})})}>{field('ref','Référence scolaire')}{field('name','Nom complet')}<Choix name="class" label="Classe" options={classes}/></Bloc>
      <Bloc title="Modifier un élève" busy={busy} submit={run(async f=>{confirm();await rpc('modifier_eleve',{p_student:eleveEdition,p_nom:str(f,'name'),p_classe:str(f,'class')});setEleveEdition('')})}>
        <label>Élève à modifier<select required value={eleveEdition} onChange={e=>setEleveEdition(e.target.value)}><option value="">Sélectionner</option>{eleves.map(e=><option key={e.id} value={e.id}>{e.label}</option>)}</select></label>
        {eleveEdition&&<div key={eleveEdition}><label>Nom complet<input name="name" required minLength={2} maxLength={160} defaultValue={d.eleves.find(e=>e.id===eleveEdition)?.full_name}/></label><label>Classe<select name="class" required defaultValue={d.eleves.find(e=>e.id===eleveEdition)?.class_id??''}><option value="">Sélectionner</option>{classes.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label></div>}
      </Bloc>
      <Bloc title="Affecter plusieurs élèves" busy={busy} submit={run(async f=>{const ids=f.getAll('students').map(String);if(!ids.length||ids.length>100)throw Error('lot');confirm();await rpc('affecter_eleves',{p_eleves:ids,p_classe:str(f,'class')})})}><StudentSelection data={d}/><Choix name="class" label="Classe de destination" options={classes}/></Bloc>
      <Bloc title="Désactiver un élève" busy={busy} submit={run(async f=>{if(!window.confirm('Désactiver cet élève et révoquer définitivement ses badges ?'))throw Error('annule');await rpc('desactiver_eleve',{p_eleve:str(f,'student')})})}>{student}<p>Les badges et accès seront révoqués. L’historique des passages sera conservé.</p></Bloc>
      <Bloc title="Historique des affectations" busy={busy} action="Consulter" submit={run(async f=>{const id=str(f,'student');setHistorique({student:id,offset:0,rows:await rpc('historique_affectations',{p_eleve:id,p_offset:0})})})}><Choix name="student" label="Élève" options={d.eleves.map(e=>({id:e.id,label:e.full_name+(e.active?'':' (inactif)')}))}/></Bloc>
      {historique&&<article className="gestion-bloc"><h2>Changements de classe — {d.eleves.find(e=>e.id===historique.student)?.full_name}</h2>{!historique.rows.length&&<p>Aucun changement sur cette page.</p>}<ul>{historique.rows.map((r,i)=><li key={i}>{new Date(r.date_modification).toLocaleString('fr-FR')} : {r.ancienne_classe??'Sans classe'} → {r.nouvelle_classe??'Sans classe'}</li>)}</ul>{[-50,50].map(delta=><button key={delta} disabled={busy||(delta<0?historique.offset===0:historique.rows.length<50)} onClick={()=>void run(async()=>{const offset=historique.offset+delta;setHistorique({...historique,offset,rows:await rpc('historique_affectations',{p_eleve:historique.student,p_offset:offset})})})(new FormData())}>{delta<0?'Précédent':'Suivant'}</button>)}</article>}
      <Bloc title="Import CSV" busy={busy} action="Vérifier le fichier" submit={run(async()=>{setPreview(await rpc('importer_eleves',{p_rows:lireCsv(csv),p_preview:true}))})}><p>Colonnes : reference, nom, classe. 100 lignes maximum par lot.</p><input aria-label="Fichier CSV" type="file" accept=".csv,text/csv" onChange={async e=>{setPreview(null);const f=e.target.files?.[0];if(f&&f.size<=500000)setCsv(await f.text());else setCsv('')}}/>{preview&&<p>{preview.valides} lignes valides · {preview.nouveaux} nouveaux élèves · {preview.erreurs.length} erreurs {preview.erreurs.map(x=>'Ligne '+x.ligne).join(', ')}</p>}</Bloc>
      {preview&&!preview.erreurs.length&&<button disabled={busy} onClick={()=>void run(async()=>{await rpc('importer_eleves',{p_rows:lireCsv(csv),p_preview:false});setPreview(null)})(new FormData())}>Importer les élèves vérifiés</button>}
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
    {page==='badges'&&<><aside className="gestion-notice"><strong>Avant le premier contrôle</strong><p>Ajoutez un portrait de référence à chaque élève concerné. Après un ajout, l’agent doit choisir « Actualiser le service » pour recevoir les nouveaux portraits.</p></aside>
      <Bloc title="Préparer des fiches d’activation" busy={busy} action="Créer les fiches" submit={run(async f=>{const ids=f.getAll('students').map(String);if(!ids.length||ids.length>100)throw Error('lot');confirm();setActivations(await rpc('generer_activations_badges',{p_eleves:ids,p_reemission:f.has('reissue')}))})}><StudentSelection data={d}/><label><input type="checkbox" name="reissue"/> Remplacer les anciens badges</label></Bloc>
      {activations.length>0&&<button type="button" onClick={e=>{const cards=Array.from(e.currentTarget.closest('.gestion')?.querySelectorAll<HTMLElement>('.gestion-fiche')??[]).filter(card=>card.querySelector('.gestion-pin'));if(!printActivationSheets(cards)){setError(true);setMessage('Autorisez l’ouverture de la fenêtre d’impression, puis réessayez.')}}}>Imprimer toutes les fiches ({activations.length})</button>}
      {activations.map(a=><article key={a.student_id} className="gestion-fiche"><h2>Activation personnelle</h2><p>{eleves.find(e=>e.id===a.student_id)?.label}</p><p>Remettez cette fiche à l’élève. Il ouvre Passage, va dans son espace Élève, scanne ce QR de fiche (ou saisit le code secret) puis saisit le PIN avant {new Date(a.expires_at).toLocaleString('fr-FR')}.</p><div className="gestion-activation-qr"><QRCodeSVG value={a.activation_token} size={176}/></div><p>PIN personnel à quatre chiffres</p><output className="gestion-pin">{a.activation_pin}</output><p>Code secret de la fiche (saisie manuelle)</p><code style={{overflowWrap:'anywhere'}}>{a.activation_token}</code><button onClick={e=>{const card=e.currentTarget.closest('article');if(card&&!printActivationSheets([card])){setError(true);setMessage('Autorisez l’ouverture de la fenêtre d’impression, puis réessayez.')}}}>Imprimer cette fiche</button><button onClick={()=>void navigator.clipboard.writeText(a.activation_token).then(()=>{setError(false);setMessage('Code copié.')}).catch(()=>{setError(true);setMessage('Copie indisponible. Sélectionnez le code pour le copier.')})}>Copier le code secret</button><button onClick={()=>setActivations(x=>x.filter(y=>y.student_id!==a.student_id))}>Masquer</button></article>)}
      <Bloc title="État d’un badge" busy={busy} submit={run(async f=>{confirm();await rpc('modifier_etat_badge',{identifiant_badge:str(f,'badge'),nouvel_etat:str(f,'status')})})}><Choix name="badge" label="Badge" options={badges}/><Choix name="status" label="Nouvel état" options={[{id:'ACTIVE',label:'Actif'},{id:'SUSPENDED',label:'Suspendu'},{id:'LOST',label:'Perdu'},{id:'REVOKED',label:'Révoqué'}]}/></Bloc>
      <Bloc title="Révoquer l’accès élève" busy={busy} submit={run(async f=>{confirm();await rpc('revoquer_acces_eleve',{p_eleve:str(f,'student')})})}>{student}</Bloc>
      <Bloc title="Portrait de référence" busy={busy} submit={run(async f=>{const file=f.get('photo');if(!(file instanceof File))throw Error('photo');await rpc('enregistrer_photo_controle',{p_student:str(f,'student'),p_jpeg_base64:await portrait(file)})})}>{student}<PortraitInput/><p>Photo réservée au contrôle visuel par les agents autorisés.</p></Bloc>
      <Bloc title="Supprimer un portrait" busy={busy} submit={run(async f=>{confirm();await rpc('supprimer_photo_controle',{p_student:str(f,'student')})})}>{student}</Bloc>
    </>}
    {page==='parametres'&&<><section className="rd-card"><h2>Profil et sécurité</h2><p>{nom}</p><p>Responsable de {d.ecole.name}. Les droits d’accès et la validité de la session sont vérifiés par le serveur.</p><button onClick={deconnecter}>Se déconnecter</button></section>
      <Bloc title="Activer le contrôle visuel" busy={busy} submit={run(async()=>{confirm();await rpc('activer_controle_visuel')})}><p>Activer après avoir préparé les portraits et les terminaux. La confirmation visuelle devient obligatoire.</p></Bloc>
    </>}
    {page==='controles'&&<>
      <Bloc title="Créer un point de contrôle" busy={busy} submit={run(async f=>{await rpc('creer_point_controle',{p_label:str(f,'name'),p_type:str(f,'type')})})}>{field('name','Libellé')}<Choix name="type" label="Type" options={[{id:'ENTRY',label:'Entrée'},{id:'EXIT',label:'Sortie'},{id:'BUS',label:'Autobus'}]}/></Bloc>
    </>}
    {page==='terminaux'&&<>
      <Bloc title="Enregistrer un terminal" busy={busy} submit={run(async f=>{await rpc('enregistrer_terminal',{p_agent:str(f,'agent'),p_label:str(f,'name')})})}><Choix name="agent" label="Agent" options={agents.filter(a=>a.active)}/>{field('name','Nom du terminal')}</Bloc>
    </>}
    {page==='itineraires'&&<>
      <Bloc title="Configurer un itinéraire" busy={busy} submit={run(async f=>{await rpc('configurer_itineraire',{p_student:str(f,'student'),p_start:str(f,'start'),p_end:str(f,'end')||null,p_windows:windows})})}>{student}{field('start','Date de début','date')}<label>Date de fin (facultative)<input name="end" type="date"/></label>{windows.map((w,i)=><fieldset key={i}><legend>Étape {i+1}</legend><label>Point<select required value={w.pointId} onChange={e=>setWindows(x=>x.map((v,j)=>j===i?{...v,pointId:e.target.value}:v))}><option value="">Sélectionner</option>{points.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>{(['start','end'] as const).map(k=><label key={k}>{k==='start'?'Début':'Fin'}<input type="time" required value={w[k]} onChange={e=>setWindows(x=>x.map((v,j)=>j===i?{...v,[k]:e.target.value}:v))}/></label>)}<div className="gestion-jours">{['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].map((day,j)=><label key={day}><input type="checkbox" checked={w.weekdays.includes(j+1)} onChange={e=>setWindows(x=>x.map((v,k)=>k===i?{...v,weekdays:e.target.checked?[...v.weekdays,j+1]:v.weekdays.filter(n=>n!==j+1)}:v))}/>{day}</label>)}</div>{windows.length>1&&<button type="button" onClick={()=>setWindows(x=>x.filter((_,j)=>j!==i))}>Retirer cette étape</button>}</fieldset>)}<button type="button" disabled={windows.length>=20} onClick={()=>setWindows(x=>[...x,{pointId:'',start:'15:30',end:'16:15',weekdays:[1,2,3,4,5]}])}>Ajouter une étape</button></Bloc>
      <Bloc title="Désactiver un itinéraire" busy={busy} submit={run(async f=>{confirm();await rpc('desactiver_itineraire',{p_id:str(f,'itinerary')})})}><Choix name="itinerary" label="Itinéraire" options={d.trajets.filter(t=>t.active).map(t=>({id:t.id,label:(eleves.find(e=>e.id===t.student_id)?.label??'Élève')+' · '+t.valid_from}))}/></Bloc>
      <Bloc title="Vérifier la chronologie" busy={busy} action="Vérifier" submit={run(async f=>{setChronologie(null);const student=str(f,'student'),day=str(f,'day');setChronologie({student,day,rows:await rpc('verifier_chronologie_eleve',{p_student:student,p_day:day})})})}>{student}{field('day','Date','date')}</Bloc>
      {chronologie&&<article className="gestion-bloc"><h2>Diagnostic — {d.eleves.find(e=>e.id===chronologie.student)?.full_name} · {chronologie.day}</h2><p>Diagnostic indicatif, recalculé après chaque consultation. Les passages non synchronisés ne sont pas inclus.</p>{chronologie.rows.length===0?<p>Aucune répétition entrée/sortie détectée.</p>:<ul>{chronologie.rows.map(r=><li key={r.passage_id}>{r.heure} — {r.point==='ENTRY'?'Entrées successives':'Sorties successives'} : à vérifier</li>)}</ul>}</article>}
    </>}
    {page==='exceptions'&&<>
      <Bloc title="Déclarer une exception" busy={busy} submit={run(async f=>{await rpc('creer_exception',{p_student:str(f,'student')||null,p_day:str(f,'day'),p_type:str(f,'type'),p_reason:str(f,'reason')||null})})}><Choix name="student" label="Élève (vide pour jour férié)" options={eleves} optional/>{field('day','Date','date')}<Choix name="type" label="Motif" options={[{id:'HOLIDAY',label:'Jour férié'},{id:'EXCUSED_ABSENCE',label:'Absence justifiée'},{id:'EARLY_EXIT',label:'Sortie anticipée'}]}/><label>Précision facultative<input name="reason" maxLength={500}/></label></Bloc>
    </>}
    {page==='rapports'&&<><Bloc title="Plafond quotidien des notifications" busy={busy} submit={run(async f=>{await rpc('configurer_plafond_notifications',{p_limit:Number(f.get('limit'))})})}><label>Messages maximum par élève<input type="number" min="0" max="1000" name="limit" required/></label></Bloc><article className="gestion-bloc"><h2>Notifications</h2><button disabled={busy} onClick={()=>void run(async()=>{const {error}=await db.functions.invoke('simuler_notifications',{body:{limite:100}});if(error)throw error})(new FormData())}>Simuler les envois en attente</button><ul className="rd-notification-list" tabIndex={0} aria-label="Historique des notifications">{messages.map(m=><li key={m.id}><strong>{eleves.find(e=>e.id===m.student_id)?.label??'Élève'}</strong><p>{m.text}</p><StatusBadge tone={m.status==='SIMULATED'?'info':m.status==='FAILED'?'error':m.status==='PENDING'?'warning':'neutral'}>{{PENDING:'En attente',SIMULATED:'Envoi simulé',SUPPRESSED:'Non envoyé',FAILED:'Échec'}[m.status]??'À vérifier'}{m.kind==='RECTIFICATION'?' · Rectification':''}</StatusBadge>{m.suppression_reason&&<p>{m.suppression_reason}</p>}</li>)}</ul></article></>}
    {page==='syntheses'&&<><Bloc title="Produire une synthèse" busy={busy} action="Générer" submit={run(async f=>{setSummary(null);const {data,error}=await db.functions.invoke('generer_synthese',{body:{classId:str(f,'class'),day:str(f,'day')}});if(error)throw error;if(data?.etat==='EN_COURS')return 'Une synthèse identique est en cours. Réessayez dans quelques instants avec la même classe et la même journée.';if(typeof data?.text!=='string')throw Error('synthese');setSummary(data)})}><Choix name="class" label="Classe" options={classes}/>{field('day','Journée','date')}</Bloc>{summary&&<article className="gestion-bloc"><h2>{summary.source==='MODEL'?'Synthèse assistée':'Synthèse standard'}</h2><p>{summary.text}</p>{summary.fallback_reason&&<p>{messageRepli(summary.fallback_reason)}</p>}</article>}</>}
  </div></ManagementFeedbackProvider>
}
