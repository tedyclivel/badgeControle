import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { extraireClePublique,importerClePrivee,signerDonneesCodeQr,type DonneesCodeQr } from './cryptographie_qr.ts';
const dureeCodeQrMillisecondes=5*60*1000;
const etatsQr=new Map([['PREPARED','PREPARE'],['CONSUMED','CONSOMME'],['CANCELLED','ANNULE']]);
export async function genererCodesQr(clientServeur:SupabaseClient,badge:{id:string;school_id:string},quantite:number,clePriveeJwk:JsonWebKey){
    const clePrivee = await importerClePrivee(clePriveeJwk);
    const debutPremierCode = Math.floor(Date.now() / dureeCodeQrMillisecondes) * dureeCodeQrMillisecondes;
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

    const { error: erreurInsertion } = await clientServeur
      .from('qr_codes')
      .upsert(codes, { onConflict: 'badge_id,sequence_number', ignoreDuplicates: true });
    if (erreurInsertion) throw erreurInsertion;

    const numerosSequences = codes.map((code) => code.sequence_number);
    const { data: codesEnregistres, error: erreurLecture } = await clientServeur
      .from('qr_codes')
      .select('id, donnees_signees:signed_payload, signature_base64, valable_depuis:valid_from, valable_jusqu_a:valid_until, status')
      .eq('badge_id', badge.id)
      .in('sequence_number', numerosSequences)
      .order('sequence_number');
    if (erreurLecture) throw erreurLecture;

    return {
      algorithme: 'ECDSA P-256 SHA-256',
      clePublique: extraireClePublique(clePriveeJwk),
      codes: codesEnregistres.map(({ status, ...code }) => ({
        ...code,
        etat: etatsQr.get(status),
      })),
    };
}
