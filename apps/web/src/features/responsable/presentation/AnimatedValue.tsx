import {useEffect,useRef} from 'react'

// La donnée exacte reste dans le DOM pendant toute la transition.
export function AnimatedValue({value}:{value:number|string}){
  const element=useRef<HTMLSpanElement>(null)
  const previous=useRef(value)
  useEffect(()=>{
    const changed=previous.current!==value
    previous.current=value
    const node=element.current
    if(!changed||!node||typeof node.animate!=='function'||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const animation=node.animate([{opacity:0.6,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:200,easing:'ease-out'})
    return()=>animation.cancel()
  },[value])
  return <span ref={element} className="rd-animated-value">{value}</span>
}
