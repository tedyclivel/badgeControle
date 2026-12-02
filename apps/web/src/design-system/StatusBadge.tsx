import type {ReactNode} from 'react'
import {CheckCircle,AlertCircle,XCircle,Info,MinusCircle} from 'lucide-react'

export type StatusTone='success'|'warning'|'error'|'info'|'neutral'
const icons={success:CheckCircle,warning:AlertCircle,error:XCircle,info:Info,neutral:MinusCircle}
export function StatusBadge({tone='neutral',children}:{tone?:StatusTone;children:ReactNode}){
  const Icon=icons[tone]
  return <span className="ds-status" data-tone={tone}><Icon size={14} aria-hidden="true"/>{children}</span>
}
