import {estErreurReseau} from '../auth/accesLocal'
import {StatusBadge} from '../../design-system/StatusBadge'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {Camera,Check,LogOut,RefreshCw,ScanLine,UserRound,X} from 'lucide-react'
import {z} from 'zod'
import {BaseLocaleAgent} from '../../infrastructure/persistance/base_locale_agent'
import {verifierCodeQrSansConsommer} from '../../domaine/scan/valider_code_qr_hors_ligne'
import type {CodeQrSigne,PassageLocalVerifie} from '../../domaine/scan/types'
import {chargerService,dernierService,effacerPortraits,lireIdentite,preparerService,scopeAgent,serviceValide,type Service,type Point} from './application/preparation'
import {synchroniserPassagesEnAttente} from './application/synchroniser_passages'
import {PasserelleSynchronisationSupabase} from './infrastructure/passerelle_synchronisation_supabase'
import {cameraQrDisponible,detectionQrDisponible,demarrerDetectionQr,fermerCamera,ouvrirCamera} from './infrastructure/camera_qr'
import {demanderAppareil,type InstallationAgent} from './infrastructure/installationAgent'
import {InstallPWAPrompt} from './presentation/InstallPWAPrompt'
import './controle.css'
export interface AgentConnecte{readonly id:string;readonly full_name:string;readonly school_id:string}
type Identite={passage:PassageLocalVerifie;url:string|null;fullName:string;className:string|null;photoVersion:string|null}
const qrSchema=z.object({donnees:z.object({version:z.literal(1),identifiantCodeQr:z.string().uuid(),identifiantBadge:z.string().uuid(),identifiantEcole:z.string().uuid(),numeroSequence:z.number().int().positive(),valableDepuis:z.string(),valableJusqua:z.string()}),signatureBase64:z.string().regex(/^[A-Za-z0-9_-]{86}$/)})
const localMessages:Record<string,string>={FORMAT_INVALIDE:'Badge illisible.',ECOLE_INCORRECTE:'Badge d’un autre établissement.',CLE_PUBLIQUE_ABSENTE:'Préparez votre service avant de contrôler.',SIGNATURE_INVALIDE:'Badge non reconnu.',PAS_ENCORE_VALIDE:'Badge pas encore valable.',EXPIRE:'Badge expiré.',BADGE_REVOQUE:'Badge désactivé.',CODE_QR_DEJA_CONSOMME:'Ce badge a déjà été présenté.'}
const messageErreurPreparation=(error:unknown,fallback:string)=>error instanceof Error&&error.message==='secure-context-required'?'Sur ce téléphone, ouvrez Passage via HTTPS (ou localhost sur ce même appareil) pour préparer le service.':fallback
type EleveManuel={student_id:string;full_name:string;class_name:string|null}
type PorteeFile=Pick<Service,'agentId'|'schoolId'|'deviceId'>
export function EcranAgent({db,agent,deconnecter,horsLigne=false}:{readonly db:SupabaseClient;readonly agent:AgentConnecte;readonly deconnecter:()=>void;readonly horsLigne?:boolean}){
  const [service,setService]=useState<Service|null>(null),[installation,setInstallation]=useState<InstallationAgent|null>(null),[points,setPoints]=useState<Point[]>([]),[device,setDevice]=useState(''),[point,setPoint]=useState('')
  const [reseau,setOnline]=useState(navigator.onLine),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failure,setFailure]=useState(false),[pending,setPending]=useState(0),[rejected,setRejected]=useState(0),[motifsRejets,setMotifsRejets]=useState<Record<string,number>>({})
  const online=reseau&&!horsLigne
  const [identite,setIdentite]=useState<Identite|null>(null),[photoLoaded,setPhotoLoaded]=useState(false),[camera,setCamera]=useState(false),[manual,setManual]=useState(false),[results,setResults]=useState<EleveManuel[]>([]),[chosen,setChosen]=useState<{eleve:EleveManuel;id:string}|null>(null)
  const refreshRequired=useRef(false),[refreshVersion,setRefreshVersion]=useState(0)
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const lock=useRef(false),decisionLock=useRef(false),syncing=useRef(false),video=useRef<HTMLVideoElement>(null),serviceRef=useRef<Service|null>(null),portraitRef=useRef<string|null>(null)
  const setActive=(s:Service|null)=>{serviceRef.current=s;setService(s)}
  const feedback=useCallback((text:string,error=false)=>{setMessage(text);setFailure(error)},[])
  const actualiser=useCallback(async(s:PorteeFile)=>{const local=new BaseLocaleAgent(scopeAgent(s.agentId,s.schoolId,s.deviceId));try{setPending(await local.passagesEnAttente.where('etatSynchronisation').equals('EN_ATTENTE').count());const refus=await local.passagesEnAttente.where('etatSynchronisation').equals('REJETE').toArray();setRejected(refus.length);const motifs:Record<string,number>=Object.create(null);for(const e of refus){const motif=e.motifRejetSynchronisation??'INCONNU';motifs[motif]=(motifs[motif]??0)+1}setMotifsRejets(motifs)}finally{local.close()}},[])
  const reprisesSync=useRef(new Map<string,{echecs:number;prochain:number}>())
  const synchroniser=useCallback(async(s:PorteeFile,forcer=false)=>{
    if(!navigator.onLine||syncing.current)return;
    const scope=scopeAgent(s.agentId,s.schoolId,s.deviceId)
    if(forcer)reprisesSync.current.delete(scope)
    if((reprisesSync.current.get(scope)?.prochain??0)>Date.now())return;
    syncing.current=true;
    function reporter(){const echecs=Math.min(6,(reprisesSync.current.get(scope)?.echecs??0)+1);reprisesSync.current.set(scope,{echecs,prochain:Date.now()+Math.min(300000,15000*2**(echecs-1))})}
    async function work(){const local=new BaseLocaleAgent(scope);try{const bilan=await synchroniserPassagesEnAttente(local,new PasserelleSynchronisationSupabase(db));if(bilan.aReessayer)reporter();else reprisesSync.current.delete(scope)}finally{local.close()}}
    try{if(navigator.locks)await navigator.locks.request('passage-sync:'+scope,{ifAvailable:true},async l=>{if(l)await work()});else await work()}
    catch{reporter();feedback('Transmission reportée. Vos passages restent enregistrés sur cet appareil.',true)}
    finally{syncing.current=false;await actualiser(s).catch(()=>feedback('État local indisponible. Les passages non acquittés ne sont pas effacés.',true))}
  },[db,actualiser,feedback])
  const chargerListes=useCallback(async()=>{
    const p=await db.from('checkpoints').select('id,label,type').eq('school_id',agent.school_id).eq('active',true).order('label')
    if(p.error)throw p.error
    setPoints(p.data)
    setPoint(old=>p.data.some(x=>x.id===old)?old:p.data.length===1?p.data[0].id:'')
    // An already prepared legacy device keeps its scope and unsent events.
    const previous=dernierService()
    if(previous?.agentId===agent.id&&previous.schoolId===agent.school_id){
      const {data,error}=await db.from('devices').select('id,label').eq('id',previous.deviceId).eq('agent_id',agent.id).eq('active',true).maybeSingle()
      if(error)throw error
      if(data){setDevice(data.id);setInstallation({...data,status:'APPROVED'});return}
    }
    const current=await demanderAppareil(db,agent.id,agent.school_id)
    setInstallation(current);setDevice(current.status==='APPROVED'?current.id:'')
  },[db,agent.id,agent.school_id])
  useEffect(()=>{let alive=true;void (async()=>{try{const s=await chargerService(agent.id,agent.school_id);if(!alive)return;if(s){setDevice(s.deviceId);setPoint(s.point.id);await actualiser(s);void synchroniser(s);if(navigator.onLine&&!horsLigne){try{setActive(await preparerService(db,agent.id,agent.school_id,s.deviceId,s.point.id))}catch(error){if(estErreurReseau(error)&&serviceValide(s)){setActive(s);feedback('Connexion indisponible. Le service local reste utilisable.')}else{setActive(null);await effacerPortraits(s);feedback(messageErreurPreparation(error,'Préparez votre service à nouveau.'),true)}}}else setActive(s)}if(navigator.onLine&&!horsLigne)await chargerListes()}catch{if(alive)feedback('Préparation indisponible. Vérifiez votre connexion.',true)}})();return()=>{alive=false}// eslint-disable-next-line react-hooks/exhaustive-deps
  },[db,agent.id,agent.school_id,actualiser,synchroniser,chargerListes,feedback])
  useEffect(()=>{const on=()=>{reprisesSync.current.clear();setOnline(true);const s=serviceRef.current;if(s){void synchroniser(s);refreshRequired.current=true;feedback('Connexion rétablie. Actualisation du service…');setRefreshVersion(v=>v+1)}void chargerListes().catch(()=>feedback('Connexion au service indisponible.',true))};const off=()=>{setOnline(false);setManual(false);setResults([]);setChosen(null)};window.addEventListener('online',on);window.addEventListener('offline',off);const timer=setInterval(()=>{const s=serviceRef.current;if(s&&(!serviceValide(s)||dernierService()?.id!==s.id)){setCamera(false);setActive(null);setIdentite(null);lock.current=false;if(portraitRef.current){URL.revokeObjectURL(portraitRef.current);portraitRef.current=null}void effacerPortraits(s);feedback('Service expiré. Connectez-vous pour le préparer à nouveau.',true)}},15000);return()=>{clearInterval(timer);window.removeEventListener('online',on);window.removeEventListener('offline',off)}},[synchroniser,chargerListes,feedback])
  // La transmission dépend du terminal autorisé, pas de la validité du
  // service de scan. Une file déjà acquise doit pouvoir être vidée après
  // expiration du service ou changement de point, sans autoriser de nouveau scan.
  useEffect(()=>{
    if(!device)return
    const scope={agentId:agent.id,schoolId:agent.school_id,deviceId:device}
    void actualiser(scope).catch(()=>feedback('File locale indisponible.',true))
    if(!online)return
    const reprise=()=>void synchroniser(scope)
    reprise()
    const timer=window.setInterval(reprise,15000)
    return()=>window.clearInterval(timer)
  },[device,agent.id,agent.school_id,online,actualiser,synchroniser,feedback])
  useEffect(()=>{const s=serviceRef.current;if(!refreshRequired.current||!online||!s||identite||busy)return;refreshRequired.current=true;setBusy(true);setCamera(false);void preparerService(db,agent.id,agent.school_id,s.deviceId,s.point.id).then(next=>{if(mounted.current){setActive(next);feedback('Service actualisé. Vous pouvez reprendre les contrôles.')}else void effacerPortraits(next).catch(()=>{})}).catch(error=>{if(mounted.current){if(estErreurReseau(error)&&serviceValide(s)){setActive(s);feedback('Connexion indisponible. Le service local reste utilisable.')}else{setActive(null);void effacerPortraits(s).catch(()=>{});feedback(messageErreurPreparation(error,'Actualisation impossible. Préparez votre service à nouveau.'),true)}}}).finally(()=>{refreshRequired.current=false;if(mounted.current)setBusy(false)})},[refreshVersion,online,identite,busy])
  useEffect(()=>()=>{if(portraitRef.current)URL.revokeObjectURL(portraitRef.current)},[])
  async function preparer(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!device||!point||!online)return;refreshRequired.current=false;setBusy(true);setCamera(false);setActive(null);try{const s=await preparerService(db,agent.id,agent.school_id,device,point);setActive(s);await actualiser(s);feedback('Service prêt. Vous pouvez commencer les contrôles.');void synchroniser(s)}catch(error){feedback(messageErreurPreparation(error,'Préparation impossible. Vérifiez la connexion et les autorisations de votre terminal.'),true)}finally{setBusy(false)}}
  const controler=useCallback(async(value:string)=>{
    const s=serviceRef.current;if(!s||refreshRequired.current&&navigator.onLine||lock.current||!serviceValide(s)||dernierService()?.id!==s.id||value.length>4096)return
    const now=Date.now()
    lock.current=true
    const local=new BaseLocaleAgent(scopeAgent(s.agentId,s.schoolId,s.deviceId))
    try{const qr:CodeQrSigne=qrSchema.parse(JSON.parse(value));const result=await verifierCodeQrSansConsommer(qr,{identifiantCodeQr:qr.donnees.identifiantCodeQr,identifiantBadge:qr.donnees.identifiantBadge,identifiantEcole:s.schoolId,identifiantAppareil:s.deviceId,identifiantPointControle:s.point.id,heureLocale:new Date(now).toISOString(),decalageHorlogeSecondes:s.offset,identifiantReferenceHorloge:s.reference},local,new Date(now-s.offset*1000))
      if(!result.accepte){feedback(localMessages[result.motif]??'Badge refusé.',true);lock.current=false;return}
      if(await local.codesQrConsommes.get(qr.donnees.identifiantCodeQr)){await local.enregistrerRejeuLocal(result.passage);feedback('Ce badge a déjà été présenté.',true);lock.current=false;void actualiser(s).catch(()=>{});void synchroniser(s);return}
      const identity=await lireIdentite(s,qr.donnees.identifiantBadge)
      if(!identity){feedback('Identité indisponible sur ce terminal. Reconnectez-vous pour préparer le service.',true);lock.current=false;return}
      if(serviceRef.current?.id!==s.id){if(identity.url)URL.revokeObjectURL(identity.url);lock.current=false;return}
      setPhotoLoaded(!identity.url);portraitRef.current=identity.url;setIdentite({passage:{...result.passage,versionPhoto:identity.version??undefined},url:identity.url,fullName:identity.fullName,className:identity.className,photoVersion:identity.version});feedback(identity.url?'Comparez le visage au portrait de référence.':'Aucun portrait enregistré : vérifiez le nom et la classe avec les informations scolaires.')
    }catch{feedback('Badge illisible ou contrôle indisponible.',true);lock.current=false}finally{local.close()}
  },[feedback,actualiser,synchroniser])
  useEffect(()=>{if(!camera||!video.current)return;let stopped=false,stream:MediaStream|null=null,stop:(()=>void)|undefined;const el=video.current
    if(!cameraQrDisponible()||!detectionQrDisponible()){feedback('Lecture caméra indisponible sur ce navigateur. Utilisez un navigateur compatible ou un lecteur externe.',true);setCamera(false);return}
    void ouvrirCamera(el).then(s=>{if(stopped){fermerCamera(s);return}stream=s;stop=demarrerDetectionQr(el,x=>{if(lock.current)return false;void controler(x.valeur);return true})}).catch(()=>{fermerCamera(stream);if(stopped)return;el.srcObject=null;feedback('Caméra ou décodeur indisponible. Vérifiez les autorisations ou utilisez un lecteur externe.',true);setCamera(false)})
    return()=>{stopped=true;stop?.();fermerCamera(stream);el.srcObject=null}
  },[camera,controler,feedback])
  async function decision(confirmed:boolean){if(!identite||!service||busy||decisionLock.current||confirmed&&!!identite.url&&!photoLoaded)return;decisionLock.current=true;setBusy(true);const local=new BaseLocaleAgent(scopeAgent(service.agentId,service.schoolId,service.deviceId));try{
      if(!serviceValide(service)||dernierService()?.id!==service.id)throw Error('expired')
      // La fenêtre QR est vérifiée au scan ; la confirmation humaine peut dépasser son expiration.
      if(confirmed){const r=await local.consommerCodeEtEnregistrerPassage({...identite.passage,identiteConfirmee:true});feedback(r.accepte?'Passage confirmé sur cet appareil. Transmission en attente.':'Ce badge a déjà été présenté.',!r.accepte)}
      else{await local.enregistrerRefusVisuel(identite.passage);feedback('Identité non conforme. Passage refusé.',true)}
      void actualiser(service).catch(()=>{});void synchroniser(service)
    }catch{feedback('Le passage n’a pas pu être enregistré. Réessayez.',true);return}
    finally{local.close();setBusy(false);decisionLock.current=false}
    if(identite.url)URL.revokeObjectURL(identite.url);portraitRef.current=null;setIdentite(null);lock.current=false
  }
  async function recherche(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!service||!online)return;setBusy(true);setChosen(null);setResults([]);try{const {data,error}=await db.rpc('rechercher_eleve_controle',{p_device:service.deviceId,p_query:String(new FormData(e.currentTarget).get('name')).trim(),p_class:null});if(error)throw error;setResults(z.array(z.object({student_id:z.string().uuid(),full_name:z.string(),class_name:z.string().nullable()})).parse(data));if(!data.length)feedback('Aucun élève trouvé.')}catch{feedback('Recherche indisponible.',true)}finally{setBusy(false)}}
  async function manuel(){if(!service||!chosen||!online)return;setBusy(true);try{const {data,error}=await db.rpc('enregistrer_passage_manuel',{p_local_event_id:chosen.id,p_device:service.deviceId,p_checkpoint:service.point.id,p_student:chosen.eleve.student_id,p_identity_confirmed:true,p_reason:'NO_PHONE'});if(error||!['ACCEPTED','ALREADY_SYNCED'].includes(data))throw Error('refus');feedback('Passage manuel enregistré.');setChosen(null);setResults([]);setManual(false)}catch{feedback('Passage manuel non confirmé. Réessayez avec le même élève.',true)}finally{setBusy(false)}}
  async function finService(logout=false){if(identite||busy)return;setCamera(false);setManual(false);setResults([]);setChosen(null);const s=serviceRef.current;setActive(null);try{if(s){await effacerPortraits(s);await actualiser(s)}}catch{feedback('Nettoyage local incomplet. Réessayez avant de reprendre le service.',true)}finally{if(logout)deconnecter()}}
  return <div className="control-app"><header className="control-top"><div className="control-brand"><ScanLine size={25}/><strong>Passage</strong></div><div className="control-location"><span>Point de contrôle</span><strong>{service?.point.label??'Non sélectionné'}</strong></div><span className="control-network" role="status"><StatusBadge tone={online?'success':'warning'}>{online?'En ligne':'Hors ligne'}</StatusBadge></span><button aria-label="Se déconnecter" onClick={()=>void finService(true)} disabled={!!identite||busy}><LogOut size={18}/><span>Déconnexion</span></button></header>
    <main className="control-main"><div className="control-heading"><div><h1>Contrôle des passages</h1><p>{service?'Service en cours':'Préparez votre service avant le premier passage.'}</p></div>{service&&<button className="control-secondary" disabled={!!identite||busy} onClick={()=>void finService()}>Changer de point</button>}</div>
    <InstallPWAPrompt/>
    {message&&<div className={failure?'control-message control-error':'control-message'} role={failure?'alert':'status'}>{message}</div>}
    {!service&&device&&(pending>0||rejected>0)&&<section className="control-setup" aria-label="Passages locaux"><h2>Passages du terminal</h2><p>{pending} passage(s) à transmettre · {rejected} à vérifier ou refusé(s).</p><button type="button" className="control-secondary" disabled={!online||busy||pending===0} onClick={()=>void synchroniser({agentId:agent.id,schoolId:agent.school_id,deviceId:device},true)}>Transmettre maintenant</button><p>La transmission des passages enregistrés ne nécessite pas un nouveau service de scan.</p></section>}
    {!service?<form className="control-setup" onSubmit={preparer}><h2>Début du service</h2><section aria-label="Autorisation de l’appareil"><strong>{installation?.label??'Cet appareil'}</strong><p role="status">{installation?.status==='APPROVED'?'Appareil autorisé':installation?.status==='PENDING'?'Autorisation en attente : demandez au responsable de valider cet appareil.':installation?.status==='REVOKED'?'Appareil révoqué : contactez votre responsable.':'Vérification de l’appareil…'}</p>{installation?.status!=='APPROVED'&&<button type="button" className="control-secondary" disabled={!online||busy} onClick={()=>void chargerListes().catch(()=>feedback('Vérification indisponible.',true))}>Vérifier l’autorisation</button>}</section><label>Point de contrôle<select required value={point} onChange={e=>setPoint(e.target.value)}><option value="">Choisir un point</option>{points.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label><button className="control-primary" disabled={busy||!online||!device||!point}>{busy?'Préparation en cours…':'Confirmer et préparer le service'}</button>{!online&&<p>Une connexion est nécessaire pour commencer un service.</p>}</form>:<div className="control-grid"><section className="control-scanner"><div className="control-section-head"><h2>Scanner un badge</h2><span>{identite?'Vérification du visage':camera?'Caméra active':'Caméra arrêtée'}</span></div>
      <div className="control-view"><video ref={video} playsInline muted hidden={!camera}/>{!camera&&!identite&&<div className="control-camera-empty"><Camera size={40}/><p>Présentez le badge face à la caméra.</p><button className="control-primary" onClick={()=>{setManual(false);setCamera(true)}}>Démarrer la caméra</button></div>}
      {identite&&<div className="control-portrait">{identite.url?<><img src={identite.url} alt="Portrait de référence de l’élève" onLoad={()=>setPhotoLoaded(true)} onError={()=>{setPhotoLoaded(false);feedback('Portrait illisible. Vérifiez l’identité manuellement.',true)}}/><strong>Le visage correspond-il au portrait ?</strong></>:<div className="control-identity-fallback"><UserRound size={40}/><strong>{identite.fullName}</strong><span>{identite.className??'Classe non renseignée'}</span><p>Aucun portrait fourni par l’établissement. Vérifiez l’identité à partir du nom, de la classe et des informations scolaires disponibles.</p></div>}<div className="control-decision"><button className="control-primary" disabled={busy||!!identite.url&&!photoLoaded} onClick={()=>void decision(true)}><Check size={20}/> Confirmer l’identité</button><button className="control-secondary control-reject" disabled={busy} onClick={()=>void decision(false)}><X size={20}/> Refuser</button></div></div>}</div>
      {!identite&&<div className="control-actions">{camera&&<button className="control-secondary" onClick={()=>setCamera(false)}>Arrêter la caméra</button>}<form onSubmit={e=>{e.preventDefault();const f=e.currentTarget;const value=String(new FormData(f).get('code'));f.reset();void controler(value)}}><label>Lecteur de badges externe<input type="password" name="code" maxLength={4096} autoComplete="off" aria-label="Lecteur externe" required/></label><button className="control-secondary">Contrôler</button></form></div>}
    </section><aside className="control-side"><section><h2>Passages du service</h2><div className="control-count"><strong>{pending}</strong><span>À transmettre au serveur</span></div>{rejected>0&&<details><summary>{rejected} passage(s) refusé(s) ou à vérifier par le serveur.</summary><ul>{Object.entries(motifsRejets).map(([motif,n])=><li key={motif}>{n} — {motif}</li>)}</ul><p>Signalez ces refus au responsable. Les événements restent conservés sur ce terminal et ne sont pas renvoyés automatiquement.</p></details>}<button className="control-secondary" disabled={!online||busy} onClick={()=>void synchroniser(service,true)}><RefreshCw size={17}/> Transmettre maintenant</button><p>Les confirmations hors ligne restent provisoires jusqu’à leur validation par le serveur.</p></section>
    <section><h2>Élève sans téléphone</h2><p>Vérifiez son identité avant d’enregistrer un passage.</p><button className="control-secondary" disabled={!online||!!identite||busy} onClick={()=>{setCamera(false);setManual(x=>!x)}}><UserRound size={17}/> {manual?'Fermer la recherche':'Rechercher un élève'}</button>{!online&&<p>Disponible uniquement avec une connexion.</p>}
    {manual&&online&&<><form onSubmit={recherche}><label>Nom de l’élève<input name="name" minLength={3} maxLength={80} required/></label><button className="control-primary" disabled={busy}>Rechercher</button></form><ul>{results.map(r=><li key={r.student_id}><button className="control-secondary" disabled={busy} onClick={()=>setChosen({eleve:r,id:crypto.randomUUID()})}>{r.full_name} · {r.class_name??'Sans classe'}</button></li>)}</ul>{chosen&&<div><p>Confirmer l’identité de <strong>{chosen.eleve.full_name}</strong> ?</p><button className="control-primary" disabled={busy} onClick={()=>void manuel()}>Identité vérifiée — enregistrer</button></div>}</>}
    </section><section><h2>Préparation du service</h2><button className="control-secondary" disabled={!online||busy||!!identite} onClick={()=>{setCamera(false);setActive(null)}}>Actualiser le service</button></section></aside></div>}
    </main></div>
}
