import {useState} from 'react'
import {useLocation,useNavigate} from 'react-router-dom'
import type {SupabaseClient} from '@supabase/supabase-js'
import {Bell,ChevronDown,LogOut,Menu,Search,Settings} from 'lucide-react'
import {useDashboard} from './useDashboard'
import {DashboardOverview} from './presentation/DashboardOverview'
import {Gestion} from './presentation/Gestion'
import {EventRegistry} from './presentation/EventRegistry'
import {NavigationResponsable} from './presentation/NavigationResponsable'
import {rubriques,type PageResponsable} from './presentation/navigationResponsable'
import '@fontsource-variable/inter'
import './responsable.css'
import './responsable-shell.css'

export default function ResponsableLayout({
  db,
  ecole,
  nom,
  deconnecter,
}: {
  db: SupabaseClient;
  ecole: string;
  nom: string;
  deconnecter:()=>void;
}) {
  const { d, erreur, setErreur, reessayer, essai, updatedAt, refreshing } = useDashboard(db, ecole);
  const location=useLocation(),navigate=useNavigate();
  const actif=rubriques.find(r=>r.id===location.pathname.split('/')[2])?.id??'accueil';
  const [recherche, chercher] = useState(""),
    [menu, ouvrir] = useState(""),
    [navigationReduite,reduireNavigation]=useState(false);
  function aller(id: PageResponsable, action?: string) {
    const path=id==='accueil'?'/responsable':`/responsable/${id}`;
    navigate(action?path+'?'+new URLSearchParams({action}):path);
    ouvrir("");
    chercher("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  return (
    <div className={`rd rd-shell${navigationReduite?' rd-shell-small':''}`} id="accueil">
      <NavigationResponsable actif={actif} ouverte={menu==='nav'} reduite={navigationReduite} onPage={aller} onOuvrir={()=>ouvrir(menu==='nav'?'':'nav')} onReduire={()=>reduireNavigation(x=>!x)}/>
      <div className="rd-workspace">
      <header className="rd-topbar">
        <button className="rd-mobile" aria-label="Ouvrir la navigation" aria-expanded={menu==='nav'} onClick={()=>ouvrir(menu==='nav'?'':'nav')}><Menu size={20}/></button>
        <h1 className="rd-topbar-title">{rubriques.find(r=>r.id===actif)?.label}</h1>
        <div className="rd-tools">
          <label>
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
          <button
            aria-label="Paramètres"
            onClick={() => aller("parametres")}
          >
            <Settings size={18} />
          </button>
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
          <div className="rd-pop">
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
          <>{actif==='passages'||actif==='anomalies'?<EventRegistry key={actif} data={d} mode={actif}/>:actif!=='accueil'?<Gestion key={actif} nom={nom} deconnecter={deconnecter} db={db} d={d} ecole={ecole} page={actif} recharger={()=>reessayer(essai+1)}/>:<DashboardOverview data={d} onPage={aller} updatedAt={updatedAt} refreshing={refreshing} onRefresh={()=>reessayer(x=>x+1)}/>}</>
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
