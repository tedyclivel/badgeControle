import {Building2,ShieldCheck,Bell,UserRound,LogOut,Camera,Clock} from 'lucide-react'
import type {Donnees} from '../depot'
import {StatusBadge} from '../../../design-system/StatusBadge'
import {Facts} from './RecordDetails'
export function SettingsPanel({data,name,onAction,onLogout}:{data:Donnees;name:string;onAction:(title:string)=>void;onLogout:()=>void}){
 return <section className="rd-settings" aria-label="Paramètres de l’établissement">
  <article className="rd-card rd-settings-card"><header><span className="rd-settings-icon"><Building2 size={22}/></span><div><h3>Établissement</h3><p>Informations générales</p></div></header><Facts items={[["Nom de l’établissement",data.ecole.name],['Fuseau horaire',data.ecole.timezone]]}/><p className="rd-detail-note"><Clock size={15}/> Les horaires affichés utilisent le fuseau de l’établissement.</p></article>
  <article className="rd-card rd-settings-card"><header><span className="rd-settings-icon"><ShieldCheck size={22}/></span><div><h3>Contrôle et sécurité</h3><p>Vérification de l’identité des élèves</p></div></header><div className="rd-settings-line"><Camera size={20}/><div><strong>Contrôle visuel</strong><p>Confirmation de l’identité par un agent.</p></div><StatusBadge tone="success">Obligatoire</StatusBadge></div><p className="rd-detail-note">L’agent compare le visage au portrait de référence avant de confirmer un badge. Cette protection reste obligatoire, y compris hors ligne.</p></article>
  <article className="rd-card rd-settings-card"><header><span className="rd-settings-icon"><Bell size={22}/></span><div><h3>Notifications</h3><p>Limite quotidienne par élève</p></div></header><Facts items={[["Plafond actuel",data.ecole.daily_message_limit+' notification(s)']]}/><p className="rd-detail-note">Les envois sont simulés. Aucun SMS réel n’est envoyé.</p><button type="button" onClick={()=>onAction('Plafond quotidien des notifications')}>Modifier le plafond</button></article>
  <article className="rd-card rd-settings-card"><header><span className="rd-settings-icon"><UserRound size={22}/></span><div><h3>Mon compte</h3><p>Profil et session</p></div></header><Facts items={[["Nom",name],['Rôle','Responsable'],['Établissement',data.ecole.name]]}/><button type="button" onClick={onLogout}><LogOut size={17}/> Se déconnecter</button></article>
 </section>
}
