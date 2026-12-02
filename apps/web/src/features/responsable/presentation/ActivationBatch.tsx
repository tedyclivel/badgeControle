import {useEffect,useRef,useState} from 'react'
import {Printer,Copy} from 'lucide-react'
import {RegistryTable} from './RegistryTable'
import {DetailDialog} from './DetailDialog'
import {printActivationSheets} from './printActivationSheets'
export type Activation={student_id:string;activation_pin:string;expires_at:string}
const formatPin=(pin:string)=>pin.match(/.{1,4}/g)?.join(' ')??pin
function Sheet({a,name}:{a:Activation;name:string}){
  return <article className="gestion-fiche"><h2>Badge de {name}</h2><p>Ouvrez Passage, choisissez l’espace Élève et saisissez ce PIN.</p><p>Code PIN</p><output className="gestion-pin">{formatPin(a.activation_pin)}</output><p>Valable jusqu’au {new Date(a.expires_at).toLocaleString('fr-FR')}</p><p>Ce PIN est personnel et utilisable une seule fois.</p></article>
}
export function ActivationBatch({items,name,onHide,onMessage}:{items:Activation[];name:(id:string)=>string;onHide:(id:string)=>void;onMessage:(message:string,error:boolean)=>void}){
  const [selected,setSelected]=useState<Activation|null>(null)
  const printSource=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(selected&&!items.some(a=>a.student_id===selected.student_id&&a.activation_pin===selected.activation_pin))setSelected(null)},[items,selected])
  function print(id?:string){
    const cards=Array.from(printSource.current?.querySelectorAll<HTMLElement>('[data-sheet]')??[]).filter(el=>!id||el.dataset.sheet===id).map(el=>el.querySelector<HTMLElement>('article')).filter((el):el is HTMLElement=>!!el)
    if(!printActivationSheets(cards))onMessage('Autorisez la fenêtre d’impression, puis réessayez.',true)
  }
  async function copy(a:Activation){try{await navigator.clipboard.writeText(formatPin(a.activation_pin));onMessage('PIN copié. Remettez-le uniquement à l’élève concerné.',false)}catch{onMessage('Copie impossible. Imprimez la fiche personnelle.',true)}}
  if(!items.length)return null
  return <section className="rd-activation-batch">
    <header><div><h2>{items.length} fiche(s) générée(s)</h2><p>Choisissez un élève pour voir sa fiche. Copiez ou imprimez les PIN avant de quitter cette page. Ils ne seront plus affichés après actualisation.</p></div><button type="button" onClick={()=>print()}><Printer size={17} aria-hidden="true"/> Imprimer toutes les fiches</button></header>
    <RegistryTable title="Fiches prêtes à remettre" columns={['Élève','Expiration','Actions']} rows={items.map(a=>({id:a.student_id,search:name(a.student_id),onOpen:()=>setSelected(a),cells:[name(a.student_id),new Date(a.expires_at).toLocaleString('fr-FR'),<button key="view" type="button" onClick={()=>setSelected(a)}>Voir la fiche</button>]}))}/>
    {selected&&<DetailDialog title={'Fiche de '+name(selected.student_id)} onClose={()=>setSelected(null)}><Sheet a={selected} name={name(selected.student_id)}/><div className="rd-batch-buttons"><button type="button" onClick={()=>void copy(selected)}><Copy size={16} aria-hidden="true"/> Copier le PIN</button><button type="button" onClick={()=>print(selected.student_id)}>Imprimer</button><button type="button" onClick={()=>{onHide(selected.student_id);setSelected(null)}}>Masquer la fiche</button></div></DetailDialog>}
    <div hidden ref={printSource}>{items.map(a=><div key={a.student_id} data-sheet={a.student_id}><Sheet a={a} name={name(a.student_id)}/></div>)}</div>
  </section>
}
