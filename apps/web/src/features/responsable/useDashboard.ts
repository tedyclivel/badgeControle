import {useState,useEffect,useRef} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {lireDashboard,type Donnees} from './depot'
import {expirationLocale} from '../auth/sessionLocale'
import {estErreurReseau} from '../auth/accesLocal'
import {effacerCacheResponsable,lireDashboardLocal,memoriserDashboard} from './cacheLocal'

export function useDashboard(db:SupabaseClient,ecole:string,compte:string,horsLigne:boolean){
  const [snapshot,setSnapshot]=useState<{db:SupabaseClient;ecole:string;compte:string;data:Donnees;updatedAt:Date}>()
  const dernier=useRef(snapshot)
  const [erreur,setErreur]=useState(''),[essai,reessayer]=useState(0)
  const [refreshing,setRefreshing]=useState(true),[degrade,setDegrade]=useState(horsLigne)
  useEffect(()=>{
    let valide=true
    const expiration=()=>expirationLocale(compte)
    const local=async()=>{
      if(!valide)return
      setDegrade(true);setRefreshing(false)
      const memory=dernier.current
      const now=Date.now()
      const cached=memory?.db===db&&memory.ecole===ecole&&memory.compte===compte&&now<Math.min(expiration(),memory.updatedAt.getTime()+900000)&&now>=memory.updatedAt.getTime()?memory:await lireDashboardLocal(compte,ecole,expiration())
      if(!valide)return
      if(cached){setSnapshot({db,ecole,compte,...cached});setErreur('')}
      else{setSnapshot(undefined);setErreur('Aucune donnée locale disponible ou session expirée. Connectez-vous pour charger le tableau de bord.')}
    }
    if(horsLigne||!navigator.onLine){void local();return()=>{valide=false}}
    setRefreshing(true)
    lireDashboard(db,ecole).then(data=>{
      if(valide){
        const updatedAt=new Date()
        const next={db,ecole,compte,data,updatedAt};dernier.current=next;setSnapshot(next);setErreur('');setDegrade(false)
        void memoriserDashboard(compte,ecole,data,updatedAt,expiration(),()=>valide&&expiration()>Date.now()).catch(()=>{})
      }
    }).catch(error=>{
      if(!valide)return
      if(estErreurReseau(error)){void local();return}
      dernier.current=undefined;setSnapshot(undefined);void effacerCacheResponsable(compte).catch(()=>{})
      setErreur('Le service est indisponible ou votre session a expiré. Vérifiez votre connexion, puis réessayez ou reconnectez-vous.')
    }).finally(()=>{if(valide)setRefreshing(false)})
    return()=>{valide=false}
  },[db,ecole,compte,horsLigne,essai])
  const courant=snapshot?.db===db&&snapshot.ecole===ecole&&snapshot.compte===compte?snapshot:undefined
  const lectureSeule=horsLigne||degrade
  useEffect(()=>{if(!lectureSeule)return;const verifier=()=>{const s=dernier.current??courant;if(s&&Date.now()>=Math.min(expirationLocale(compte),s.updatedAt.getTime()+900000)){dernier.current=undefined;setSnapshot(undefined);setErreur('Les données locales ont expiré. Reconnectez-vous.')}};const t=setInterval(verifier,1000);return()=>clearInterval(t)},[lectureSeule,courant,compte])
  return {d:courant?.data,erreur,setErreur,essai,reessayer,updatedAt:courant?.updatedAt??null,refreshing,lectureSeule}
}
