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
  BarChart,
  Bar,
  Cell,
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
function StudentsByClassChart({ v }: { v: ReturnType<typeof indicateurs> }) {
  const [barre, setBarre] = useState("");
  return (
    <ChartCard titre="Élèves par classe" id="classes">
      <ResponsiveContainer width="100%" height={218}>
        <BarChart data={v.classes}>
          <XAxis dataKey="nom" />
          <YAxis width={28} allowDecimals={false} />
          <Tooltip contentStyle={tooltip} />
          <Bar
            dataKey="valeur"
            name="Élèves"
            maxBarSize={36}
            onClick={(_, i) => setBarre(v.classes[i].nom)}
          >
            {v.classes.map((c, i) => (
              <Cell
                key={c.nom}
                fill={(barre ? c.nom === barre : i === 0) ? vert : "#e5e7eb"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
function BadgeDistributionChart({ v }: { v: ReturnType<typeof indicateurs> }) {
  const [filtre, setFiltre] = useState("TOUS");
  const actifs = filtre === "INACTIFS" ? 0 : v.actifs;
  const inactifs = filtre === "ACTIFS" ? 0 : v.totalBadges - v.actifs;
  const total = actifs + inactifs;
  return (
    <ChartCard
      titre="Répartition des badges"
      id="badges"
      action={
        <select
          className="rd-mini-filter"
          aria-label="Filtrer les badges"
          value={filtre}
          onChange={(e) => setFiltre(e.target.value)}
        >
          <option value="TOUS">Tous</option>
          <option value="ACTIFS">Actifs</option>
          <option value="INACTIFS">Non actifs</option>
        </select>
      }
    >
      {total ? (
        <div className="rd-circles">
          {[actifs, inactifs].map((n, i) => (
            <div key={i}>
              <b>{Math.round((n * 100) / total)} %</b>
              <span>
                {i ? "Non actifs" : "Actifs"} · {n}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p>Aucun badge enregistré.</p>
      )}
    </ChartCard>
  );
}
function AttendanceRanking({ v }: { v: ReturnType<typeof indicateurs> }) {
  const [limite, setLimite] = useState(3);
  return (
    <ChartCard
      titre="Jours avec un passage"
      action={
        <select
          className="rd-mini-filter"
          aria-label="Nombre d’élèves du classement"
          value={limite}
          onChange={(e) => setLimite(Number(e.target.value))}
        >
          <option value="3">Top 3</option>
          <option value="6">Top 6</option>
        </select>
      }
    >
      {v.classement.length ? (
        <ol>
          {v.classement.slice(0, limite).map((e, i) => (
            <li key={i} className="rd-rang">
              <span className="rd-avatar">{e.nom[0]}</span>
              <strong>{e.nom}</strong>
              <small>{e.taux} %</small>
              <span>{e.jours} j</span>
            </li>
          ))}
        </ol>
      ) : (
        <p>Aucun jour de présence attendu pour cette sélection.</p>
      )}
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
    [periode, setPeriode] = useState(30);
  const [filtre, setFiltre] = useState({ classe: "", jours: 30 });
  const v = useMemo(
    () => indicateurs(d, filtre.classe, filtre.jours),
    [d, filtre],
  );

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
          {[7, 14, 30].map((n) => (
            <option key={n} value={n}>
              {n} derniers jours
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
          { titre: "Anomalies ouvertes", n: v.anomaliesOuvertes, Icon: Bell,periode:`Sur les ${filtre.jours} derniers jours` },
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
      <OperationalCalendar data={d} today={v.jourCourant}/>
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
            "Heure",
            "Validation",
            "Synchronisation",
          ]}
          lignes={v.passages.slice(0, page === "accueil" ? 10 : 100).map((p) => {
            const e = etudiant.get(p.student_id);
            return [
              e?.full_name ?? "—",
              classes.get(e?.class_id ?? "") ?? "—",
              points.get(p.checkpoint_id) ?? "—",
              heure(p.effective_time ?? p.server_received_at),
              <Etiquette key="validation" valeur={p.validation_status} />,
              <Etiquette key="synchronisation" valeur={p.sync_status} />,
            ];
          })}
        />
      </ChartCard>}
      {page === "accueil" && <>
      <div className="rd-first" id="rapports">
        <AttendanceChart v={v} />
        <StudentsByClassChart v={v} />
      </div>
      <div className="rd-three">
        <BadgeDistributionChart v={v} />
        <AttendanceRanking v={v} />
        <WeeklyAnomaliesChart v={v} />
      </div>
      </>}
      {(page === "accueil" || page === "anomalies") &&
      <ChartCard
        titre="Anomalies récentes"
        id="anomalies"
        className="rd-data-card rd-anomalies-card"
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
      >
        {v.syntheses[0] ? (
          <>
            <div className="rd-summary-meta">
              <span>
                {v.syntheses[0].day} · {classes.get(v.syntheses[0].class_id)}
              </span>
              <span
                className={`rd-source ${v.syntheses[0].source.toLowerCase()}`}
              >
                {v.syntheses[0].source === "MODEL"
                  ? "Modèle IA"
                  : "Mode dégradé"}
              </span>
            </div>
            <p>{v.syntheses[0].text}</p>
            {v.syntheses[0].fallback_reason && (
              <small>{messageRepli(v.syntheses[0].fallback_reason)}</small>
            )}
          </>
        ) : (
          <p>Aucune synthèse enregistrée sur cette période.</p>
        )}
      </ChartCard>}
    </div>{page==='accueil'&&<DashboardRail data={d} onPage={onPage}/>}</div>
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
  const { d, erreur, setErreur, reessayer, essai } = useDashboard(db, ecole);
  const location=useLocation(),navigate=useNavigate();
  const actif=rubriques.find(r=>r.id===location.pathname.split('/')[2])?.id??'accueil';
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
