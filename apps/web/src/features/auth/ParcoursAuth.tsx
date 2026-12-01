import { useState,useRef,type FormEvent } from 'react'
import { Link,useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import {ouvrirSession,reprendreDeconnexion} from './sessionLocale'
import {AuthLayout,AuthPassword,AuthSubmit} from './AuthLayout'

export function Accueil(){
  return <AuthLayout scene="accueil" title="Bienvenue sur Passage" description="Le suivi des passages scolaires, pour chaque établissement et chaque famille.">{sessionStorage.getItem('passage:logout:notice')&&<p role="status">{sessionStorage.getItem('passage:logout:notice')}</p>}<nav className="public-links" aria-label="Accès à Passage">
    <Link to="/connexion">Se connecter <small>Responsable, agent ou parent</small></Link>
    <Link to="/inscription">Créer un établissement <small>Inscrire votre école</small></Link>
    <Link to="/invitation">J’ai reçu une invitation <small>Accès réservé aux agents et aux parents invités</small></Link>
    <Link to="/badge/activation">Mon badge <small>Accès élève</small></Link>
  </nav></AuthLayout>
}
const inscriptionMode=(mode:string)=>mode==='inscription'||mode==='invitation'
export function ParcoursAuth({db,mode,connecte}:{db:SupabaseClient;mode:'connexion'|'inscription'|'invitation'|'oubli'|'nouveau';connecte:boolean}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[erreur,setErreur]=useState('')
  const navigate=useNavigate()
  const soumissionEnCours=useRef(false)
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(soumissionEnCours.current)return;soumissionEnCours.current=true;setBusy(true);setErreur('');setMessage('')
    const f=new FormData(e.currentTarget),email=String(f.get('email')??'').trim(),password=String(f.get('password')??'')
    let phase:'auth'|'metier'='auth'
    try{
      if(mode==='connexion'){
        await reprendreDeconnexion(db)
        const {data,error}=await db.auth.signInWithPassword({email,password});if(error||!data.session)throw error??Error('session');ouvrirSession(data.session);navigate('/espace',{replace:true});return
      }
      if(mode==='oubli'){
        const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/nouveau-mot-de-passe'});if(error)throw error
        setMessage('Si cette adresse est enregistrée, les instructions de récupération vous seront adressées.');return
      }
      if(mode==='nouveau'){
        if(!connecte)throw Error('session')
        const {error}=await db.auth.updateUser({password});if(error)throw error;navigate('/espace',{replace:true});return
      }
      if(!connecte){
        await reprendreDeconnexion(db)
        const {data,error}=await db.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/'+mode}});if(error)throw error
        if(!data.session){setMessage(mode==='invitation'?'Confirmez votre adresse e-mail, puis reconnectez-vous et revenez sur cette page avec le code reçu du responsable.':'Confirmez votre adresse e-mail, puis revenez ici pour terminer votre inscription. Si vous avez déjà un compte, connectez-vous.');return}
        ouvrirSession(data.session)
      }
      phase='metier'
      const {data:resultat,error}=mode==='inscription'
        ?await db.rpc('creer_etablissement',{p_nom:String(f.get('ecole')).trim(),p_responsable:String(f.get('nom')).trim(),p_timezone:'Africa/Douala'})
        :await db.rpc('accepter_invitation',{p_jeton:String(f.get('invitation')).trim(),p_nom:String(f.get('nom')).trim()})
      if(error||!resultat)throw error??Error('invitation')
      navigate('/espace',{replace:true})
    }catch(cause){
      const code=typeof cause==='object'&&cause!==null&&'code' in cause?String(cause.code):''
      if(phase==='metier')setErreur(mode==='inscription'?'Création de l’établissement non terminée. Connectez-vous si nécessaire puis reprenez le formulaire. Si le compte est déjà rattaché, utilisez son espace.':'Code incorrect, expiré ou trop de tentatives. Vérifiez l’adresse e-mail invitée ou demandez un nouveau code au responsable.')
      else if(code==='over_email_send_rate_limit'||code==='over_request_rate_limit'||(typeof cause==='object'&&cause!==null&&'status' in cause&&cause.status===429))setErreur('Trop de tentatives. Attendez avant de réessayer.')
      else if(mode==='connexion')setErreur('Connexion impossible. Vérifiez vos identifiants, confirmez votre adresse si nécessaire ou réessayez plus tard.')
      else if(inscriptionMode(mode))setErreur('Inscription non terminée. Si vous avez déjà un compte, connectez-vous puis revenez à ce formulaire. Vérifiez aussi votre boîte de réception.')
      else setErreur('Impossible de terminer cette opération. Vérifiez votre connexion ou demandez un nouveau lien.')
    }
    finally{soumissionEnCours.current=false;setBusy(false)}
  }
  const inscription=mode==='inscription'||mode==='invitation'
  const titre={connexion:'Bienvenue sur Passage',inscription:'Créer votre établissement',invitation:'Rejoindre mon établissement',oubli:'Mot de passe oublié',nouveau:'Nouveau mot de passe'}[mode]
  const descriptions={connexion:'Connectez-vous à votre espace Responsable, Agent ou Parent.',inscription:'Quelques informations pour ouvrir votre espace établissement.',invitation:'Réservé aux agents et parents invités par un responsable.',oubli:'Recevez un lien pour retrouver l’accès à votre compte.',nouveau:'Choisissez un nouveau mot de passe pour votre compte.'}
  return <AuthLayout scene={message&&inscription?'confirmation':mode} title={message&&inscription?'Confirmez votre adresse e-mail':titre} description={message&&inscription?'Un message vous a été envoyé. Ouvrez le lien reçu pour poursuivre.':descriptions[mode]} nav={mode==='connexion'?<Link to="/inscription">Créer un établissement</Link>:<Link to="/connexion">Se connecter</Link>}>
    {mode==='connexion'&&sessionStorage.getItem('passage:logout:notice')&&<p role="status">{sessionStorage.getItem('passage:logout:notice')}</p>}
    {mode==='invitation'&&!(message&&inscription)&&<p className="auth-guidance">Le responsable vous a remis un code de 5 chiffres, valable 24 heures. Utilisez l’adresse e-mail à laquelle il vous a invité. Ce n’est pas le code élève à 4 chiffres.</p>}
    {!(message&&inscription)&&<form onSubmit={submit}>
      {(mode==='connexion'||mode==='oubli'||inscription&&!connecte)&&<label>{mode==='invitation'?'Adresse e-mail invitée':'Adresse e-mail'}<input name="email" type="email" autoComplete="email" required /></label>}
      {(mode==='connexion'||mode==='nouveau'||inscription&&!connecte)&&<AuthPassword newPassword={mode!=='connexion'} label={mode==='invitation'?'Créer un mot de passe':'Mot de passe'}/>}
      {inscription&&<label>Nom complet<input name="nom" minLength={2} maxLength={160} required /></label>}
      {mode==='inscription'&&<label>Nom de l’établissement<input name="ecole" minLength={2} maxLength={160} required /></label>}
      {mode==='invitation'&&<label>Code d’invitation<span id="invitation-help" className="auth-field-help">Saisissez les 5 chiffres transmis par le responsable.</span><input name="invitation" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={64} required pattern="([0-9]{5}|[a-f0-9]{64})" aria-describedby="invitation-help" /></label>}
      {erreur&&<p role="alert">{erreur}</p>}{message&&<p role="status">{message}</p>}
      <AuthSubmit busy={busy}>{mode==='connexion'?'Se connecter':mode==='oubli'?'Envoyer les instructions':mode==='invitation'?'Rejoindre l’établissement':'Continuer'}</AuthSubmit>
    </form>}
    {message&&inscription&&<p role="status" className="auth-notice">{message}</p>}
    {mode==='connexion'&&<Link className="auth-recovery" to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>}
    {mode==='invitation'&&!connecte&&<p className="auth-account-help">Vous avez déjà un compte Passage ? <Link to="/connexion">Connectez-vous</Link>, puis revenez ici avec votre code d’invitation.</p>}
    {mode==='inscription'&&!connecte&&<p>Déjà un compte ? <Link to="/connexion">Se connecter</Link>, puis reprendre ce parcours. Si vous venez de confirmer votre adresse, rechargez cette page.</p>}
  </AuthLayout>
}
