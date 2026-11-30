import {expect,it} from 'vitest'
import {creerFiltrePresentation,decoderQrPixels} from './camera_qr'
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

it('décode réellement les pixels RGBA d’un QR sans BarcodeDetector',()=>{
  // QR version 1, correction M, contenu fictif PASSAGE-DEMO.
  const matrix=[
    '111111101100001111111','100000100110001000001','101110100111001011101',
    '101110101010101011101','101110101000101011101','100000101101001000001',
    '111111101010101111111','000000001011100000000','100010111001011111001',
    '110100010111100110000','111010100011001011111','001110011000011001001',
    '100010100100111101101','000000001100111100111','111111101110100011010',
    '100000100101100100001','101110101101011011001','101110100111100111111',
    '101110100011001001000','100000100010011111101','111111101000111101111',
  ]
  const scale=5,border=4,width=(21+border*2)*scale
  const rgba=new Uint8ClampedArray(width*width*4).fill(255)
  for(let y=0;y<width;y++)for(let x=0;x<width;x++){
    if(matrix[Math.floor(y/scale)-border]?.[Math.floor(x/scale)-border]==='1'){
      const i=(y*width+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=0
    }
  }
  expect(decoderQrPixels(rgba,width,width)).toBe('PASSAGE-DEMO')
  expect(decoderQrPixels(new Uint8ClampedArray(rgba.length).fill(255),width,width)).toBeUndefined()
  expect(decoderQrPixels(rgba,width+1,width)).toBeUndefined()
})
