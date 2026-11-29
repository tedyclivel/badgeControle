import { lireChoix, type Choix, type FaitsSynthese } from './regles.ts';
import { cout,MAX_INPUT_ESTIMATE,MAX_OUTPUT,type FournisseurSynthese,type Tarifs } from './provider.ts';
export interface JournalAppels{
  commencer(attempt:1|2,estimation:{input:number;output:number;cost:number}):Promise<string>;
  terminer(id:string,resultat:{input:number;output:number;cost:number;status:string}):Promise<void>;
}
export async function choisirFormulations(faits:FaitsSynthese,fournisseur:FournisseurSynthese,journal:JournalAppels,tarifs:Tarifs):Promise<{choices:Choix[]|null;reason:string|null}>{
  const maximum={input:MAX_INPUT_ESTIMATE,output:MAX_OUTPUT,cost:cout(MAX_INPUT_ESTIMATE,MAX_OUTPUT,tarifs)};
  for(const attempt of [1,2] as const){
    let id:string;
    try{id=await journal.commencer(attempt,maximum);}catch{return {choices:null,reason:'JOURNAL_UNAVAILABLE'};}
    let r;
    try{r=await fournisseur.appeler(faits);}catch{
      try{await journal.terminer(id,{...maximum,status:'PROVIDER_ERROR_USAGE_ESTIMATED'});}catch{/* STARTED reste conservé */}
      return {choices:null,reason:'PROVIDER_ERROR'};
    }
    const horsBudget=!Number.isSafeInteger(r.input)||!Number.isSafeInteger(r.output)||r.input<0||r.output<0||r.input>MAX_INPUT_ESTIMATE||r.output>MAX_OUTPUT;
    const choix=horsBudget?null:lireChoix(r.sortie);
    try{await journal.terminer(id,{input:r.input,output:r.output,cost:cout(r.input,r.output,tarifs),status:(horsBudget?'USAGE_LIMIT_EXCEEDED':choix?'VALID':'INVALID_OUTPUT')+(r.usageEstime?'_USAGE_ESTIMATED':'')});}
    catch{return {choices:null,reason:'JOURNAL_UNAVAILABLE'};}
    if(horsBudget)return {choices:null,reason:'USAGE_LIMIT_EXCEEDED'};
    if(choix)return {choices:choix,reason:null};
  }
  return {choices:null,reason:'INVALID_OUTPUT_AFTER_RETRY'};
}
