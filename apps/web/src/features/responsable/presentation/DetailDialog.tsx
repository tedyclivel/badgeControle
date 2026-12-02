import {useEffect,useId,useRef,type ReactNode} from 'react'
import {X} from 'lucide-react'

export function DetailDialog({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null),id=useId()
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close()},[])
  return <dialog ref={ref} className="rd-detail-dialog" aria-labelledby={id} onCancel={e=>{e.preventDefault();onClose()}}><header><h2 id={id}>{title}</h2><button type="button" aria-label="Fermer le détail" onClick={onClose}><X size={20}/></button></header><div className="rd-detail-content">{children}</div></dialog>
}
