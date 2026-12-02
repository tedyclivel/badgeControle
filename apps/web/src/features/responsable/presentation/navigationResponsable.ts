import {BadgeCheck,Bell,ChartNoAxesCombined,CircleAlert,ClipboardList,GraduationCap,LayoutDashboard,ScanLine,Users,UserRound,ShieldCheck,Tablet,Route,CalendarOff,Settings,type LucideIcon} from 'lucide-react'

export type PageResponsable='accueil'|'eleves'|'classes'|'parents'|'agents'|'badges'|'controles'|'terminaux'|'itineraires'|'exceptions'|'passages'|'anomalies'|'rapports'|'syntheses'|'parametres'
type Rubrique={id:PageResponsable;label:string;Icon:LucideIcon}
const secondary:Rubrique[]=[{id:'controles',label:'Points de contrôle',Icon:ClipboardList},{id:'terminaux',label:'Appareils des agents',Icon:Tablet},{id:'exceptions',label:'Exceptions',Icon:CalendarOff},{id:'rapports',label:'Notifications',Icon:Bell}]
export const groupes:{titre:string;rubriques:Rubrique[]}[]=[
 {titre:'Vue générale',rubriques:[{id:'accueil',label:'Tableau de bord',Icon:LayoutDashboard}]},
 {titre:'Gestion scolaire',rubriques:[{id:'eleves',label:'Élèves',Icon:UserRound},{id:'classes',label:'Classes',Icon:GraduationCap},{id:'parents',label:'Parents',Icon:Users},{id:'agents',label:'Agents',Icon:ShieldCheck},{id:'badges',label:'Badges',Icon:BadgeCheck}]},
 {titre:'Suivi des élèves',rubriques:[{id:'itineraires',label:'Planning et itinéraires',Icon:Route},{id:'passages',label:'Passages',Icon:ScanLine},{id:'anomalies',label:'Anomalies',Icon:CircleAlert},{id:'syntheses',label:'Rapports et synthèses',Icon:ChartNoAxesCombined}]},
 {titre:'Configuration',rubriques:[{id:'parametres',label:'Paramètres',Icon:Settings}]}
]
export const rubriques=[...groupes.flatMap(g=>g.rubriques),...secondary]
export const rubriquePrincipale=(page:PageResponsable):PageResponsable=>page==='controles'||page==='exceptions'?'itineraires':page==='terminaux'?'agents':page==='rapports'?'syntheses':page
export const sousRubriques:PageResponsable[][]=[['itineraires','controles','exceptions'],['agents','terminaux'],['syntheses','rapports']]
