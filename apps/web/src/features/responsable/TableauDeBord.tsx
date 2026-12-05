import {useEffect,useRef,useState} from 'react'
import {useLocation,useNavigate} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {Bell,ChevronDown,LogOut,Menu,Search,SlidersHorizontal,RefreshCw} from 'lucide-react'
import {useDashboard} from './useDashboard'
import {DashboardOverview} from './presentation/DashboardOverview'
import {Gestion} from './presentation/Gestion'
import {EventRegistry} from './presentation/EventRegistry'
import {NavigationResponsable} from './presentation/NavigationResponsable'
import {rubriques,sousRubriques,type PageResponsable} from './presentation/navigationResponsable'
import './responsable.css'
import './responsable-shell.css'
import './presentation/secondary.css'

export default function ResponsableLayout({
  db,
  compte,
  horsLigne,
  ecole,
  nom,
  deconnecter,
}: {
  db: SupabaseClient;
  compte:string;
  horsLigne:boolean;
  ecole: string;
  nom: string;
  deconnecter:()=>void;
}) {
  const { d, erreur, setErreur, reessayer, essai, updatedAt, refreshing, lectureSeule } = useDashboard(db, ecole, compte, horsLigne);
  const location=useLocation(),navigate=useNavigate();
  const actif=rubriques.find(r=>r.id===location.pathname.split('/')[2])?.id??'accueil';
  const [recherche, chercher] = useState(""),
    [menu, ouvrir] = useState(""),
    [navigationReduite,reduireNavigation]=useState(false);
  const [interaction,setInteraction]=useState<'keyboard'|'pointer'>('keyboard');
  const [classe,setClasse]=useState(""),[jours,setJours]=useState(7);
  const pagePrecedente=useRef(actif)
  useEffect(()=>{if(pagePrecedente.current!==actif){pagePrecedente.current=actif;reessayer(n=>n+1)}},[actif,reessayer])
  useEffect(()=>{
    if(horsLigne||!['accueil','passages','anomalies','rapports','terminaux','badges'].includes(actif)||refreshing)return
    const refresh=()=>{if(document.visibilityState==='visible'&&navigator.onLine&&!document.querySelector('dialog[open]'))reessayer(n=>n+1)}
    const timer=window.setInterval(refresh,30000)
    window.addEventListener('focus',refresh)
    window.addEventListener('online',refresh)
    document.addEventListener('visibilitychange',refresh)
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[actif,reessayer,refreshing,horsLigne])
  function aller(id: PageResponsable, action?: string) {
    const path=id==='accueil'?'/responsable':`/responsable/${id}`;
    navigate(action?path+'?'+new URLSearchParams({action}):path);
    ouvrir("");
    chercher("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  return (
    <div className={`rd rd-shell${actif!=='accueil'?' rd-secondary':''}${navigationReduite?' rd-shell-small':''}`} id="accueil" data-interaction={interaction} onPointerDownCapture={()=>setInteraction('pointer')} onKeyDownCapture={event=>{if(event.key==='Tab')setInteraction('keyboard')}}>
      <NavigationResponsable actif={actif} ouverte={menu==='nav'} reduite={navigationReduite} onPage={aller} onOuvrir={()=>ouvrir(menu==='nav'?'':'nav')} onReduire={()=>reduireNavigation(x=>!x)} school={d?.ecole.name} visualRequired={d?.ecole.visual_control_required}/>
      <div className="rd-workspace">
      <header className="rd-topbar">
        <button className="rd-mobile" aria-label="Ouvrir la navigation" aria-expanded={menu==='nav'} onClick={()=>ouvrir(menu==='nav'?'':'nav')}><Menu size={20}/></button>
        <h1 className="rd-topbar-title">{rubriques.find(r=>r.id===actif)?.label}</h1>
        <div className="rd-tools">
          <label className="rd-top-search">
            <Search size={15} />
            <input
              aria-label="Rechercher une rubrique"
              placeholder="Rechercher une rubrique…"
              value={recherche}
              onChange={(e) => chercher(e.target.value)}
            />
          </label>
          <button
            aria-label="Notifications sortantes"
            aria-expanded={menu === "messages"}
            onClick={() => ouvrir(menu === "messages" ? "" : "messages")}
          >
            <Bell size={18} />
          </button>
          {actif==='accueil'&&<><button aria-label="Filtres du tableau de bord" title="Filtres du tableau de bord" aria-expanded={menu==='filters'} onClick={()=>ouvrir(menu==='filters'?'':'filters')}><SlidersHorizontal size={18}/>{(classe||jours!==7)&&<span className="rd-filter-active">{d?.classes.find(c=>c.id===classe)?.name??jours+" j."}</span>}</button><button aria-label="Actualiser les données" title="Actualiser les données" disabled={refreshing||lectureSeule} onClick={()=>reessayer(x=>x+1)}><RefreshCw size={17} className={refreshing?'rd-refreshing':undefined}/></button></>}
          <button
            aria-label="Profil"
            aria-expanded={menu === "profil"}
            onClick={() => ouvrir(menu === "profil" ? "" : "profil")}
          >
            <span className="rd-avatar" aria-hidden="true">{nom.trim().slice(0,1).toUpperCase()||"R"}</span>
            <ChevronDown size={13} />
          </button>
        </div>
        {recherche && (
          <div className="rd-pop rd-search-results">
            {rubriques
              .filter(r=>r.label.toLocaleLowerCase().includes(recherche.toLocaleLowerCase()))
              .map(r => (
                <button key={r.id} onClick={() => aller(r.id)}>
                  {r.label}
                </button>
              ))}
            {recherche &&
              !rubriques.some(r =>
                r.label.toLowerCase().includes(recherche.toLowerCase()),
              ) &&
              "Aucune rubrique trouvée."}

          </div>
        )}
        {menu==='filters'&&d&&actif==='accueil'&&<div className="rd-pop rd-filter-pop"><strong>Filtres du tableau de bord</strong><label>Classe<select aria-label="Classe" value={classe} onChange={e=>setClasse(e.target.value)}><option value="">Toutes les classes</option>{d.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Période des événements<select aria-label="Période des événements" value={jours} onChange={e=>setJours(Number(e.target.value))}>{[1,7,14,30].map(n=><option key={n} value={n}>{n===1?'Aujourd’hui':n+' derniers jours'}</option>)}</select></label><button onClick={()=>ouvrir('')}>Terminer</button></div>}
        {menu === "messages" && (
          <div className="rd-pop">
            <strong>Notifications sortantes</strong>
            <p>{d ? d.messagesEnAttente + " en attente" : "Chargement…"}</p><button onClick={()=>aller("rapports")}>Voir les notifications</button>
          </div>
        )}
        {menu === "profil" && (
          <div className="rd-pop">
            <strong>{nom}</strong>
            <p>{d?.ecole.name}</p>
            <button
              onClick={deconnecter}
            >
              <LogOut size={15} /> Se déconnecter
            </button>
          </div>
        )}
      </header>
      <div className="rd-body">
        {lectureSeule&&<article className="rd-card" role="status"><strong>Hors ligne — lecture seule</strong><p>{updatedAt?'Dernières données chargées le '+updatedAt.toLocaleString('fr-FR')+'. ':'Aucune donnée locale chargée. '}Les modifications et les informations complémentaires nécessitent une connexion.</p></article>}
        {sousRubriques.find(g=>g.includes(actif))&&<nav className="rd-context-nav" aria-label="Sous-rubriques" key={actif}>{sousRubriques.find(g=>g.includes(actif))?.map(id=><button type="button" key={id} aria-current={actif===id?'page':undefined} onClick={()=>aller(id)}>{rubriques.find(r=>r.id===id)?.label}</button>)}</nav>}
        {erreur ? (
          <article role="alert" className="rd-card">
            <strong>Impossible de charger l’espace responsable.</strong>
            <p>{erreur}</p>
            <button
              onClick={() => {
                setErreur("");
                reessayer(essai + 1);
              }}
            >
              Réessayer
            </button>
          </article>
        ) : d ? (
          <>{actif==='passages'||actif==='anomalies'?<EventRegistry key={actif} data={d} mode={actif}/>:actif!=='accueil'&&lectureSeule?<article className="rd-card"><h2>Rubrique disponible en ligne</h2><p>Reconnectez-vous pour gérer les dossiers. Le tableau de bord, les passages et les anomalies déjà chargés restent consultables.</p><button onClick={()=>aller('accueil')}>Retour au tableau de bord</button></article>:actif!=='accueil'?<Gestion key={actif} nom={nom} deconnecter={deconnecter} db={db} d={d} ecole={ecole} page={actif} recharger={()=>reessayer(n=>n+1)}/>:<DashboardOverview data={d} onPage={aller} updatedAt={updatedAt} refreshing={refreshing} classe={classe} jours={jours}/>}</>
        ) : (
          <article role="status" className="rd-card">
            Chargement du tableau de bord…
          </article>
        )}
      </div>
      </div>
    </div>
  );
}
