import {useRef,useState} from 'react'
import {QRCodeSVG} from 'qrcode.react'
import {Printer,Copy} from 'lucide-react'
import {RegistryTable} from './RegistryTable'
import {DetailDialog} from './DetailDialog'
import {printActivationSheets} from './printActivationSheets'
export type Activation={student_id:string;activation_token:string;activation_pin:string;expires_at:string}
function link(a:Activation){return new URL('/badge#activation='+a.activation_token,window.location.origin).href}
function Sheet({a,name}:{a:Activation;name:string}){
  return <article className="gestion-fiche"><h2>Badge de {name}</h2><p>Ouvrez le lien personnel ou scannez ce QR, puis saisissez votre PIN.</p><div className="gestion-activation-qr"><QRCodeSVG title="Lien personnel d’activation" value={link(a)} size={176}/></div><p>PIN à 4 chiffres</p><output className="gestion-pin">{a.activation_pin}</output><p>Valable jusqu’au {new Date(a.expires_at).toLocaleString('fr-FR')}</p><p>Si le lien ne fonctionne pas, utilisez le code secret :</p><code>{a.activation_token}</code></article>
}
export function ActivationBatch({items,name,onHide,onMessage}:{items:Activation[];name:(id:string)=>string;onHide:(id:string)=>void;onMessage:(message:string,error:boolean)=>void}){
  const [selected,setSelected]=useState<Activation|null>(null)
  const printSource=useRef<HTMLDivElement>(null)
  function print(id?:string){
    const cards=Array.from(printSource.current?.querySelectorAll<HTMLElement>('[data-sheet]')??[]).filter(el=>!id||el.dataset.sheet===id).map(el=>el.querySelector<HTMLElement>('article')).filter((el):el is HTMLElement=>!!el)
    if(!printActivationSheets(cards))onMessage('Autorisez la fenêtre d’impression, puis réessayez.',true)
  }
  async function copy(a:Activation){try{await navigator.clipboard.writeText(link(a));onMessage('Lien personnel copié. Remettez le PIN à l’élève séparément.',false)}catch{onMessage('Copie impossible. Imprimez la fiche personnelle.',true)}}
  if(!items.length)return null
  return <section className="rd-activation-batch">
    <header><div><h2>{items.length} fiche(s) générée(s)</h2><p>Choisissez un élève pour voir sa fiche. Ne partagez ces accès qu’avec les élèves concernés.</p></div><button type="button" onClick={()=>print()}><Printer size={17} aria-hidden="true"/> Imprimer toutes les fiches</button></header>
    <RegistryTable title="Fiches prêtes à remettre" columns={['Élève','Expiration','Actions']} rows={items.map(a=>({id:a.student_id,search:name(a.student_id),onOpen:()=>setSelected(a),cells:[name(a.student_id),new Date(a.expires_at).toLocaleString('fr-FR'),<button key="view" type="button" onClick={()=>setSelected(a)}>Voir la fiche</button>]}))}/>
    {selected&&<DetailDialog title={'Fiche de '+name(selected.student_id)} onClose={()=>setSelected(null)}><Sheet a={selected} name={name(selected.student_id)}/><div className="rd-batch-buttons"><button type="button" onClick={()=>void copy(selected)}><Copy size={16} aria-hidden="true"/> Copier le lien personnel</button><button type="button" onClick={()=>print(selected.student_id)}>Imprimer</button><button type="button" onClick={()=>{onHide(selected.student_id);setSelected(null)}}>Masquer la fiche</button></div></DetailDialog>}
    <div hidden ref={printSource}>{items.map(a=><div key={a.student_id} data-sheet={a.student_id}><Sheet a={a} name={name(a.student_id)}/></div>)}</div>
  </section>
}
