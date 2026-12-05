import {useRef} from 'react'
import {Printer,Copy} from 'lucide-react'
import {printActivationSheets} from './printActivationSheets'
export type Activation={student_id:string;badge_id:string;activation_pin:string;expires_at:string}
const formatPin=(pin:string)=>pin.match(/.{1,4}/g)?.join(' ')??pin
export function ActivationSheet({a,name}:{a:Activation;name:string}){
  return <article className="gestion-fiche"><h2>Badge de {name}</h2><p>Ouvrez Passage, choisissez l’espace Élève et saisissez ce PIN.</p><p>Code PIN</p><output className="gestion-pin">{formatPin(a.activation_pin)}</output><p>Valable jusqu’au {new Date(a.expires_at).toLocaleString('fr-FR')}</p><p>Ce PIN est personnel et utilisable une seule fois.</p></article>
}
export function ActivationTools({items,name,onMessage}:{items:Activation[];name:(id:string)=>string;onMessage:(message:string,error:boolean)=>void}){
  const printSource=useRef<HTMLDivElement>(null)
  if(!items.length)return null
  function print(){
    const cards=Array.from(printSource.current?.querySelectorAll<HTMLElement>('article')??[])
    if(!printActivationSheets(cards))onMessage('Autorisez la fenêtre d’impression, puis réessayez.',true)
  }
  return <section className="rd-activation-batch rd-card"><header><div><h2>{items.length} PIN disponible(s)</h2><p>Ouvrez un badge du registre pour copier son PIN. Imprimez les fiches avant de quitter cette page.</p></div><button type="button" onClick={print}><Printer size={17} aria-hidden="true"/> Imprimer toutes les fiches</button></header><div hidden ref={printSource}>{items.map(a=><ActivationSheet key={a.badge_id} a={a} name={name(a.student_id)}/>)}</div></section>
}
export function ActivationPin({item,name,onMessage}:{item:Activation;name:string;onMessage:(message:string,error:boolean)=>void}){
  const ref=useRef<HTMLDivElement>(null)
  async function copy(){try{await navigator.clipboard.writeText(formatPin(item.activation_pin));onMessage('PIN copié.',false)}catch{onMessage('Copie impossible. Imprimez la fiche.',true)}}
  return <div ref={ref}><ActivationSheet a={item} name={name}/><div className="rd-batch-buttons"><button type="button" onClick={()=>void copy()}><Copy size={16} aria-hidden="true"/> Copier le PIN</button><button type="button" onClick={()=>{const card=ref.current?.querySelector('article');if(!card||!printActivationSheets([card]))onMessage('Autorisez la fenêtre d’impression.',true)}}>Imprimer la fiche</button></div></div>
}
