import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {ChevronLeft,ChevronRight,Search,X,Inbox} from 'lucide-react'
import {useSearchParams} from 'react-router-dom'
import {DetailDialog} from './DetailDialog'

export type RegistryRow={id:string;search:string;cells:ReactNode[];onOpen?:()=>void;detailTitle?:string;detail?:ReactNode;selectable?:boolean}
export type SelectionAction={label:string;run:(ids:string[])=>void;disabled?:boolean}
export function RegistryTable({title,columns,rows,filters,selectionActions,selectionUniverse}:{title:string;columns:string[];rows:RegistryRow[];filters?:ReactNode;selectionActions?:SelectionAction[];selectionUniverse?:string[]}){
  const searchId=useId()
  const [params,setParams]=useSearchParams()
  const target=params.get('record')
  const handled=useRef<string|null>(null)
  const [selectedId,setSelected]=useState<string|null>(null)
  const selected=rows.find(r=>r.id===selectedId)
  function open(row:RegistryRow){if(row.onOpen)row.onOpen();else setSelected(row.id)}
  useEffect(()=>{if(!target){handled.current=null;return}if(handled.current===target)return;const row=rows.find(r=>r.id===target);if(!row)return;handled.current=target;if(row.onOpen)row.onOpen();else setSelected(row.id);const next=new URLSearchParams(params);next.delete('record');setParams(next,{replace:true})},[target,rows,params,setParams])
  const [query,setQuery]=useState(''),[page,setPage]=useState(0)
  const filtered=rows.filter(r=>r.search.toLocaleLowerCase('fr').includes(query.toLocaleLowerCase('fr')))
  const last=Math.max(0,Math.ceil(filtered.length/20)-1),current=Math.min(page,last)
  const [checked,setChecked]=useState<string[]>([])
  const allowed=new Set(selectionUniverse??rows.filter(r=>r.selectable!==false).map(r=>r.id))
  const selection=checked.filter(id=>allowed.has(id))
  const visible=filtered.slice(current*20,current*20+20).filter(r=>r.selectable!==false).map(r=>r.id)
  const matching=filtered.filter(r=>r.selectable!==false).map(r=>r.id)
  const all=visible.length>0&&visible.every(id=>selection.includes(id))
  const some=visible.some(id=>selection.includes(id))
  const headerCheck=useRef<HTMLInputElement>(null)
  useEffect(()=>{if(headerCheck.current)headerCheck.current.indeterminate=some&&!all},[some,all])
  function toggle(ids:string[],include:boolean){setChecked(previous=>include?[...new Set([...previous.filter(id=>allowed.has(id)),...ids])]:previous.filter(id=>!ids.includes(id)))}
  const first=filtered.length?current*20+1:0,end=Math.min((current+1)*20,filtered.length)
  function search(value:string){setQuery(value);setPage(0)}
  return <section className="rd-card rd-registry">
    <div className="rd-card-head"><div><h2>{title}</h2><p className="rd-registry-subtitle">Cliquez sur une ligne pour voir les détails.</p></div><span className="rd-registry-count" role="status">{filtered.length} résultat(s)</span></div>
    <div className="rd-registry-filters">
      <div className="rd-registry-search"><label htmlFor={searchId}>Rechercher</label><span className="rd-registry-search-field"><Search size={16} aria-hidden="true"/><input id={searchId} type="search" placeholder="Rechercher…" value={query} onChange={e=>search(e.target.value)}/>{query&&<button type="button" aria-label="Effacer la recherche" onClick={()=>search('')}><X size={14}/></button>}</span></div>
      {filters}
    </div>
    {selectionActions&&<div className="rd-selection-toolbar"><strong role="status">{selection.length} sélectionné(s){selection.length>100?' · Réduisez à 100 pour une action collective.':''}</strong><button type="button" disabled={!matching.length} onClick={()=>toggle(matching,true)}>Sélectionner les {matching.length} résultats</button><button type="button" disabled={!selection.length} onClick={()=>setChecked([])}>Tout désélectionner</button>{selectionActions.map(a=><button type="button" key={a.label} disabled={!selection.length||a.disabled} onClick={()=>a.run(selection)}>{a.label}</button>)}</div>}
    <div className="rd-table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table><thead><tr>{selectionActions&&<th scope="col"><input ref={headerCheck} type="checkbox" aria-label="Sélectionner cette page" checked={all} disabled={!visible.length} onChange={e=>toggle(visible,e.target.checked)}/></th>}{columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(r=><tr key={r.id} className="rd-clickable-row" onClick={e=>{if(!(e.target as HTMLElement).closest('button,a,input,select,textarea,summary,details'))open(r)}}>{selectionActions&&<td><input type="checkbox" aria-label={'Sélectionner '+(typeof r.cells[0]==='string'?r.cells[0]:r.id)} disabled={r.selectable===false} checked={selection.includes(r.id)} onChange={e=>toggle([r.id],e.target.checked)}/></td>}{r.cells.map((c,i)=><td key={i}>{i===0?<button type="button" className="rd-row-link" onClick={()=>open(r)}>{c}</button>:c}</td>)}</tr>)}</tbody></table>
    </div>
    {filtered.length===0&&<div className="rd-empty rd-registry-empty"><Inbox size={28} aria-hidden="true"/><p>Aucun résultat à afficher.</p><small>{query?'Essayez une autre recherche.':'Les enregistrements apparaîtront ici.'}</small></div>}
    <p className="rd-registry-scroll-note">Sur petit écran, faites défiler le tableau pour voir toutes les colonnes.</p><footer className="rd-pagination"><span className="rd-pagination-range">{first}–{end} sur {filtered.length}</span><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}><ChevronLeft size={15} aria-hidden="true"/>Précédent</button><span>Page {current+1} sur {last+1}</span><button type="button" disabled={current>=last} onClick={()=>setPage(current+1)}>Suivant<ChevronRight size={15} aria-hidden="true"/></button></footer>
    {selected&&<DetailDialog title={selected.detailTitle??String(selected.cells[0]??title)} onClose={()=>setSelected(null)}>{selected.detail??<dl className="rd-record-details">{columns.map((column,i)=>column==='Actions'?null:<div key={i}><dt>{column}</dt><dd>{selected.cells[i]}</dd></div>)}</dl>}</DetailDialog>}
  </section>
}
