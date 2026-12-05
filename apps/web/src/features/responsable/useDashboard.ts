import {useState,useEffect} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {lireDashboard,type Donnees} from './depot'
import {expirationLocale} from '../auth/sessionLocale'
import {estErreurReseau} from '../auth/accesLocal'
import {effacerCacheResponsable,lireDashboardLocal,memoriserDashboard} from './cacheLocal'

export function useDashboard(db:SupabaseClient,ecole:string,compte:string,horsLigne:boolean){
  const [snapshot,setSnapshot]=useState<{db:SupabaseClient;ecole:string;compte:string;data:Donnees;updatedAt:Date}>()
  const [erreur,setErreur]=useState(''),[essai,reessayer]=useState(0)
  const [refreshing,setRefreshing]=useState(true),[degrade,setDegrade]=useState(horsLigne)
  useEffect(()=>{
    let valide=true
    const expiration=()=>expirationLocale(compte)
    const local=async()=>{
      if(!valide)return
      setDegrade(true);setRefreshing(false)
      const cached=await lireDashboardLocal(compte,ecole,expiration())
      if(!valide)return
      if(cached){setSnapshot({db,ecole,compte,...cached});setErreur('')}
      else{setSnapshot(undefined);setErreur('Aucune donnée locale disponible ou session expirée. Connectez-vous pour charger le tableau de bord.')}
    }
    if(horsLigne||!navigator.onLine){void local();return()=>{valide=false}}
    setRefreshing(true)
    lireDashboard(db,ecole).then(data=>{
      if(valide){
        const updatedAt=new Date()
        setSnapshot({db,ecole,compte,data,updatedAt});setErreur('');setDegrade(false)
        void memoriserDashboard(compte,ecole,data,updatedAt,expiration(),()=>valide&&expiration()>Date.now()).catch(()=>{})
      }
    }).catch(error=>{
      if(!valide)return
      if(estErreurReseau(error)){void local();return}
      setSnapshot(undefined);void effacerCacheResponsable(compte).catch(()=>{})
      setErreur('Le service est indisponible ou votre session a expiré. Vérifiez votre connexion, puis réessayez ou reconnectez-vous.')
    }).finally(()=>{if(valide)setRefreshing(false)})
    return()=>{valide=false}
  },[db,ecole,compte,horsLigne,essai])
  const courant=snapshot?.db===db&&snapshot.ecole===ecole&&snapshot.compte===compte?snapshot:undefined
  const lectureSeule=horsLigne||degrade
  return {d:courant?.data,erreur,setErreur,essai,reessayer,updatedAt:courant?.updatedAt??null,refreshing,lectureSeule}
}
