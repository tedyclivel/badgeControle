import {Activity,PanelLeft,ShieldCheck,ArrowRight} from 'lucide-react'
import {groupes,rubriquePrincipale,type PageResponsable} from './navigationResponsable'

export function NavigationResponsable({actif,ouverte,reduite,onPage,onOuvrir,onReduire,school,visualRequired}:{actif:PageResponsable;ouverte:boolean;reduite:boolean;onPage:(page:PageResponsable)=>void;onOuvrir:()=>void;onReduire:()=>void;school?:string;visualRequired?:boolean}){
  return <aside className={`rd-sidebar${ouverte?' rd-sidebar-open':''}${reduite?' rd-sidebar-small':''}`} aria-label="Navigation Responsable">
    <div className="rd-sidebar-brand"><Activity size={23}/><strong>PASSAGE</strong><button type="button" className="rd-sidebar-toggle" onClick={onReduire} aria-label={reduite?'Déployer la navigation':'Rétracter la navigation'} aria-expanded={!reduite}><PanelLeft size={16}/></button></div>
    <nav aria-label="Rubriques Responsable">{groupes.map(g=><div className="rd-nav-group" key={g.titre}><p>{g.titre}</p>{g.rubriques.map(({id,label,Icon})=><button type="button" key={id} title={reduite?label:undefined} aria-label={label} aria-current={rubriquePrincipale(actif)===id?'page':undefined} onClick={()=>onPage(id)}><Icon size={18}/><span>{label}</span></button>)}</div>)}</nav>
    {school&&<section className="rd-sidebar-info" aria-label="Informations de l’établissement"><ShieldCheck size={21}/><strong>Contrôle visuel</strong><p>{visualRequired?'Obligatoire : préparez les portraits avant le contrôle.':'Vérifiez la configuration du contrôle visuel.'}</p><button type="button" onClick={()=>onPage('badges')}>Gérer les badges <ArrowRight size={13}/></button></section>}
    <button type="button" className="rd-sidebar-mobile-close" onClick={onOuvrir}>Fermer le menu</button>
  </aside>
}
