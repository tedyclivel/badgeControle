import {useState,type ReactNode} from 'react'

export type RegistryRow={id:string;search:string;cells:ReactNode[]}
export function RegistryTable({title,columns,rows,filters}:{title:string;columns:string[];rows:RegistryRow[];filters?:ReactNode}){
  const [query,setQuery]=useState(''),[page,setPage]=useState(0)
  const filtered=rows.filter(r=>r.search.toLocaleLowerCase('fr').includes(query.toLocaleLowerCase('fr')))
  const last=Math.max(0,Math.ceil(filtered.length/20)-1),current=Math.min(page,last)
  return <section className="rd-card rd-registry"><div className="rd-card-head"><h2>{title}</h2><span>{filtered.length} résultat(s)</span></div><div className="rd-registry-filters"><label>Rechercher<input type="search" placeholder="Nom, classe…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>{filters}</div><div className="rd-table-scroll" tabIndex={0} role="region" aria-label={title}><table><thead><tr>{columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(r=><tr key={r.id}>{r.cells.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table></div>{filtered.length===0&&<p className="rd-empty">Aucun résultat à afficher.</p>}<footer className="rd-pagination"><button disabled={current===0} onClick={()=>setPage(current-1)}>Précédent</button><span>Page {current+1} sur {last+1}</span><button disabled={current>=last} onClick={()=>setPage(current+1)}>Suivant</button></footer></section>
}
