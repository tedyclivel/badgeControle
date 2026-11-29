import {expect,it} from 'vitest'
import {creerFiltrePresentation} from './camera_qr'
it('ne répète pas un QR maintenu dans le champ mais accepte une nouvelle présentation',()=>{
  const observer=creerFiltrePresentation(),seen:string[]=[]
  const recevoir=({valeur}:{valeur:string})=>{seen.push(valeur)}
  observer('a',0,recevoir);observer('a',5000,recevoir)
  observer(undefined,5100,recevoir);observer('a',5200,recevoir)
  expect(seen).toEqual(['a'])
  observer(undefined,5300,recevoir);observer('a',5900,recevoir)
  observer('b',6000,recevoir);expect(seen).toEqual(['a','a','b'])
})
it('réessaie une présentation si le contrôle précédent occupe encore l’agent',()=>{
  const observer=creerFiltrePresentation(),seen:string[]=[]
  observer('a',0,()=>false)
  observer('a',1,({valeur})=>{seen.push(valeur)})
  expect(seen).toEqual(['a'])
})

it('accepte cent badges distincts sans verrou permanent',()=>{
  const observer=creerFiltrePresentation(),seen:string[]=[]
  for(let i=0;i<100;i++)observer('badge-'+i,i*100,({valeur})=>{seen.push(valeur)})
  expect(seen).toEqual(Array.from({length:100},(_,i)=>'badge-'+i))
})
