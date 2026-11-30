export function messageErreurGestion(erreur: unknown): string {
  if (erreur instanceof Error) {
    if (erreur.message === 'lot') return 'Sélectionnez entre 1 et 100 élèves.'
    if (erreur.message === 'photo') return 'Choisissez une photo JPEG, PNG ou WebP de moins de 10 Mo.'
  }
  if (typeof erreur === 'object' && erreur !== null) {
    const valeur = erreur as { code?: unknown; message?: unknown }
    if (valeur.code === 'PGRST202')
      return 'Le service de gestion est indisponible : la base de données utilisée par cette application n’est pas à jour.'
    if (typeof valeur.message === 'string' && valeur.message.trim())
      return `Opération impossible : ${valeur.message}`
  }
  return 'Opération impossible. Vérifiez les données saisies et réessayez.'
}
