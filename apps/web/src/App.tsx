import { lazy, Suspense, useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom'
import { EcranAgent } from './features/agent/AgentScreen.tsx'
import BadgeEleve from './features/eleve/BadgeEleve'
import { Accueil, ParcoursAuth } from './features/auth/ParcoursAuth'
import {agentLocalAutorise,adopterSession,compteLocalAutorise,deconnecterSession,expirationLocale,invaliderSession,sessionFermee,ouvrirSession,SESSION_EVENT} from './features/auth/sessionLocale'
import {effacerEspaceLocal,estErreurReseau,lireEspaceLocal,memoriserEspace,type Espace} from './features/auth/accesLocal'
import {effacerCacheResponsable} from './features/responsable/cacheLocal'
import './App.css'
import './features/auth/auth.css'

const Responsable = lazy(() => import('./features/responsable/TableauDeBord'))
const Parent = lazy(() => import('./features/parent/EspaceParent'))

// En développement, les routes Supabase sont relayées par Vite : cela permet
// un test HTTPS depuis un téléphone via un tunnel sans exposer l'API locale.
const url = (import.meta.env.DEV || import.meta.env.VITE_PASSAGE_SAME_ORIGIN==='1') ? window.location.origin : import.meta.env.VITE_SUPABASE_URL
const cle = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
// Capturer avant que Supabase ne nettoie le fragment du lien de confirmation.
const callbackParams = new URLSearchParams(window.location.hash.slice(1))
let callbackToken = ['signup','recovery','invite','email','magiclink','email_change'].includes(callbackParams.get('type') ?? '') ? callbackParams.get('access_token') : null
const configuredUrl = import.meta.env.VITE_SUPABASE_URL
const client = url && configuredUrl && cle && !cle.startsWith('replace-') ? createClient(url, cle, {auth:{storageKey:'passage-auth-v2:'+new URL(configuredUrl).origin}}) : null

async function chargerEspace(db: SupabaseClient, id: string): Promise<Espace | null> {
  const { data: profil, error } = await db.from('profiles').select('role, full_name, school_id')
    .eq('id', id).eq('active', true).maybeSingle()
  if (error) throw error
  if (!profil) return null
  if (profil.role === 'MANAGER') return { role: 'MANAGER', chemin: '/responsable', ecole: String(profil.school_id), nom: String(profil.full_name) }
  if (profil.role === 'AGENT') return { role: 'AGENT', chemin: '/agent', schoolId: String(profil.school_id), nom: String(profil.full_name) }
  if (profil.role === 'PARENT') return { role: 'PARENT', chemin: '/parent', nom: String(profil.full_name) }
  throw new Error('Rôle inconnu')
}

function EspaceConnecte({ db, id }: { readonly db: SupabaseClient; readonly id: string }) {
  const [espace, setEspace] = useState<Espace | null>(null)
  const [horsLigne,setHorsLigne]=useState(!navigator.onLine)
  const [erreur, setErreur] = useState('')
  const [essai, setEssai] = useState(0)
  const deconnecter = () => { void deconnecterSession(db) }
  useEffect(() => {
    let actif = true
    let generation = 0
    const local=()=>{
      if(!actif)return
      setHorsLigne(true)
      const s=agentLocalAutorise(true)
      const cached=lireEspaceLocal(id,expirationLocale(id))
      if(s?.agentId===id){setEspace({role:'AGENT',chemin:'/agent',schoolId:s.schoolId,nom:cached?.role==='AGENT'?cached.nom:''});setErreur('');return}
      if(cached&&cached.role!=='PARENT'){setEspace(cached);setErreur('');return}
      setEspace(null);setErreur('Une connexion est nécessaire pour ouvrir votre espace ou renouveler votre session.')
    }
    const charger=async()=>{
      const requete=++generation
      if(!navigator.onLine){local();return}
      try{
        const resultat=await chargerEspace(db,id)
        if(!actif||requete!==generation)return
        if(!resultat){effacerEspaceLocal();void effacerCacheResponsable(id).catch(()=>{})}
        else memoriserEspace(id,resultat,expirationLocale(id))
        setHorsLigne(false);setEspace(resultat);setErreur(resultat?'':'Ce compte ne dispose pas encore d’un espace accessible. Terminez votre inscription ou acceptez une invitation.')
      }catch(error){
        if(!actif||requete!==generation)return
        if(estErreurReseau(error)){local();return}
        effacerEspaceLocal();void effacerCacheResponsable(id).catch(()=>{})
        setEspace(null);setErreur('Impossible de charger votre espace. Reconnectez-vous si votre session a expiré.')
      }
    }
    void charger()
    const on=()=>void charger()
    window.addEventListener('online',on);window.addEventListener('offline',on)
    const t=setInterval(()=>{if(navigator.onLine)void charger();else local()},15000)
    return () => { actif = false;clearInterval(t);window.removeEventListener('online',on);window.removeEventListener('offline',on) }
  }, [db, id, essai])
  if (erreur) return <section className="public-page"><p role="alert">{erreur}</p><button onClick={() => { setErreur(''); setEssai((valeur) => valeur + 1) }}>Réessayer</button><Link to='/inscription'>Créer un établissement</Link><Link to='/invitation'>Accepter une invitation</Link><button onClick={deconnecter}>Se déconnecter</button></section>
  if (!espace) return <p role="status">Chargement du profil…</p>
  if (espace.role === 'MANAGER') return <Routes>
    <Route path="/responsable/*" element={<Suspense fallback={<p>Chargement…</p>}><Responsable db={db} compte={id} horsLigne={horsLigne} ecole={espace.ecole} nom={espace.nom} deconnecter={deconnecter} /></Suspense>} />
    <Route path="*" element={<Navigate to="/responsable" replace />} />
  </Routes>
  if (espace.role === 'AGENT') return <Routes>
    <Route path="/agent" element={<EcranAgent db={db} horsLigne={horsLigne} agent={{ id, full_name: espace.nom, school_id: espace.schoolId }} deconnecter={deconnecter} />} />
    <Route path="*" element={<Navigate to="/agent" replace />} />
  </Routes>
  return <Routes>
    <Route path="/parent" element={<Suspense fallback={<p>Chargement…</p>}><Parent db={db} nom={espace.nom} deconnecter={deconnecter} /></Suspense>} />
    <Route path="*" element={<Navigate to="/parent" replace />} />
  </Routes>
}

export default function App() {
  const [id, setId] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!client) return
    let alive=true
    const update=()=>{if(sessionFermee()){setId(null);return}const local=agentLocalAutorise();if(local){setId(local.agentId);return}if(!navigator.onLine){setId(compteLocalAutorise());return}void client.auth.getSession().then(({data,error})=>{if(!alive)return;if(sessionFermee()){setId(null);return}if(data.session){adopterSession(data.session);setId(data.session.user.id)}else if(error&&estErreurReseau(error))setId(agentLocalAutorise(true)?.agentId??compteLocalAutorise());else setId(agentLocalAutorise()?.agentId??null)}).catch(error=>{if(alive)setId(estErreurReseau(error)?agentLocalAutorise(true)?.agentId??compteLocalAutorise():null)})}
    update()
    const { data } = client.auth.onAuthStateChange((event, session) => {if(event==='SIGNED_OUT'){invaliderSession();setId(null);return}if(session&&callbackToken&&session.access_token===callbackToken){callbackToken=null;ouvrirSession(session);setId(session.user.id);return}if(sessionFermee()){setId(null);return}if(session){adopterSession(session);setId(session.user.id)}else setId(agentLocalAutorise()?.agentId??(!navigator.onLine?compteLocalAutorise():null))})
    window.addEventListener(SESSION_EVENT,update);window.addEventListener('storage',update);window.addEventListener('online',update)
    return () => {alive=false;data.subscription.unsubscribe();window.removeEventListener(SESSION_EVENT,update);window.removeEventListener('storage',update);window.removeEventListener('online',update)}
  }, [])
  return <BrowserRouter>{!client ? <div className="public-page"><h1>Service indisponible</h1><p>Contactez votre établissement ou réessayez plus tard.</p></div> : <Routes>
    <Route path="/" element={<Accueil/>}/>
    <Route path="/connexion" element={id===undefined?<p role="status">Ouverture de la session…</p>:id?<Navigate to="/espace" replace/>:<ParcoursAuth key="connexion" db={client} mode="connexion" connecte={false}/>}/>
    <Route path="/inscription" element={<ParcoursAuth key="inscription" db={client} mode="inscription" connecte={!!id}/>}/>
    <Route path="/invitation" element={<ParcoursAuth key="invitation" db={client} mode="invitation" connecte={!!id}/>}/>
    <Route path="/mot-de-passe-oublie" element={<ParcoursAuth key="oubli" db={client} mode="oubli" connecte={!!id}/>}/>
    <Route path="/nouveau-mot-de-passe" element={<ParcoursAuth key="nouveau" db={client} mode="nouveau" connecte={!!id}/>}/>
    <Route path="/badge/*" element={<BadgeEleve db={client}/>}/>
    <Route path="*" element={id===undefined?<p role="status">Ouverture de la session…</p>:id?<EspaceConnecte key={id} db={client} id={id}/>:<Navigate to="/connexion" replace/>}/>
  </Routes>}</BrowserRouter>
}
