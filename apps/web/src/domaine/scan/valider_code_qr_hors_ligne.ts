import {
  DUREE_CODE_QR_MS,
  importerClePublique,
  verifierSignatureCodeQr,
  type DonneesCodeQr,
} from '../../../../../supabase/functions/partage/cryptographie_qr.ts'
import type {
  CodeQrSigne,
  DepotLocalAgent,
  PassageLocal,
  ResultatValidationLocale,
  PassageLocalVerifie,
  MotifRefusLocal,
} from './types.ts'

function estDonneeCodeQrValide(donnees: unknown): donnees is DonneesCodeQr {
  if (!donnees || typeof donnees !== 'object') return false

  const valeur = donnees as Record<string, unknown>
  return valeur.version === 1
    && typeof valeur.identifiantCodeQr === 'string'
    && typeof valeur.identifiantBadge === 'string'
    && typeof valeur.identifiantEcole === 'string'
    && typeof valeur.numeroSequence === 'number' && Number.isSafeInteger(valeur.numeroSequence)
    && typeof valeur.valableDepuis === 'string'
    && typeof valeur.valableJusqua === 'string'
}

export async function verifierCodeQrSansConsommer(
  codeQr: CodeQrSigne,
  passage: PassageLocal,
  depot: DepotLocalAgent,
  maintenant = new Date(),
): Promise<{accepte:true;passage:PassageLocalVerifie}|{accepte:false;motif:MotifRefusLocal}> {
  if (!estDonneeCodeQrValide(codeQr.donnees) || typeof codeQr.signatureBase64 !== 'string') {
    return { accepte: false, motif: 'FORMAT_INVALIDE' }
  }

  const donnees = codeQr.donnees
  if (donnees.identifiantCodeQr !== passage.identifiantCodeQr
    || donnees.identifiantBadge !== passage.identifiantBadge
    || donnees.identifiantEcole !== passage.identifiantEcole) {
    return { accepte: false, motif: 'ECOLE_INCORRECTE' }
  }

  const clePubliqueJwk = await depot.obtenirClePublique(donnees.identifiantEcole)
  if (!clePubliqueJwk) return { accepte: false, motif: 'CLE_PUBLIQUE_ABSENTE' }

  try {
    const clePublique = await importerClePublique(clePubliqueJwk)
    const signatureValide = await verifierSignatureCodeQr(donnees, codeQr.signatureBase64, clePublique)
    if (!signatureValide) return { accepte: false, motif: 'SIGNATURE_INVALIDE' }
  } catch {
    return { accepte: false, motif: 'SIGNATURE_INVALIDE' }
  }

  const debut = Date.parse(donnees.valableDepuis)
  const fin = Date.parse(donnees.valableJusqua)
  if (!Number.isFinite(debut) || !Number.isFinite(fin) || fin - debut !== DUREE_CODE_QR_MS || qr.donnees.numeroSequence !== Math.floor(debut / DUREE_CODE_QR_MS) || !Number.isFinite(maintenant.getTime())) return { accepte: false, motif: 'FORMAT_INVALIDE' }
  if (maintenant.getTime() < debut) return { accepte: false, motif: 'PAS_ENCORE_VALIDE' }
  if (maintenant.getTime() >= fin) return { accepte: false, motif: 'EXPIRE' }

  if (await depot.badgeEstRevoque(donnees.identifiantBadge)) {
    return { accepte: false, motif: 'BADGE_REVOQUE' }
  }

  return {accepte:true,passage:{ ...passage, donneesSignees: donnees, signatureBase64: codeQr.signatureBase64 }}
}

export async function validerCodeQrHorsLigne(codeQr:CodeQrSigne,passage:PassageLocal,depot:DepotLocalAgent,maintenant=new Date()):Promise<ResultatValidationLocale>{
  const r=await verifierCodeQrSansConsommer(codeQr,passage,depot,maintenant);return r.accepte?depot.consommerCodeEtEnregistrerPassage(r.passage):r;
}
