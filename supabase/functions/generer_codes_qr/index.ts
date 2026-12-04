import { verifierSession } from '../partage/session.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { genererCodesQr } from '../partage/generer_codes.ts';

const quantiteMaximum = 360;
const entetesCors = {
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-origin': '*',
};

function reponseJson(corps: unknown, statut = 200): Response {
  return Response.json(corps, {
    status: statut,
    headers: entetesCors,
  });
}

function lireVariableObligatoire(nom: string): string {
  const valeur = Deno.env.get(nom);
  if (!valeur) throw new Error(`Variable d'environnement manquante : ${nom}`);
  return valeur;
}

function extraireJeton(autorisation: string | null): string | null {
  if (!autorisation?.startsWith('Bearer ')) return null;
  return autorisation.slice('Bearer '.length);
}

Deno.serve(async (requete) => {
  if (requete.method === 'OPTIONS') return new Response(null, { headers: entetesCors });
  if (requete.method !== 'POST') return reponseJson({ erreur: 'Méthode non autorisée' }, 405);

  try {
    const urlSupabase = lireVariableObligatoire('SUPABASE_URL');
    const clePubliqueSupabase = lireVariableObligatoire('SUPABASE_ANON_KEY');
    const cleServiceSupabase = lireVariableObligatoire('SUPABASE_SERVICE_ROLE_KEY');
    const valeurClePrivee = lireVariableObligatoire('CLE_PRIVEE_QR_JWK');
    const jeton = extraireJeton(requete.headers.get('authorization'));
    if (!jeton) return reponseJson({ erreur: 'Jeton d authentification manquant' }, 401);

    const clientAuthentification = createClient(urlSupabase, clePubliqueSupabase);
    const { data: donneesUtilisateur, error: erreurUtilisateur } = await clientAuthentification.auth.getUser(jeton);
    if (erreurUtilisateur || !donneesUtilisateur.user) return reponseJson({ erreur: 'Jeton invalide' }, 401);
    if (!await verifierSession(urlSupabase, clePubliqueSupabase, jeton)) return reponseJson({ erreur: 'Session expirée' }, 401);

    const clientServeur = createClient(urlSupabase, cleServiceSupabase);
    let raw: unknown;
    try { raw = await requete.json(); } catch { return reponseJson({ erreur: 'JSON invalide' }, 400); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return reponseJson({ erreur: 'Format invalide' }, 400);
    const demande = raw as { identifiantBadge?: unknown; quantite?: unknown };
    if (typeof demande.identifiantBadge !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(demande.identifiantBadge)) {
      return reponseJson({ erreur: 'identifiantBadge est obligatoire' }, 400);
    }

    const quantite = demande.quantite === undefined ? 12 : demande.quantite;
    if (typeof quantite !== 'number' || !Number.isInteger(quantite) || quantite < 1 || quantite > quantiteMaximum) {
      return reponseJson({ erreur: `quantite doit être un entier entre 1 et ${quantiteMaximum}` }, 400);
    }

    const { data: profil, error: erreurProfil } = await clientServeur
      .from('profiles')
      .select('school_id, role, active')
      .eq('id', donneesUtilisateur.user.id)
      .maybeSingle();
    if (erreurProfil || !profil || !profil.active || profil.role !== 'MANAGER') {
      return reponseJson({ erreur: 'Action réservée au responsable actif' }, 403);
    }

    const { data: badge, error: erreurBadge } = await clientServeur
      .from('badges')
      .select('id, school_id')
      .eq('id', demande.identifiantBadge)
      .eq('school_id', profil.school_id)
      .eq('status', 'ACTIVE')
      .maybeSingle();
    if (erreurBadge) throw erreurBadge;
    if (!badge) {
      return reponseJson({ erreur: 'Badge actif introuvable dans votre établissement' }, 404);
    }

    const clePriveeJwk = JSON.parse(valeurClePrivee) as JsonWebKey;
    return reponseJson(await genererCodesQr(clientServeur,badge,quantite,clePriveeJwk));
  } catch (erreur) {
    console.error('Erreur de génération des codes QR', erreur instanceof Error ? erreur.name : 'Erreur inconnue');
    return reponseJson({ erreur: 'Impossible de générer les codes QR' }, 500);
  }
});
