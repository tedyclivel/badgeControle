import {useLayoutEffect,useId,useRef,type ReactNode} from 'react'
import {X} from 'lucide-react'

export function DetailDialog({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void|boolean}){
  const ref=useRef<HTMLDialogElement>(null),id=useId()
  useLayoutEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>dialog?.close()},[])
  function close(){
    if(onClose()===false)return
    const dialog=ref.current
    if(dialog?.open)dialog.close()
  }
  return <dialog ref={ref} className="rd-detail-dialog" aria-labelledby={id} onCancel={e=>{e.preventDefault();close()}}><header><h2 id={id}>{title}</h2><button type="button" aria-label="Fermer le détail" onClick={close}><X size={20}/></button></header><div className="rd-detail-content">{children}</div></dialog>
}
