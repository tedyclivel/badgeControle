import { verifierSession } from '../partage/session.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  extraireClePublique,
  importerClePublique,
  verifierSignatureCodeQr,
} from '../partage/cryptographie_qr.ts';

import { evenementEstCoherent, identifiantEvenement, lireLot, memesDonneesQr } from './validation.ts';

const entetesCors = {
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-origin': '*',
};

function reponseJson(corps: unknown, statut = 200): Response {
  return Response.json(corps, { status: statut, headers: entetesCors });
}

function lireVariableObligatoire(nom: string): string {
  const valeur = Deno.env.get(nom);
  if (!valeur) throw new Error(`Variable d'environnement manquante : ${nom}`);
  return valeur;
}

function extraireJeton(autorisation: string | null): string | null {
  return autorisation?.startsWith('Bearer ') ? autorisation.slice(7) : null;
}

Deno.serve(async (requete) => {
  if (requete.method === 'OPTIONS') return new Response(null, { headers: entetesCors });
  if (requete.method !== 'POST') return reponseJson({ erreur: 'Méthode non autorisée' }, 405);

  try {
    const urlSupabase = lireVariableObligatoire('SUPABASE_URL');
    const clePubliqueSupabase = lireVariableObligatoire('SUPABASE_ANON_KEY');
    const cleServiceSupabase = lireVariableObligatoire('SUPABASE_SERVICE_ROLE_KEY');
    const clePriveeJwk = JSON.parse(lireVariableObligatoire('CLE_PRIVEE_QR_JWK')) as JsonWebKey;
    const jeton = extraireJeton(requete.headers.get('authorization'));
    if (!jeton) return reponseJson({ erreur: 'Jeton d authentification manquant' }, 401);

    const clientAuthentification = createClient(urlSupabase, clePubliqueSupabase);
    const { data: donneesUtilisateur, error: erreurUtilisateur } = await clientAuthentification.auth.getUser(jeton);
    if (erreurUtilisateur || !donneesUtilisateur.user) return reponseJson({ erreur: 'Jeton invalide' }, 401);
    if (!await verifierSession(urlSupabase, clePubliqueSupabase, jeton)) return reponseJson({ erreur: 'Session expirée' }, 401);

    let demande: unknown;
    try { demande = await requete.json(); } catch { return reponseJson({ erreur: 'JSON invalide' }, 400); }
    const evenements = lireLot(demande);
    if (!evenements) {
      return reponseJson({ erreur: 'evenements doit contenir entre 1 et 100 éléments' }, 400);
    }

    const clientServeur = createClient(urlSupabase, cleServiceSupabase);
    const { data: profil, error: erreurProfil } = await clientServeur
      .from('profiles')
      .select('school_id, role, active')
      .eq('id', donneesUtilisateur.user.id)
      .maybeSingle();
    if (erreurProfil) return reponseJson({ erreur: 'Service temporairement indisponible' }, 503);
    if (!profil || !profil.active || profil.role !== 'AGENT') {
      return reponseJson({ erreur: 'Action réservée à un agent actif' }, 403);
    }

    const clePublique = await importerClePublique(extraireClePublique(clePriveeJwk));
    const resultats = [];
    const aReessayer=new Set<string>();

    for (const valeur of evenements) {
      if (!evenementEstCoherent(valeur)) {
        resultats.push({ identifiantEvenementLocal: identifiantEvenement(valeur), resultat: 'FORMAT_INVALIDE' });
        continue;
      }
      const evenement = valeur;

      const signatureValide = await verifierSignatureCodeQr(evenement.donneesSignees, evenement.signatureBase64, clePublique);
      if (!signatureValide) {
        resultats.push({ identifiantEvenementLocal: evenement.identifiantEvenementLocal, resultat: 'SIGNATURE_INVALIDE' });
        continue;
      }

      const { data: codeEnregistre, error: erreurCode } = await clientServeur
        .from('qr_codes')
        .select('id, school_id, badge_id, signed_payload, signature_base64')
        .eq('id', evenement.identifiantCodeQr)
        .maybeSingle();
      if (erreurCode) {
        aReessayer.add(evenement.identifiantCodeQr);
        resultats.push({ identifiantEvenementLocal: evenement.identifiantEvenementLocal, resultat: 'ERREUR_SERVEUR' });
        continue;
      }
      if (!codeEnregistre
        || codeEnregistre.school_id !== profil.school_id
        || codeEnregistre.badge_id !== evenement.identifiantBadge
        || codeEnregistre.signature_base64 !== evenement.signatureBase64
        || !memesDonneesQr(codeEnregistre.signed_payload, evenement.donneesSignees)) {
        resultats.push({ identifiantEvenementLocal: evenement.identifiantEvenementLocal, resultat: 'CODE_INCOHERENT' });
        continue;
      }

      if(evenement.rejeuLocal&&aReessayer.has(evenement.identifiantCodeQr)){
        resultats.push({identifiantEvenementLocal:evenement.identifiantEvenementLocal,resultat:'ERREUR_SERVEUR'});
        continue;
      }
      const args = {
        p_local_event_id: evenement.identifiantEvenementLocal,
        p_qr_code_id: evenement.identifiantCodeQr,
        p_device_id: evenement.identifiantAppareil,
        p_checkpoint_id: evenement.identifiantPointControle,
        p_agent_id: donneesUtilisateur.user.id,
        p_local_time: evenement.heureLocale,
        p_clock_offset_seconds: evenement.decalageHorlogeSecondes ?? null,
        p_reference_id: evenement.identifiantReferenceHorloge ?? null,
      };
      const { data: resultat, error: erreurSynchronisation } = evenement.rejeuLocal
        ? await clientServeur.rpc('synchroniser_rejeu_local',args)
        : await clientServeur.rpc('synchroniser_passage_visuel',{...args,p_confirmed:evenement.identiteConfirmee??null,p_verification_method:evenement.methodeVerification??null,p_photo_version:evenement.versionPhoto??null});
      if(erreurSynchronisation||resultat==='ERREUR_SERVEUR')aReessayer.add(evenement.identifiantCodeQr);
      resultats.push({
        identifiantEvenementLocal: evenement.identifiantEvenementLocal,
        resultat: erreurSynchronisation ? 'ERREUR_SERVEUR' : resultat,
      });
    }

    return reponseJson({ resultats });
  } catch (erreur) {
    console.error('Erreur de synchronisation des passages', erreur instanceof Error ? erreur.name : 'Erreur inconnue');
    return reponseJson({ erreur: 'Impossible de synchroniser les passages' }, 500);
  }
});
