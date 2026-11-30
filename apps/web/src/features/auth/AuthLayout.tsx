import {useState,type ReactNode} from 'react'
import {Link} from 'react-router-dom'
import scenes from '../../assets/auth-scenes.png'
import referenceClean from '../../assets/auth-reference-clean.png'

export type AuthScene='accueil'|'connexion'|'inscription'|'invitation'|'confirmation'|'oubli'|'nouveau'|'badge'
const positions:Record<AuthScene,string>={accueil:'0% 0%',connexion:'33.333% 0%',inscription:'66.667% 0%',invitation:'100% 0%',confirmation:'0% 100%',oubli:'33.333% 100%',nouveau:'66.667% 100%',badge:'100% 100%'}

export function AuthLayout({scene,title,description,children,nav}:{scene:AuthScene;title:string;description:string;children:ReactNode;nav?:ReactNode}){
  return <main className="auth-shell"><section className="auth-card"><div className={`auth-art${scene==='connexion'?' auth-art-reference':''}`} role="img" aria-label="Illustration végétale" style={{backgroundImage:`url(${scene==='connexion'?referenceClean:scenes})`,backgroundPosition:scene==='connexion'?'center':positions[scene]}}/><div className="auth-panel"><header className="auth-header"><Link className="auth-logo" to="/" aria-label="Passage, accueil"><span>P</span>Passage</Link><nav aria-label="Navigation">{nav}</nav></header><div className="auth-content"><h1>{title}</h1><p className="auth-description">{description}</p>{children}</div></div></section></main>
}

export function AuthPassword({name='password',newPassword=false}:{name?:string;newPassword?:boolean}){
  const [visible,setVisible]=useState(false)
  return <label>Mot de passe<span className="auth-password"><input name={name} type={visible?'text':'password'} minLength={newPassword?8:undefined} autoComplete={newPassword?'new-password':'current-password'} required/><button type="button" onClick={()=>setVisible(v=>!v)} aria-label={visible?'Masquer le mot de passe':'Afficher le mot de passe'} aria-pressed={visible}>{visible?'Masquer':'Afficher'}</button></span></label>
}

export function AuthSubmit({busy,disabled=false,children}:{busy:boolean;disabled?:boolean;children:ReactNode}){return <button className="auth-submit" disabled={busy||disabled}>{busy?'Veuillez patienter…':children}</button>}
