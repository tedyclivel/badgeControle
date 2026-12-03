import { useState, useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lireDashboard, type Donnees } from "./depot";

const INTERVALLE_MS = 30_000;

export function useDashboard(db: SupabaseClient, ecole: string, surveillance = false) {
  const [resultat, setResultat] = useState<{ ecole: string; db: SupabaseClient; d: Donnees; actualise: string }>(),
    [erreur, setErreur] = useState(""),
    [essai, reessayer] = useState(0);
  useEffect(() => {
    let valide = true;
    let enCours = false;
    const charger = async () => {
      if (!valide || enCours) return;
      enCours = true;
      try {
        const d = await lireDashboard(db, ecole);
        if (valide) {
          setResultat({ ecole, db, d, actualise: new Date().toISOString() });
          setErreur("");
        }
      } catch {
        if (valide) setErreur("Le service est indisponible ou votre session a expiré. Vérifiez votre connexion, puis réessayez ou reconnectez-vous.");
      } finally {
        enCours = false;
      }
    };
    void charger();
    // Ne pas actualiser en arrière-plan les formulaires de gestion.
    const minuteur = surveillance ? window.setInterval(() => {
      if (document.visibilityState === "visible") void charger();
    }, INTERVALLE_MS) : undefined;
    const reprise = () => { if (document.visibilityState === "visible") void charger(); };
    if (surveillance) {
      window.addEventListener("online", reprise);
      document.addEventListener("visibilitychange", reprise);
    }
    return () => {
      valide = false;
      if (minuteur !== undefined) window.clearInterval(minuteur);
      if (surveillance) {
        window.removeEventListener("online", reprise);
        document.removeEventListener("visibilitychange", reprise);
      }
    };
  }, [db, ecole, essai, surveillance]);
  const courant = resultat?.ecole === ecole && resultat.db === db ? resultat : undefined;
  return { d: courant?.d, actualise: courant?.actualise, erreur, setErreur, essai, reessayer };
}
