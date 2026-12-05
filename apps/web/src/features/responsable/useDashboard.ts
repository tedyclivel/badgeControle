import {useState,useEffect} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {lireDashboard,type Donnees} from './depot'

export function useDashboard(db:SupabaseClient,ecole:string){
  const [snapshot,setSnapshot]=useState<{db:SupabaseClient;ecole:string;data:Donnees;updatedAt:Date}>()
  const [erreur,setErreur]=useState(''),[essai,reessayer]=useState(0)
  const [refreshing,setRefreshing]=useState(true)
  useEffect(()=>{
    let valide=true
    setRefreshing(true)
    lireDashboard(db,ecole).then(data=>{
      if(valide){setSnapshot({db,ecole,data,updatedAt:new Date()});setErreur('')}
    }).catch(()=>{
      if(valide)setErreur('Le service est indisponible ou votre session a expiré. Vérifiez votre connexion, puis réessayez ou reconnectez-vous.')
    }).finally(()=>{if(valide)setRefreshing(false)})
    return()=>{valide=false}
  },[db,ecole,essai])
  // Ne jamais afficher un instantané appartenant à un autre établissement ou client.
  const courant=snapshot?.db===db&&snapshot.ecole===ecole?snapshot:undefined
  return {d:courant?.data,erreur,setErreur,essai,reessayer,updatedAt:courant?.updatedAt??null,refreshing}
}
