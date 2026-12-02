import {useState,useEffect} from 'react'
import type {SupabaseClient} from '@supabase/supabase-js'
import {lireDashboard,type Donnees} from './depot'

export function useDashboard(db:SupabaseClient,ecole:string){
  const [d,setD]=useState<Donnees>(),[erreur,setErreur]=useState(''),[essai,reessayer]=useState(0)
  const [updatedAt,setUpdatedAt]=useState<Date|null>(null),[refreshing,setRefreshing]=useState(true)
  useEffect(()=>{
    let valide=true
    setRefreshing(true)
    lireDashboard(db,ecole).then(x=>{
      if(valide){setD(x);setErreur('');setUpdatedAt(new Date())}
    }).catch(()=>{
      if(valide)setErreur('Le service est indisponible ou votre session a expiré. Vérifiez votre connexion, puis réessayez ou reconnectez-vous.')
    }).finally(()=>{if(valide)setRefreshing(false)})
    return()=>{valide=false}
  },[db,ecole,essai])
  return {d,erreur,setErreur,essai,reessayer,updatedAt,refreshing}
}
