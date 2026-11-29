import type { EvenementPassageEnAttente } from '../../../domaine/scan/types.ts'

export type ResultatServeurPassage =
  | 'ACCEPTED'
  | 'ALREADY_SYNCED'
  | 'QR_ALREADY_CONSUMED'
  | 'REPLAY_NOT_CONFIRMED'
  | 'QR_EXPIRED'
  | 'BADGE_INACTIVE'
  | 'DEVICE_UNAUTHORIZED'
  | 'CHECKPOINT_INVALID'
  | 'QR_NOT_FOUND'
  | 'CODE_INCOHERENT'
  | 'FORMAT_INVALIDE'
  | 'SIGNATURE_INVALIDE'
  | 'EVENT_CONFLICT'
  | 'CLOCK_UNRELIABLE'
  | 'IDENTITY_MISMATCH'
  | 'VISUAL_CONFIRMATION_REQUIRED'
  | 'PHOTO_UNAVAILABLE_OR_STALE'
  | 'ERREUR_SERVEUR'

export interface ReponseSynchronisation {
  readonly identifiantEvenementLocal: string
  readonly resultat: ResultatServeurPassage
}

export interface FileLocalePassages {
  listerPassagesEnAttente(): Promise<readonly EvenementPassageEnAttente[]>
  confirmerPassagesSynchronises(identifiantsEvenements: readonly string[]): Promise<void>
  marquerPassagesRejetes(rejets: ReadonlyMap<string, string>): Promise<void>
}

export interface PasserelleSynchronisation {
  envoyer(evenements: readonly EvenementPassageEnAttente[]): Promise<readonly ReponseSynchronisation[]>
}

export interface BilanSynchronisation {
  readonly aEnvoyer: number
  readonly confirmes: number
  readonly rejetes: number
  readonly aReessayer: number
}

const RESULTATS_CONFIRMES = new Set<ResultatServeurPassage>(['ACCEPTED', 'ALREADY_SYNCED'])
const RESULTATS_DEFINITIFS = new Set<ResultatServeurPassage>(['QR_ALREADY_CONSUMED','REPLAY_NOT_CONFIRMED','QR_EXPIRED','BADGE_INACTIVE','DEVICE_UNAUTHORIZED','CHECKPOINT_INVALID','QR_NOT_FOUND','CODE_INCOHERENT','FORMAT_INVALIDE','SIGNATURE_INVALIDE','EVENT_CONFLICT','CLOCK_UNRELIABLE','IDENTITY_MISMATCH','VISUAL_CONFIRMATION_REQUIRED','PHOTO_UNAVAILABLE_OR_STALE'])

/**
 * Synchronise une seule page de la file locale. Les erreurs réseau restent dans
 * IndexedDB afin d'être renvoyées au prochain retour en ligne.
 */
export async function synchroniserPassagesEnAttente(
  file: FileLocalePassages,
  passerelle: PasserelleSynchronisation,
): Promise<BilanSynchronisation> {
  const evenements = await file.listerPassagesEnAttente()
  if (!evenements.length) return { aEnvoyer: 0, confirmes: 0, rejetes: 0, aReessayer: 0 }

  let confirmesTotal=0,rejetsTotal=0;
  for(let offset=0;offset<evenements.length;offset+=100){
    const lot=evenements.slice(offset,offset+100);
    // Un rejeu ne doit pas être traité avant un passage initial à réessayer.
    let resultats: readonly ReponseSynchronisation[];
    try {
      resultats=await passerelle.envoyer(lot);
    } catch {
      // Aucun acquittement reçu : conserver ce lot et les suivants pour le rejeu.
      break;
    }
    const attendus=new Set(lot.map(e=>e.identifiantEvenementLocal)),traites=new Set<string>();
    const confirmes:string[]=[],rejets=new Map<string,string>();
    for(const r of resultats){
      if(!attendus.has(r.identifiantEvenementLocal)||traites.has(r.identifiantEvenementLocal))continue;
      traites.add(r.identifiantEvenementLocal);
      if(RESULTATS_CONFIRMES.has(r.resultat))confirmes.push(r.identifiantEvenementLocal);
      else if(RESULTATS_DEFINITIFS.has(r.resultat))rejets.set(r.identifiantEvenementLocal,r.resultat);
    }
    if(confirmes.length)await file.confirmerPassagesSynchronises(confirmes);
    if(rejets.size)await file.marquerPassagesRejetes(rejets);
    confirmesTotal+=confirmes.length;rejetsTotal+=rejets.size;
    if(confirmes.length+rejets.size<lot.length)break;
  }
  return {aEnvoyer:evenements.length,confirmes:confirmesTotal,rejetes:rejetsTotal,aReessayer:evenements.length-confirmesTotal-rejetsTotal}
}
