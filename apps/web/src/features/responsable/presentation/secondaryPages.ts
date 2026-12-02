import type {PageResponsable} from './navigationResponsable'
type PageIntro={description:string;action?:string;button?:string;otherActions?:readonly string[]}
export const secondaryPages:Partial<Record<PageResponsable,PageIntro>>={
  eleves:{description:'Gérez les inscriptions, les classes et les dossiers des élèves.',action:'Inscrire un élève',button:'Nouvel élève',otherActions:['Modifier un élève','Affecter plusieurs élèves','Désactiver un élève','Historique des affectations','Import CSV']},
  classes:{description:'Organisez les classes et consultez leurs effectifs.',action:'Créer une classe',button:'Nouvelle classe',otherActions:['Renommer une classe']},
  parents:{description:'Invitez les parents et associez-les à leurs enfants.',action:'Inviter un parent',button:'Nouvelle invitation',otherActions:['Retirer un lien parental']},
  agents:{description:'Ajoutez les agents et gérez leurs accès.',action:'Inviter un agent',button:'Nouvel agent',otherActions:['Désactiver un agent']},
  badges:{description:'Générez les badges et remettez les accès aux élèves.',action:'Préparer des fiches d’activation',button:'Générer les badges',otherActions:['Portrait de référence','État d’un badge','Révoquer l’accès élève','Supprimer un portrait']},
  controles:{description:'Définissez les points de contrôle de votre établissement.',action:'Créer un point de contrôle',button:'Nouveau point'},
  terminaux:{description:'Gérez les appareils autorisés à enregistrer les passages.',action:'Enregistrer un terminal',button:'Nouveau terminal'},
  itineraires:{description:'Configurez les horaires d’une classe ou d’un groupe d’élèves, les lieux de passage et les exceptions.',action:'Configurer un itinéraire',button:'Configurer les horaires',otherActions:['Désactiver un itinéraire','Vérifier la chronologie']},
  exceptions:{description:'Ajustez le planning attendu pour les situations particulières.',action:'Déclarer une exception',button:'Nouvelle exception'},
  rapports:{description:'Consultez les notifications simulées : aucun SMS réel n’est envoyé.',action:'Plafond quotidien des notifications',button:'Configurer le plafond'},
  syntheses:{description:'Consultez les synthèses et générez un bilan par classe et journée.',action:'Produire une synthèse',button:'Nouvelle synthèse'},
  parametres:{description:'Configurez votre établissement, la sécurité des contrôles et les notifications.'}
}

export const actionLabels:Record<string,string>={
  'Affecter plusieurs élèves':'Changer la classe de plusieurs élèves',
  'Historique des affectations':'Historique des classes',
  'Import CSV':'Importer des élèves (CSV)',
  'Retirer un lien parental':'Retirer un parent d’un élève',
  'Portrait de référence':'Ajouter une photo',
  'État d’un badge':'Modifier un badge',
  'Révoquer l’accès élève':'Bloquer l’accès au badge',
  'Vérifier la chronologie':'Vérifier les passages',
  'Activer le contrôle visuel':'Activer la vérification par photo'
}
