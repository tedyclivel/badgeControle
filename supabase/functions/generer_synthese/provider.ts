import { METRIQUES, type FaitsSynthese } from './regles.ts';
export const MAX_INPUT_ESTIMATE=8192;
export const MAX_OUTPUT=512;
export interface Tarifs {readonly input:number;readonly output:number}
export function cout(input:number,output:number,tarifs:Tarifs):number{
  return Math.ceil(input*tarifs.input+output*tarifs.output)/1_000_000;
}
export interface ReponseModele {readonly sortie:unknown;readonly input:number;readonly output:number;readonly usageEstime:boolean}
export interface FournisseurSynthese {appeler(faits:FaitsSynthese):Promise<ReponseModele>}
export class FournisseurOpenAI implements FournisseurSynthese{
  constructor(private readonly key:string,private readonly model:string){}
  async appeler(faits:FaitsSynthese):Promise<ReponseModele>{
    const response=await fetch('https://api.openai.com/v1/chat/completions',{
      method:'POST',headers:{authorization:'Bearer '+this.key,'content-type':'application/json'},
      signal:AbortSignal.timeout(10000),body:JSON.stringify({
        model:this.model,max_completion_tokens:MAX_OUTPUT,
        messages:[{role:'system',content:'Tu rédiges une synthèse scolaire française en choisissant uniquement l’ordre des six faits et une formulation DIRECT ou FORMAL pour chacun. Ne crée aucun chiffre ni texte libre. Chaque fait exactement une fois. Le serveur insère les chiffres.'},{role:'user',content:JSON.stringify(faits)}],
        response_format:{type:'json_schema',json_schema:{name:'passage_synthese',strict:true,schema:{
          type:'object',additionalProperties:false,required:['phrases'],properties:{phrases:{type:'array',items:{
            type:'object',additionalProperties:false,required:['fact','formulation'],properties:{fact:{type:'string',enum:METRIQUES},formulation:{type:'string',enum:['DIRECT','FORMAL']}}
          }}}
        }}}
      })
    });
    if(!response.ok)throw new Error('PROVIDER_ERROR');
    const data=await response.json();
    const input=data.usage?.prompt_tokens,output=data.usage?.completion_tokens;
    const usageValide=Number.isSafeInteger(input)&&input>=0&&Number.isSafeInteger(output)&&output>=0;
    let sortie:unknown=null;
    try{sortie=JSON.parse(data.choices?.[0]?.message?.content??'');}catch{/* sortie non conforme */}
    return {sortie,input:usageValide?input:MAX_INPUT_ESTIMATE,output:usageValide?output:MAX_OUTPUT,usageEstime:!usageValide};
  }
}
