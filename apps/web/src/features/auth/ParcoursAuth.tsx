import { useState,useRef,type FormEvent } from 'react'
import { Link,useNavigate } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import {ouvrirSession,reprendreDeconnexion} from './sessionLocale'
import loginBotanique from '../../assets/login-botanique.png'

export function Accueil(){
  return <div className="public-page">{sessionStorage.getItem('passage:logout:notice')&&<p role="status">{sessionStorage.getItem('passage:logout:notice')}</p>}<h1>Bienvenue sur Passage</h1><p>Le suivi des passages scolaires, pour chaque établissement et chaque famille.</p><nav className="public-links" aria-label="Accès à Passage">
    <Link to="/connexion">Se connecter <small>Responsable, agent ou parent</small></Link>
    <Link to="/inscription">Créer un établissement <small>Inscrire votre école</small></Link>
    <Link to="/invitation">Accepter une invitation <small>Rejoindre votre établissement</small></Link>
    <Link to="/badge/activation">Mon badge <small>Accès élève</small></Link>
  </nav></div>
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
        if(!data.session){setMessage('Confirmez votre adresse e-mail, puis revenez ici pour terminer votre inscription. Si vous avez déjà un compte, connectez-vous.');return}
        ouvrirSession(data.session)
      }
      phase='metier'
      const {error}=mode==='inscription'
        ?await db.rpc('creer_etablissement',{p_nom:String(f.get('ecole')).trim(),p_responsable:String(f.get('nom')).trim(),p_timezone:'Africa/Douala'})
        :await db.rpc('accepter_invitation',{p_jeton:String(f.get('invitation')).trim(),p_nom:String(f.get('nom')).trim()})
      if(error)throw error
      navigate('/espace',{replace:true})
    }catch(cause){
      const code=typeof cause==='object'&&cause!==null&&'code' in cause?String(cause.code):''
      if(phase==='metier')setErreur(mode==='inscription'?'Création de l’établissement non terminée. Connectez-vous si nécessaire puis reprenez le formulaire. Si le compte est déjà rattaché, utilisez son espace.':'Invitation non utilisable. Vérifiez le code et le compte connecté.')
      else if(code==='over_email_send_rate_limit'||code==='over_request_rate_limit'||(typeof cause==='object'&&cause!==null&&'status' in cause&&cause.status===429))setErreur('Trop de tentatives. Attendez avant de réessayer.')
      else if(mode==='connexion')setErreur('Connexion impossible. Vérifiez vos identifiants, confirmez votre adresse si nécessaire ou réessayez plus tard.')
      else if(inscriptionMode(mode))setErreur('Inscription non terminée. Si vous avez déjà un compte, connectez-vous puis revenez à ce formulaire. Vérifiez aussi votre boîte de réception.')
      else setErreur('Impossible de terminer cette opération. Vérifiez votre connexion ou demandez un nouveau lien.')
    }
    finally{soumissionEnCours.current=false;setBusy(false)}
  }
  const inscription=mode==='inscription'||mode==='invitation'
  const titre={connexion:'Connexion',inscription:'Créer votre établissement',invitation:'Accepter une invitation',oubli:'Mot de passe oublié',nouveau:'Nouveau mot de passe'}[mode]
  return <main className="auth-shell"><section className="auth-card"><img className="auth-illustration" src={loginBotanique} alt="" aria-hidden="true"/><div className="auth-panel"><header className="auth-header"><Link className="auth-logo" to="/" aria-label="Retour à l’accueil"><span>P</span>Passage</Link><nav>{mode==='connexion'?<Link to="/inscription">Créer un compte</Link>:<Link to="/connexion">Se connecter</Link>}</nav></header><div className="auth-content"><Link className="auth-back" to="/">← Retour à l’accueil</Link><p className="auth-kicker">{mode==='connexion'?'Bienvenue sur Passage':'Espace sécurisé Passage'}</p><h1>{titre}</h1>
    {mode==='connexion'&&sessionStorage.getItem('passage:logout:notice')&&<p role="status">{sessionStorage.getItem('passage:logout:notice')}</p>}
    <form onSubmit={submit}>
      {(mode==='connexion'||mode==='oubli'||inscription&&!connecte)&&<label>Adresse e-mail<input name="email" type="email" autoComplete="email" required /></label>}
      {(mode==='connexion'||mode==='nouveau'||inscription&&!connecte)&&<label>Mot de passe<input name="password" type="password" minLength={mode==='connexion'?undefined:8} autoComplete={mode==='connexion'?'current-password':'new-password'} required /></label>}
      {inscription&&<label>Nom complet<input name="nom" minLength={2} maxLength={160} required /></label>}
      {mode==='inscription'&&<label>Nom de l’établissement<input name="ecole" minLength={2} maxLength={160} required /></label>}
      {mode==='invitation'&&<label>Code personnel d’invitation<input name="invitation" autoComplete="off" required pattern="[a-f0-9]{64}" /></label>}
      {erreur&&<p role="alert">{erreur}</p>}{message&&<p role="status">{message}</p>}
      <button disabled={busy}>{busy?'Veuillez patienter…':mode==='connexion'?'Se connecter':mode==='oubli'?'Envoyer les instructions':'Continuer'}</button>
    </form>
    {mode==='connexion'&&<Link className="auth-recovery" to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>}
    {inscription&&!connecte&&<p>Déjà un compte ? <Link to="/connexion">Se connecter</Link>, puis reprendre ce parcours. Si vous venez de confirmer votre adresse, rechargez cette page.</p>}
  </div></div></section></main>
}
