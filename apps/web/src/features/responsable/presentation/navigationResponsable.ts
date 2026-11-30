import {BadgeCheck,Bell,ChartNoAxesCombined,CircleAlert,ClipboardList,GraduationCap,LayoutDashboard,ScanLine,type LucideIcon} from 'lucide-react'

export type PageResponsable='accueil'|'classes'|'badges'|'controles'|'passages'|'anomalies'|'rapports'|'syntheses'
type Rubrique={id:PageResponsable;label:string;Icon:LucideIcon}
export const groupes:{titre:string;rubriques:Rubrique[]}[]=[
  {titre:'Vue générale',rubriques:[{id:'accueil',label:'Tableau de bord',Icon:LayoutDashboard},{id:'passages',label:'Passages',Icon:ScanLine},{id:'anomalies',label:'Anomalies',Icon:CircleAlert}]},
  {titre:'Gestion',rubriques:[{id:'classes',label:'Établissement',Icon:GraduationCap},{id:'badges',label:'Badges',Icon:BadgeCheck},{id:'controles',label:'Contrôles',Icon:ClipboardList},{id:'rapports',label:'Notifications',Icon:Bell},{id:'syntheses',label:'Synthèses IA',Icon:ChartNoAxesCombined}]},
]
export const rubriques=groupes.flatMap(g=>g.rubriques)
