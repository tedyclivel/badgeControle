export function messageRepli(raison:string|null):string{
  switch(raison){
    case 'BUDGET_LIMIT':return 'Plafond IA atteint ou budget non configuré. La synthèse standard conserve les chiffres calculés.'
    case 'NO_API_KEY':return 'Service IA non configuré. La synthèse standard conserve les chiffres calculés.'
    case 'PRICING_UNCONFIGURED':return 'Configuration du coût IA incomplète. Aucun appel au modèle effectué.'
    case 'PROVIDER_ERROR':return 'Service IA indisponible. La synthèse standard conserve les chiffres calculés.'
    default:return 'Synthèse standard : chiffres calculés par Passage.'
  }
}
