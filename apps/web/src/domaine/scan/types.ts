import type { DonneesCodeQr } from '../../../../../supabase/functions/partage/cryptographie_qr.ts'

export interface CodeQrSigne {
  readonly donnees: DonneesCodeQr;
  readonly signatureBase64: string;
}

export interface PassageLocal {
  readonly identifiantCodeQr: string;
  readonly identifiantBadge: string;
  readonly identifiantEcole: string;
  readonly identifiantAppareil: string;
  readonly identifiantPointControle: string;
  readonly heureLocale: string;
  /** Écart estimé entre l'horloge de l'appareil et la référence serveur. */
  readonly decalageHorlogeSecondes: number | null;
  readonly identifiantReferenceHorloge?: string;
  readonly identiteConfirmee?: boolean;
  readonly methodeVerification?: 'PHOTO' | 'MANUEL';
  /** Tentative d'un QR déjà consommé localement, jamais une acceptation. */
  readonly rejeuLocal?: boolean;
  readonly versionPhoto?: string;
}

export interface PassageLocalVerifie extends PassageLocal {
  readonly donneesSignees: DonneesCodeQr;
  readonly signatureBase64: string;
}

export interface EvenementPassageEnAttente extends PassageLocalVerifie {
  readonly identifiantEvenementLocal: string;
  readonly creeLe: string;
  readonly etatSynchronisation: 'EN_ATTENTE' | 'REJETE';
  /** Présent uniquement lorsqu'un refus métier a été confirmé par le serveur. */
  readonly motifRejetSynchronisation?: string;
}

export type MotifRefusLocal =
  | 'FORMAT_INVALIDE'
  | 'ECOLE_INCORRECTE'
  | 'CLE_PUBLIQUE_ABSENTE'
  | 'SIGNATURE_INVALIDE'
  | 'PAS_ENCORE_VALIDE'
  | 'EXPIRE'
  | 'BADGE_REVOQUE'
  | 'CODE_QR_DEJA_CONSOMME'

export type ResultatValidationLocale =
  | { readonly accepte: true; readonly evenement: EvenementPassageEnAttente }
  | { readonly accepte: false; readonly motif: MotifRefusLocal }

export interface DepotLocalAgent {
  obtenirClePublique(identifiantEcole: string): Promise<JsonWebKey | undefined>
  badgeEstRevoque(identifiantBadge: string): Promise<boolean>
  consommerCodeEtEnregistrerPassage(passage: PassageLocalVerifie): Promise<ResultatValidationLocale>
}
