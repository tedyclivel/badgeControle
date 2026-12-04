import { DUREE_CODE_QR_MS,type DonneesCodeQr } from '../partage/cryptographie_qr.ts';

export interface EvenementSynchronisation {
  readonly identifiantEvenementLocal: string;
  readonly identifiantCodeQr: string;
  readonly identifiantBadge: string;
  readonly identifiantEcole: string;
  readonly identifiantAppareil: string;
  readonly identifiantPointControle: string;
  readonly heureLocale: string;
  readonly decalageHorlogeSecondes?: number | null;
  readonly identifiantReferenceHorloge?: string | null;
  readonly identiteConfirmee?: boolean | null;
  readonly rejeuLocal?: boolean;
  readonly versionPhoto?: string | null;
  readonly methodeVerification?: 'PHOTO' | 'MANUEL';
  readonly donneesSignees: DonneesCodeQr;
  readonly signatureBase64: string;
}

function objet(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uuid(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function instant(v: unknown): v is string {
  return typeof v === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)
    && Number.isFinite(Date.parse(v));
}

export function donneesQrValides(v: unknown): v is DonneesCodeQr {
  return objet(v) && Object.keys(v).length === 7 && v.version === 1
    && uuid(v.identifiantCodeQr) && uuid(v.identifiantBadge) && uuid(v.identifiantEcole)
    && typeof v.numeroSequence === 'number' && Number.isSafeInteger(v.numeroSequence)
    && v.numeroSequence > 0 && v.numeroSequence <= 2147483647
    && instant(v.valableDepuis) && instant(v.valableJusqua)
    && Date.parse(v.valableJusqua) > Date.parse(v.valableDepuis)
    && Date.parse(v.valableJusqua) - Date.parse(v.valableDepuis) === DUREE_CODE_QR_MS
    && v.numeroSequence === Math.floor(Date.parse(v.valableDepuis) / DUREE_CODE_QR_MS);
}

// PostgreSQL jsonb ne conserve pas l'ordre des propriétés JSON.
export function memesDonneesQr(a: unknown, b: DonneesCodeQr): boolean {
  return donneesQrValides(a) && a.version === b.version
    && a.identifiantCodeQr === b.identifiantCodeQr
    && a.identifiantBadge === b.identifiantBadge
    && a.identifiantEcole === b.identifiantEcole
    && a.numeroSequence === b.numeroSequence
    && a.valableDepuis === b.valableDepuis
    && a.valableJusqua === b.valableJusqua;
}

export function lireLot(v: unknown): unknown[] | null {
  return objet(v) && Array.isArray(v.evenements) && v.evenements.length >= 1
    && v.evenements.length <= 100 ? v.evenements : null;
}

export function identifiantEvenement(v: unknown): string | null {
  return objet(v) && uuid(v.identifiantEvenementLocal) ? v.identifiantEvenementLocal : null;
}

export function evenementEstCoherent(v: unknown): v is EvenementSynchronisation {
  if (!objet(v) || !donneesQrValides(v.donneesSignees)) return false;
  const decalage = v.decalageHorlogeSecondes;
  return uuid(v.identifiantEvenementLocal) && uuid(v.identifiantCodeQr)
    && uuid(v.identifiantBadge) && uuid(v.identifiantEcole)
    && uuid(v.identifiantAppareil) && uuid(v.identifiantPointControle)
    && v.donneesSignees.identifiantCodeQr === v.identifiantCodeQr
    && v.donneesSignees.identifiantBadge === v.identifiantBadge
    && v.donneesSignees.identifiantEcole === v.identifiantEcole
    && typeof v.signatureBase64 === 'string' && /^[A-Za-z0-9_-]{86}$/.test(v.signatureBase64)
    && instant(v.heureLocale)
    && (v.rejeuLocal === undefined || typeof v.rejeuLocal === 'boolean')
    && (v.rejeuLocal !== true || (v.identiteConfirmee == null && v.versionPhoto == null && v.methodeVerification == null))
    && (v.identiteConfirmee == null || typeof v.identiteConfirmee === 'boolean')
    && (v.versionPhoto == null || uuid(v.versionPhoto))
    && (v.rejeuLocal === true || (v.methodeVerification === 'PHOTO' && uuid(v.versionPhoto)) || (v.methodeVerification === 'MANUEL' && v.versionPhoto == null))
    && (v.identifiantReferenceHorloge == null || uuid(v.identifiantReferenceHorloge))
    && (decalage == null || (typeof decalage === 'number' && Number.isInteger(decalage)
      && Math.abs(decalage) <= 86400));
}
