import type {PageResponsable} from './navigationResponsable'
type PageIntro={description:string;action?:string;button?:string;otherActions?:readonly string[]}
export const secondaryPages:Partial<Record<PageResponsable,PageIntro>>={
  eleves:{description:'Gérez les inscriptions, les classes et les dossiers des élèves.',action:'Inscrire un élève',button:'Nouvel élève',otherActions:['Import CSV']},
  classes:{description:'Organisez les classes et consultez leurs effectifs.',action:'Créer une classe',button:'Nouvelle classe',otherActions:['Renommer une classe']},
  parents:{description:'Invitez les parents et associez-les à leurs enfants.',action:'Inviter un parent',button:'Nouvelle invitation',otherActions:['Retirer un lien parental']},
  agents:{description:'Ajoutez les agents et gérez leurs accès.',action:'Inviter un agent',button:'Nouvel agent'},
  badges:{description:'Générez les badges et remettez les accès aux élèves.',action:'Préparer des fiches d’activation',button:'Générer les badges',otherActions:['Portrait de référence']},
  controles:{description:'Définissez les points de contrôle de votre établissement.',action:'Créer un point de contrôle',button:'Nouveau point'},
  terminaux:{description:'Autorisez les appareils demandés par les agents. Révoquez les accès inutilisés ou perdus.'},
  itineraires:{description:'Configurez les horaires d’une classe ou d’un groupe d’élèves, les lieux de passage et les exceptions.',action:'Configurer un itinéraire',button:'Itinéraire personnalisé',otherActions:['Désactiver un itinéraire']},
  exceptions:{description:'Ajustez le planning attendu pour les situations particulières.',action:'Déclarer une exception',button:'Nouvelle exception'},
  rapports:{description:'Les messages sont préparés automatiquement. Consultez les envois simulés et les motifs de non-envoi.'},
  syntheses:{description:'Consultez les synthèses et générez un bilan par classe et journée.',action:'Produire une synthèse',button:'Nouvelle synthèse'},
  parametres:{description:'Configurez votre établissement, la sécurité des contrôles et les notifications.'}
}

export const actionLabels:Record<string,string>={
  'Affecter plusieurs élèves':'Changer la classe de plusieurs élèves',
  'Import CSV':'Importer des élèves (CSV)',
  'Retirer un lien parental':'Retirer un parent d’un élève',
  'Portrait de référence':'Ajouter une photo',
  'État d’un badge':'Modifier un badge',
  'Révoquer l’accès élève':'Bloquer l’accès au badge',
  'Activer le contrôle visuel':'Activer la vérification par photo'
}
