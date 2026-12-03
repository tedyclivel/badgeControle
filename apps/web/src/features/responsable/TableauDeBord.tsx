import { useMemo, useState, type ReactNode } from "react";
import {useLocation,useNavigate} from 'react-router-dom';
import { useDashboard } from "./useDashboard";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  Activity,
  Bell,
  ChevronDown,
  Clock3,
  Filter,
  GraduationCap,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  UserRoundMinus,
} from "lucide-react";
import {
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
} from "recharts";
import type { Donnees } from "./depot";
import { indicateurs } from "./indicateurs";
import { messageRepli } from "./messageRepli";
import { Card, CardTitle } from "../../components/ui/card";
import { Gestion } from "./presentation/Gestion";
import { OperationalCalendar } from './presentation/OperationalCalendar';
import { DashboardRail } from './presentation/DashboardRail';
import { EventRegistry } from './presentation/EventRegistry';
import {NavigationResponsable} from './presentation/NavigationResponsable'
import {rubriques,type PageResponsable} from './presentation/navigationResponsable'
import "@fontsource-variable/inter";
import "./responsable.css";
import './responsable-shell.css';

function ChartCard({
  titre,
  children,
  id,
  action,
  className,
}: {
  titre: string;
  children: ReactNode;
  id?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <Card id={id} className={className}>
      <div className="rd-card-head">
        <CardTitle>{titre}</CardTitle>
        {action}
      </div>
      {children}
    </Card>
  );
}
function DataTable({
  titres,
  lignes,
}: {
  titres: string[];
  lignes: ReactNode[][];
}) {
  return lignes.length ? (
    <div className="rd-scroll">
      <table>
        <thead>
          <tr>
            {titres.map((t) => (
              <th scope="col" key={t}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>Aucun résultat pour ces filtres.</p>
  );
}
const libelles: Record<string, string> = {
  ACCEPTED: "Validé",
  REJECTED: "Refusé",
  REVIEW: "À vérifier",
  PROCESSED: "Traité",
  RECEIVED: "Reçu",
  OPEN: "Ouverte",
  RESOLVED: "Résolue",
  MISSING: "Passage manquant",
  OUTSIDE_WINDOW: "Hors fenêtre",
  UNEXPECTED_CHECKPOINT: "Point inattendu",
  DUPLICATE_SCAN: "Double scan",
  QR_DUPLICATION: "QR dupliqué",
  UNRELIABLE_CLOCK: "Horloge incertaine",
};
const vert = "#8c9fd0";
function Etiquette({ valeur }: { valeur: string }) {
  const classe = ["ACCEPTED", "PROCESSED", "RESOLVED"].includes(valeur)
    ? "ok"
    : ["REJECTED", "OPEN"].includes(valeur)
      ? "alerte"
      : "attente";
  return (
    <span className={`rd-tag ${classe}`}>{libelles[valeur] ?? "À vérifier"}</span>
  );
}
const tooltip = {
  background: "#222c3a",
  color: "white",
  border: 0,
  borderRadius: 5,
};
function AttendanceChart({ v }: { v: ReturnType<typeof indicateurs> }) {
  return (
    <ChartCard titre="Élèves avec un passage par jour">
      <ResponsiveContainer width="100%" height={218}>
        <LineChart data={v.courbe}>
          <CartesianGrid stroke="#edf0f3" />
          <XAxis
            dataKey="date"
            tickFormatter={(v) =>
              String(v).slice(5).split("-").reverse().join("/")
            }
            minTickGap={22}
          />
          <YAxis width={30} allowDecimals={false} />
          <Tooltip
            contentStyle={tooltip}
            cursor={{ stroke: vert, strokeWidth: 14, opacity: 0.15 }}
          />
          <Line
            type="monotone"
            name="Élèves avec un passage"
            dataKey="valeur"
            stroke={vert}
            strokeWidth={2.5}
            dot={{ r: 3, fill: "white" }}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
function WeeklyAnomaliesChart({ v }: { v: ReturnType<typeof indicateurs> }) {
  const [filtre, setFiltre] = useState("TOUTES");
  const semaine = v.semaine.map((jour) => ({
    ...jour,
    valeur: v.anomalies.filter(
      (a) => a.day === jour.date && (filtre === "TOUTES" || a.type === filtre),
    ).length,
  }));
  return (
    <ChartCard
      titre="Anomalies hebdomadaires"
      action={
        <select
          className="rd-mini-filter"
          aria-label="Type d’anomalie"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
        >
          <option value="TOUTES">Toutes</option>
          <option value="MISSING">Manquantes</option>
          <option value="OUTSIDE_WINDOW">Hors fenêtre</option>
          <option value="DUPLICATE_SCAN">Doubles scans</option>
          <option value="UNEXPECTED_CHECKPOINT">Points inattendus</option>
          <option value="UNRELIABLE_CLOCK">Horloges non fiables</option>
          <option value="QR_DUPLICATION">QR dupliqués</option>
        </select>
      }
    >
      <ResponsiveContainer width="100%" height={185}>
        <RadarChart data={semaine}>
          <PolarGrid />
          <PolarAngleAxis dataKey="nom" />
          <Radar
            name="Anomalies"
            dataKey="valeur"
            stroke={vert}
            fill={vert}
            fillOpacity={0.25}
          />
          <Tooltip />
        </RadarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
function Dashboard({ d, page = "accueil", onPage }: { d: Donnees; page?: string; onPage:(page:PageResponsable)=>void }) {
  const [choix, setChoix] = useState(""),
    [periode, setPeriode] = useState(1);
  const [filtre, setFiltre] = useState({ classe: "", jours: 1 });
  const v = useMemo(
    () => indicateurs(d, filtre.classe, filtre.jours),
    [d, filtre],
  );

  const syntheseDuJour = filtre.classe ? v.synthesesDuJour[0] : undefined;
  const etudiant = new Map(d.eleves.map((e) => [e.id, e]));
  const classes = new Map(d.classes.map((c) => [c.id, c.name]));
  const points = new Map(d.points.map((p) => [p.id, p.label]));
  const heure = (s: string) =>
    new Date(s).toLocaleString("fr", {
      timeZone: d.ecole.timezone,
      dateStyle: "short",
      timeStyle: "short",
    });
  return (
    <div className={page==='accueil'?'rd-overview-layout':undefined}><div className="rd-overview-main">
      {page !== "accueil" && <div className="rd-section-heading"><h1>{page === "passages" ? "Passages" : "Anomalies"}</h1><p>Consultez les événements de votre établissement par classe et par période.</p></div>}
      <form
        className="rd-filtres"
        onSubmit={(e) => {
          e.preventDefault();
          setFiltre({ classe: choix, jours: periode });
        }}
      >
        <select
          aria-label="Classe"
          value={choix}
          onChange={(e) => setChoix(e.target.value)}
        >
          <option value="">Toutes les classes</option>
          {d.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Période"
          value={periode}
          onChange={(e) => setPeriode(Number(e.target.value))}
        >
          {[1, 7, 14, 30].map((n) => (
            <option key={n} value={n}>
              {n === 1 ? 'Aujourd’hui' : n + ' derniers jours'}
            </option>
          ))}
        </select>
        <button>
          <Filter size={15} /> Filtrer
        </button>
      </form>
      {page === "accueil" && <><div className="rd-stats">
        {[
          { titre: "Élèves inscrits actifs", n: v.inscrits, Icon: GraduationCap,periode:'À ce jour' },
          { titre: "Élèves avec passage fiable", n: v.presents, Icon: LogIn,periode:`Aujourd’hui · ${v.jourCourant}` },
          { titre: "Passages validés", n: v.passagesValidesAujourdhui, Icon: Activity,periode:`Aujourd’hui · ${v.jourCourant}` },
          { titre: "Passages manquants", n: v.manquantsAujourdhui, Icon: UserRoundMinus,periode:`Aujourd’hui · ${v.jourCourant}` },
          { titre: "Entrées tardives", n: v.retardsAujourdhui, Icon: Clock3,periode:`Aujourd’hui · ${v.jourCourant}` },
          { titre: "Anomalies ouvertes", n: v.anomaliesOuvertes, Icon: Bell,periode:`${filtre.jours === 1 ? 'Aujourd’hui' : 'Sur les '+filtre.jours+' derniers jours'}` },
        ].map(({ titre, n, Icon,periode }) => (
          <article
            key={titre}
            title={
              titre === "Entrées tardives"
                ? "Passages après la fin de la fenêtre associée à une anomalie hors fenêtre."
                : titre
            }
          >
            <i>
              <Icon />
            </i>
            <div>
              <strong>{n}</strong>
              <small>{titre}</small>
              <span className="rd-stat-period">{periode}</span>
            </div>
          </article>
        ))}
      </div>
      <OperationalCalendar data={d} today={v.jourCourant} classId={filtre.classe}/>
      </>}
      {(page === "accueil" || page === "passages") &&
      <ChartCard
        titre="Passages récents"
        id="passages"
        className="rd-data-card"
        action={page==='accueil'?<button onClick={()=>onPage('passages')}>Voir tous les passages</button>:undefined}
      >
        <DataTable
          titres={[
            "Élève",
            "Classe",
            "Point de contrôle",
            "Heure retenue",
            "Validation",
            "Synchronisation",
          ]}
          lignes={v.passages.slice(0, page === "accueil" ? 10 : 100).map((p) => {
            const e = etudiant.get(p.student_id);
            return [
              e?.full_name ?? "—",
              classes.get(e?.class_id ?? "") ?? "—",
              points.get(p.checkpoint_id) ?? "—",
              p.effective_time && p.clock_status !== "UNRELIABLE" ? heure(p.effective_time) : "À vérifier",
              <Etiquette key="validation" valeur={p.validation_status} />,
              <Etiquette key="synchronisation" valeur={p.sync_status} />,
            ];
          })}
        />
      </ChartCard>}

      {(page === "accueil" || page === "anomalies") &&
      <ChartCard
        titre="Anomalies récentes"
        id="anomalies"
        className="rd-data-card rd-anomalies-card"
        action={page==='accueil'?<button onClick={()=>onPage('anomalies')}>Voir toutes les anomalies</button>:undefined}
      >
        <DataTable
          titres={["Élève", "Anomalie", "Détection", "Statut", "Résolution"]}
          lignes={v.anomalies
            .slice(0, page === "accueil" ? 10 : 100)
            .map((a) => [
              etudiant.get(a.student_id)?.full_name ?? "—",
              libelles[a.type] ?? "Anomalie à vérifier",
              heure(a.detected_at),
              <Etiquette key="statut" valeur={a.status} />,
              a.resolved_at ? heure(a.resolved_at) : "—",
            ])}
        />
      </ChartCard>}
      {page === "accueil" &&
      <ChartCard
        titre="Synthèse journalière"
        id="syntheses"
        className="rd-summary-card"
        action={<button onClick={()=>onPage("syntheses")}>Générer une synthèse</button>}
      >
        {syntheseDuJour ? (
          <>
            <div className="rd-summary-meta">
              <span>
                {syntheseDuJour.day} · {classes.get(syntheseDuJour.class_id)}
              </span>
              <span
                className={`rd-source ${syntheseDuJour.source.toLowerCase()}`}
              >
                {syntheseDuJour.source === "MODEL"
                  ? "Modèle IA"
                  : "Mode dégradé"}
              </span>
            </div>
            <p>{syntheseDuJour.text}</p>
            <small>Dernière synthèse enregistrée pour cette classe et ce jour. Régénérez-la après de nouveaux passages.</small>
            {syntheseDuJour.fallback_reason && (
              <small>{messageRepli(syntheseDuJour.fallback_reason)}</small>
            )}
          </>
        ) : (
          <p>{filtre.classe ? 'Aucune synthèse enregistrée pour cette classe aujourd’hui.' : 'Sélectionnez une classe pour consulter sa synthèse du jour.'}</p>
        )}
      </ChartCard>}
      {page === "accueil" && filtre.jours > 1 && <div className="rd-first" id="rapports">
        <AttendanceChart v={v} />
        <WeeklyAnomaliesChart v={v} />
      </div>}
    </div>{page==='accueil'&&<DashboardRail data={d} onPage={onPage} classId={filtre.classe}/>}</div>
  );
}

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
  const location=useLocation(),navigate=useNavigate();
  const actif=rubriques.find(r=>r.id===location.pathname.split('/')[2])?.id??'accueil';
  const surveillance = actif === "accueil" || actif === "passages" || actif === "anomalies";
  const { d, actualise, erreur, setErreur, reessayer, essai } = useDashboard(db, ecole, surveillance);
  const [recherche, chercher] = useState(""),
    [menu, ouvrir] = useState(""),
    [navigationReduite,reduireNavigation]=useState(false);
  function aller(id: PageResponsable) {
    navigate(id==='accueil'?'/responsable':`/responsable/${id}`);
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
        <strong className="rd-topbar-title">{rubriques.find(r=>r.id===actif)?.label}</strong>
        <div className="rd-tools">
          <label>
            <Search size={15} />
            <input
              aria-label="Rechercher une rubrique"
              placeholder="Rechercher…"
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
            aria-label="Rubriques complémentaires"
            aria-expanded={menu === "plus"}
            onClick={() => ouvrir(menu === "plus" ? "" : "plus")}
          >
            <Settings size={18} />
          </button>
          <button
            aria-label="Profil"
            aria-expanded={menu === "profil"}
            onClick={() => ouvrir(menu === "profil" ? "" : "profil")}
          >
            <img className="rd-avatar rd-avatar-photo" src="/avatars/responsable.png" alt={`Profil de ${nom}`} />
            <ChevronDown size={13} />
          </button>
        </div>
        {(recherche || menu === "plus") && (
          <div className="rd-pop">
            {menu === "plus" && !recherche && (
              <>
                <strong>Établissement</strong>
                <p>{d?.ecole.name}</p>
              </>
            )}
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
            <p>{d ? d.messagesEnAttente + " en attente" : "Chargement…"}</p>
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
        {actif==='accueil'&&<div className="rd-greeting">
          <img className="rd-avatar rd-avatar-photo rd-avatar-greeting" src="/avatars/responsable.png" alt="" />
          <div>
            <strong>Bonjour, {nom.trim().split(" ")[0]} !</strong>
            <p>Voici un aperçu de l’activité de votre établissement.</p>
          </div>
        </div>}
        {surveillance && d && !erreur && <div className="rd-card-head"><small role="status">Données reçues par le serveur · Actualisées à {actualise ? new Date(actualise).toLocaleTimeString("fr-FR", {timeZone:d.ecole.timezone}) : "—"}</small><button type="button" onClick={()=>reessayer(n=>n+1)}>Actualiser</button></div>}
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
          <>{actif==='passages'||actif==='anomalies'?<EventRegistry key={actif} data={d} mode={actif}/>:actif!=='accueil'?<Gestion key={actif} nom={nom} deconnecter={deconnecter} db={db} d={d} ecole={ecole} page={actif} recharger={()=>reessayer(essai+1)}/>:<Dashboard d={d} page={actif} onPage={aller}/>}</>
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
