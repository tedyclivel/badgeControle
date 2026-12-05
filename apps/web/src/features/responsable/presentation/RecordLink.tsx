import {Link} from 'react-router-dom'
import type {ReactNode} from 'react'
import type {PageResponsable} from './navigationResponsable'
export function RecordLink({page,id,children}:{page:PageResponsable;id:string;children:ReactNode}){
 return <Link className="rd-detail-link" to={'/responsable/'+page+'?'+new URLSearchParams({record:id})}>{children}</Link>
}
export function ActionLink({page,action,student,day,children}:{page:PageResponsable;action:string;student?:string;day?:string;children:ReactNode}){
 const params=new URLSearchParams({action})
 if(student)params.set('student',student)
 if(day)params.set('day',day)
 return <Link className="rd-detail-link" to={'/responsable/'+page+'?'+params} state={student?{students:[student]}:undefined}>{children}</Link>
}
