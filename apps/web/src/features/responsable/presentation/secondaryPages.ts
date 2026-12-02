import type {PageResponsable} from './navigationResponsable'
type PageIntro={description:string;action?:string;button?:string;otherActions?:readonly string[]}
export const secondaryPages:Partial<Record<PageResponsable,PageIntro>>={
  eleves:{description:'Gérez les inscriptions, les classes et les dossiers des élèves.',action:'Inscrire un élève',button:'Nouvel élève',otherActions:['Modifier un élève','Affecter plusieurs élèves','Désactiver un élève','Historique des affectations','Import CSV']},
  classes:{description:'Organisez les classes et consultez leurs effectifs.',action:'Créer une classe',button:'Nouvelle classe',otherActions:['Renommer une classe']},
  parents:{description:'Gérez les invitations et les liens entre les parents et leurs enfants.',action:'Inviter un parent',button:'Nouvelle invitation',otherActions:['Retirer un lien parental']},
  agents:{description:'Gérez les agents autorisés à contrôler les passages.',action:'Inviter un agent',button:'Nouvel agent',otherActions:['Désactiver un agent']},
  badges:{description:'Distribuez les activations personnelles et gérez les badges dynamiques.',action:'Préparer des fiches d’activation',button:'Préparer des fiches',otherActions:['Portrait de référence','État d’un badge','Révoquer l’accès élève','Supprimer un portrait']},
  controles:{description:'Définissez les points de contrôle de votre établissement.',action:'Créer un point de contrôle',button:'Nouveau point'},
  terminaux:{description:'Gérez les appareils autorisés à enregistrer les passages.',action:'Enregistrer un terminal',button:'Nouveau terminal'},
  itineraires:{description:'Organisez les points et créneaux attendus pour chaque élève.',action:'Configurer un itinéraire',button:'Nouvel itinéraire',otherActions:['Désactiver un itinéraire','Vérifier la chronologie']},
  exceptions:{description:'Ajustez le planning attendu pour les situations particulières.',action:'Déclarer une exception',button:'Nouvelle exception'},
  rapports:{description:'Consultez les notifications simulées : aucun SMS réel n’est envoyé.',action:'Plafond quotidien des notifications',button:'Configurer le plafond'},
  syntheses:{description:'Consultez les synthèses et générez un bilan par classe et journée.',action:'Produire une synthèse',button:'Nouvelle synthèse'},
  parametres:{description:'Consultez les informations de votre établissement et les paramètres de sécurité.',otherActions:['Activer le contrôle visuel']}
}
