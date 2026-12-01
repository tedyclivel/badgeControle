import {createContext,useContext,useState,type ReactNode,type FormEvent} from 'react'
import {Plus} from 'lucide-react'
import {DetailDialog} from './DetailDialog'

type Feedback={message:string;error:boolean;beginAction:()=>void}
const FeedbackContext=createContext<Feedback>({message:'',error:false,beginAction:()=>{}})

export function ManagementFeedbackProvider({value,children}:{value:Feedback;children:ReactNode}){
  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>
}

export function ManagementForm({title,children,submit,busy,action='Enregistrer'}:{title:string;children:ReactNode;submit:(form:FormData)=>Promise<void>;busy:boolean;action?:string}){
  const [open,setOpen]=useState(false)
  const feedback=useContext(FeedbackContext)
  return <article className="gestion-bloc rd-action-card"><button type="button" className="rd-form-trigger" onClick={()=>{feedback.beginAction();setOpen(true)}}>{title}<Plus size={18}/></button>{open&&<DetailDialog title={title} onClose={()=>{if(!busy)setOpen(false)}}><form className="rd-management-form" onSubmit={(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();void submit(new FormData(event.currentTarget))}}>{children}{feedback.message&&<p role={feedback.error?'alert':'status'} className={feedback.error?'rd-form-feedback error':'rd-form-feedback'}>{feedback.message}</p>}<div className="rd-form-actions"><button type="button" disabled={busy} onClick={()=>setOpen(false)}>Fermer</button><button type="submit" disabled={busy}>{busy?'Traitement…':action}</button></div></form></DetailDialog>}</article>
}
