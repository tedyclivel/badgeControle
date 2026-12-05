/// <reference types="node" />
import {describe,expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
const css=readFileSync(new URL('./tokens.css',import.meta.url),'utf8')
const color=(name:string)=>{
  const match=css.match(new RegExp('--ds-'+name+':\\s*(#[0-9a-f]{6})\\s*;','i'))
  if(!match)throw Error('Token absent : '+name)
  return match[1]
}
function luminance(hex:string){
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
function contrast(a:string,b:string){
  const l=[luminance(a),luminance(b)].sort((x,y)=>y-x)
  return (l[0]+.05)/(l[1]+.05)
}
describe('Fondations visuelles Passage',()=>{
  for(const [fg,bg] of [['text','surface'],['text','canvas'],['muted','surface'],['muted','canvas'],['text','pink'],['text','yellow'],['text','blue'],['success','success-bg'],['warning','warning-bg'],['error','error-bg'],['info','info-bg'],['neutral','neutral-bg'],['action-text','action']]){
    it(fg+' / '+bg+' : contraste texte ≥ 4,5:1',()=>expect(contrast(color(fg),color(bg))).toBeGreaterThanOrEqual(4.5))
  }
  it('Bordure de contrôle sur fond blanc ≥ 3:1',()=>expect(contrast(color('control-border'),color('surface'))).toBeGreaterThanOrEqual(3))
})
