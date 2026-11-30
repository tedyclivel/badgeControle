import {BadgeCheck,Bell,ChartNoAxesCombined,CircleAlert,ClipboardList,GraduationCap,LayoutDashboard,ScanLine,Users,UserRound,ShieldCheck,Tablet,Route,CalendarOff,Settings,type LucideIcon} from 'lucide-react'

export type PageResponsable='accueil'|'eleves'|'classes'|'parents'|'agents'|'badges'|'controles'|'terminaux'|'itineraires'|'exceptions'|'passages'|'anomalies'|'rapports'|'syntheses'|'parametres'
type Rubrique={id:PageResponsable;label:string;Icon:LucideIcon}
export const groupes:{titre:string;rubriques:Rubrique[]}[]=[
  {titre:'Vue générale',rubriques:[{id:'accueil',label:'Tableau de bord',Icon:LayoutDashboard},{id:'passages',label:'Passages',Icon:ScanLine},{id:'anomalies',label:'Anomalies',Icon:CircleAlert}]},
  {titre:'Établissement',rubriques:[{id:'eleves',label:'Élèves',Icon:UserRound},{id:'classes',label:'Classes',Icon:GraduationCap},{id:'parents',label:'Parents',Icon:Users},{id:'agents',label:'Agents',Icon:ShieldCheck},{id:'badges',label:'Badges',Icon:BadgeCheck}]},
  {titre:'Organisation',rubriques:[{id:'controles',label:'Points de contrôle',Icon:ClipboardList},{id:'terminaux',label:'Terminaux',Icon:Tablet},{id:'itineraires',label:'Itinéraires',Icon:Route},{id:'exceptions',label:'Exceptions',Icon:CalendarOff}]},
  {titre:'Suivi',rubriques:[{id:'rapports',label:'Notifications',Icon:Bell},{id:'syntheses',label:'Synthèses IA',Icon:ChartNoAxesCombined},{id:'parametres',label:'Paramètres',Icon:Settings}]},
]
export const rubriques=groupes.flatMap(g=>g.rubriques)
