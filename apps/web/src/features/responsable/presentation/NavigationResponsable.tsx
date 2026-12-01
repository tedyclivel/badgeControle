import {Activity,Menu} from 'lucide-react'
import {groupes,type PageResponsable} from './navigationResponsable'

export function NavigationResponsable({actif,ouverte,reduite,onPage,onOuvrir,onReduire}:{actif:PageResponsable;ouverte:boolean;reduite:boolean;onPage:(page:PageResponsable)=>void;onOuvrir:()=>void;onReduire:()=>void}){
  return <aside className={`rd-sidebar${ouverte?' rd-sidebar-open':''}${reduite?' rd-sidebar-small':''}`} aria-label="Navigation Responsable">
    <div className="rd-sidebar-brand"><Activity size={23}/><strong>Passage</strong><button type="button" className="rd-sidebar-toggle" onClick={onReduire} aria-label={reduite?'Déployer la navigation':'Rétracter la navigation'} aria-expanded={!reduite}><Menu size={19}/></button></div>
    <nav aria-label="Rubriques Responsable">{groupes.map(g=><div className="rd-nav-group" key={g.titre}><p>{g.titre}</p>{g.rubriques.map(({id,label,Icon})=><button type="button" key={id} title={reduite?label:undefined} aria-label={label} aria-current={actif===id?'page':undefined} onClick={()=>onPage(id)}><Icon size={18}/><span>{label}</span></button>)}</div>)}</nav>
    <button type="button" className="rd-sidebar-mobile-close" onClick={onOuvrir}>Fermer le menu</button>
  </aside>
}
