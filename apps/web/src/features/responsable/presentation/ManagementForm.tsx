import {createContext,useContext,useState,type ReactNode,type FormEvent} from 'react'
import {Plus} from 'lucide-react'
import {useSearchParams} from 'react-router-dom'
import {DetailDialog} from './DetailDialog'

type Feedback={message:string;error:boolean;beginAction:()=>void;actionsEnEntete?:boolean}
const FeedbackContext=createContext<Feedback>({message:'',error:false,beginAction:()=>{}})

export function ManagementFeedbackProvider({value,children}:{value:Feedback;children:ReactNode}){
  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>
}

export function ManagementForm({title,children,submit,busy,action='Enregistrer'}:{title:string;children:ReactNode;submit:(form:FormData)=>Promise<void>;busy:boolean;action?:string}){
  const [manualOpen,setManualOpen]=useState(false)
  const [params,setParams]=useSearchParams()
  const quickOpen=params.get('action')===title
  const open=manualOpen||quickOpen
  function close(){setManualOpen(false);if(quickOpen){const next=new URLSearchParams(params);next.delete('action');setParams(next,{replace:true})}}
  const feedback=useContext(FeedbackContext)
  if(feedback.actionsEnEntete&&!open)return null
  return <article className={feedback.actionsEnEntete?'gestion-bloc rd-action-dialog-host':'gestion-bloc rd-action-card'}>{!feedback.actionsEnEntete&&<button type="button" className="rd-form-trigger" onClick={()=>{feedback.beginAction();setManualOpen(true)}}>{title}<Plus size={18}/></button>}{open&&<DetailDialog title={title} onClose={()=>{if(busy)return false;close();return true;}}><form className="rd-management-form" onSubmit={(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();void submit(new FormData(event.currentTarget))}}>{children}{feedback.message&&<p role={feedback.error?'alert':'status'} className={feedback.error?'rd-form-feedback error':'rd-form-feedback'}>{feedback.message}</p>}<div className="rd-form-actions"><button type="button" disabled={busy} onClick={()=>close()}>Fermer</button><button type="submit" disabled={busy}>{busy?'Traitement…':action}</button></div></form></DetailDialog>}</article>
}
