import {CsvImportError} from './csv'
export function messageErreurGestion(erreur: unknown): string {
  if (erreur instanceof CsvImportError) return erreur.message
  if (erreur instanceof Error) {
    if (erreur.message === 'lot') return 'Sélectionnez entre 1 et 100 élèves.'
    if (erreur.message === 'date') return 'La date de fin doit être postérieure ou égale à la date de début.'
    if (erreur.message === 'photo') return 'Choisissez une photo JPEG, PNG ou WebP de moins de 10 Mo.'
  }
  if (typeof erreur === 'object' && erreur !== null) {
    const valeur = erreur as { code?: unknown; message?: unknown }
    if (valeur.code === 'PGRST202')
      return 'Le service de gestion est indisponible : la base de données utilisée par cette application n’est pas à jour.'
    if (valeur.code === '57014') return 'Le traitement a dépassé le délai autorisé. Actualisez le registre pour vérifier le résultat avant de réessayer avec un fichier plus petit.'
    if (valeur.code === '23505') return 'Cet élément existe déjà. Vérifiez les informations saisies.'
    if (valeur.code === '23503') return 'Un élément associé est indisponible. Actualisez la page avant de réessayer.'
    if (['22023', 'P0001', '42501'].includes(String(valeur.code)) && typeof valeur.message === 'string' && valeur.message.trim() && !/[0-9a-f]{8}-[0-9a-f-]{27}|\b(select|constraint|relation|schema|permission denied)\b/i.test(valeur.message))
      return `Opération impossible : ${valeur.message.replace('Référence scolaire déjà utilisée','Matricule déjà utilisé')}`
  }
  return 'Opération impossible. Vérifiez les données saisies et réessayez.'
}
