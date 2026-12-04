import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { DUREE_CODE_QR_MS,extraireClePublique,importerClePrivee,signerDonneesCodeQr,type DonneesCodeQr } from './cryptographie_qr.ts';
const etatsQr=new Map([['PREPARED','PREPARE'],['CONSUMED','CONSOMME'],['CANCELLED','ANNULE']]);
export async function genererCodesQr(clientServeur:SupabaseClient,badge:{id:string;school_id:string},quantite:number,clePriveeJwk:JsonWebKey,tokenEleve?:string){
    const clePrivee = await importerClePrivee(clePriveeJwk);
    const debutPremierCode = Math.floor(Date.now() / DUREE_CODE_QR_MS) * dureeCodeQrMillisecondes;
    const codes = await Promise.all(Array.from({ length: quantite }, async (_, index) => {
      const debut = new Date(debutPremierCode + index * dureeCodeQrMillisecondes);
      const fin = new Date(debut.getTime() + dureeCodeQrMillisecondes);
      const donnees: DonneesCodeQr = {
        version: 1,
        identifiantCodeQr: crypto.randomUUID(),
        identifiantBadge: badge.id,
        identifiantEcole: badge.school_id,
        numeroSequence: Math.floor(debut.getTime() / dureeCodeQrMillisecondes),
        valableDepuis: debut.toISOString(),
        valableJusqua: fin.toISOString(),
      };

      return {
        id: donnees.identifiantCodeQr,
        school_id: badge.school_id,
        badge_id: badge.id,
        sequence_number: donnees.numeroSequence,
        signed_payload: donnees,
        signature_base64: await signerDonneesCodeQr(donnees, clePrivee),
        valid_from: donnees.valableDepuis,
        valid_until: donnees.valableJusqua,
      };
    }));

    // Réévaluer l'accès élève sous verrou lors de l'insertion ET lecture du lot.
    const {data,error}=await clientServeur.rpc('enregistrer_lot_qr',{
      p_badge:badge.id,p_school:badge.school_id,p_codes:codes,p_token:tokenEleve??null
    });
    if(error)throw error;
    if(!Array.isArray(data)||data.length!==quantite)throw Error('Lot QR incomplet');
    const codesEnregistres=data as Array<{id:string;donnees_signees:DonneesCodeQr;signature_base64:string;valable_depuis:string;valable_jusqu_a:string;status:string}>;

    return {
      algorithme: 'ECDSA P-256 SHA-256',
      heureServeur: new Date().toISOString(),
      clePublique: extraireClePublique(clePriveeJwk),
      codes: codesEnregistres.map(({ status, ...code }) => ({
        ...code,
        etat: etatsQr.get(status),
      })),
    };
}
