import { lazy, Suspense, useEffect, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom'
import { EcranAgent } from './features/agent/AgentScreen.tsx'
import { Accueil, ParcoursAuth } from './features/auth/ParcoursAuth'
import './App.css'

const Responsable = lazy(() => import('./features/responsable/TableauDeBord'))
const Parent = lazy(() => import('./features/parent/EspaceParent'))

// En développement, les routes Supabase sont relayées par Vite : cela permet
// un test HTTPS depuis un téléphone via un tunnel sans exposer l'API locale.
const url = import.meta.env.DEV ? window.location.origin : import.meta.env.VITE_SUPABASE_URL
const cle = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const client = url && cle && !cle.startsWith('replace-') ? createClient(url, cle) : null

type Espace =
  | { readonly role: 'MANAGER'; readonly chemin: '/responsable'; readonly ecole: string; readonly nom: string }
  | { readonly role: 'AGENT'; readonly chemin: '/agent'; readonly schoolId: string; readonly nom: string }
  | { readonly role: 'PARENT'; readonly chemin: '/parent'; readonly nom: string }

async function chargerEspace(db: SupabaseClient, id: string): Promise<Espace> {
  const { data: profil, error } = await db.from('profiles').select('role, full_name, school_id')
    .eq('id', id).eq('active', true).single()
  if (error || !profil) throw new Error('Profil inaccessible')
  if (profil.role === 'MANAGER') return { role: 'MANAGER', chemin: '/responsable', ecole: String(profil.school_id), nom: String(profil.full_name) }
  if (profil.role === 'AGENT') return { role: 'AGENT', chemin: '/agent', schoolId: String(profil.school_id), nom: String(profil.full_name) }
  if (profil.role === 'PARENT') return { role: 'PARENT', chemin: '/parent', nom: String(profil.full_name) }
  throw new Error('Rôle inconnu')
}

function EspaceConnecte({ db, id }: { readonly db: SupabaseClient; readonly id: string }) {
  const [espace, setEspace] = useState<Espace | null>(null)
  const [erreur, setErreur] = useState('')
  const [essai, setEssai] = useState(0)
  const deconnecter = () => { void db.auth.signOut({ scope: 'local' }).then(({error})=>{if(error)setErreur('Déconnexion non confirmée. Réessayez avec une connexion active.')}) }
  useEffect(() => {
    let actif = true
    void chargerEspace(db, id).then((resultat) => { if (actif) setEspace(resultat) })
      .catch(() => { if (actif) setErreur('Impossible de charger votre espace.') })
    return () => { actif = false }
  }, [db, id, essai])
  if (erreur) return <section><p role="alert">{erreur}</p><button onClick={() => { setErreur(''); setEssai((valeur) => valeur + 1) }}>Réessayer</button><Link to='/inscription'>Créer un établissement</Link><Link to='/invitation'>Accepter une invitation</Link><button onClick={deconnecter}>Se déconnecter</button></section>
  if (!espace) return <p role="status">Chargement du profil…</p>
  if (espace.role === 'MANAGER') return <Routes>
    <Route path="/responsable" element={<Suspense fallback={<p>Chargement…</p>}><Responsable db={db} ecole={espace.ecole} nom={espace.nom} /></Suspense>} />
    <Route path="*" element={<Navigate to="/responsable" replace />} />
  </Routes>
  if (espace.role === 'AGENT') return <Routes>
    <Route path="/agent" element={<EcranAgent db={db} agent={{ id, full_name: espace.nom, school_id: espace.schoolId }} deconnecter={deconnecter} />} />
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
    void client.auth.getSession().then(({ data }) => setId(data.session?.user.id ?? null))
    const { data } = client.auth.onAuthStateChange((_, session) => setId(session?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])
  return <BrowserRouter>{!client ? <div className="public-page"><h1>Service indisponible</h1><p>Contactez votre établissement ou réessayez plus tard.</p></div> : id === undefined ? <p role="status">Ouverture de la session…</p> : <Routes>
    <Route path="/" element={<Accueil/>}/>
    <Route path="/connexion" element={id?<Navigate to="/espace" replace/>:<ParcoursAuth key="connexion" db={client} mode="connexion" connecte={false}/>}/>
    <Route path="/inscription" element={<ParcoursAuth key="inscription" db={client} mode="inscription" connecte={!!id}/>}/>
    <Route path="/invitation" element={<ParcoursAuth key="invitation" db={client} mode="invitation" connecte={!!id}/>}/>
    <Route path="/mot-de-passe-oublie" element={<ParcoursAuth key="oubli" db={client} mode="oubli" connecte={!!id}/>}/>
    <Route path="/nouveau-mot-de-passe" element={<ParcoursAuth key="nouveau" db={client} mode="nouveau" connecte={!!id}/>}/>
    <Route path="/badge/*" element={<div className="public-page"><h1>Mon badge</h1><p>Le service d’activation n’est pas encore disponible.</p><Link to="/">Retour à l’accueil</Link></div>}/>
    <Route path="*" element={id?<EspaceConnecte key={id} db={client} id={id}/>:<Navigate to="/connexion" replace/>}/>
  </Routes>}</BrowserRouter>
}
