import {z} from 'zod'
const identifiant=z.string().uuid()
export const espaceSchema=z.discriminatedUnion('role',[
  z.object({role:z.literal('MANAGER'),chemin:z.literal('/responsable'),ecole:identifiant,nom:z.string()}),
  z.object({role:z.literal('AGENT'),chemin:z.literal('/agent'),schoolId:identifiant,nom:z.string()}),
  z.object({role:z.literal('PARENT'),chemin:z.literal('/parent'),nom:z.string()}),
])
export type Espace=z.infer<typeof espaceSchema>
const cacheSchema=z.object({id:identifiant,expiresAt:z.number(),espace:espaceSchema})
const CLE='passage:espace:session:v1'
export function effacerEspaceLocal(){try{sessionStorage.removeItem(CLE)}catch{/* stockage inaccessible */}}
export function memoriserEspace(id:string,espace:Espace,expiresAt:number){
  if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())return
  try{sessionStorage.setItem(CLE,JSON.stringify({id,espace,expiresAt:Math.min(expiresAt,Date.now()+900000)}))}catch{/* stockage optionnel */}
}
export function lireEspaceLocal(id:string,expiresAt:number,now=Date.now()):Espace|null{
  try{const v=cacheSchema.parse(JSON.parse(sessionStorage.getItem(CLE)??'null'))
    return v.id===id&&now<Math.min(v.expiresAt,expiresAt)&&now>=v.expiresAt-900000?v.espace:null
  }catch{return null}
}
export function estErreurReseau(error:unknown){
  if(!error||typeof error!=='object')return !navigator.onLine
  const e=error as {name?:string;message?:string;code?:string;context?:{status?:number};status?:number}
  const status=e.context?.status??e.status
  if(e.code==='42501'||status===401||status===403)return false
  if(!navigator.onLine)return true
  return e.name==='FunctionsFetchError'||e.name==='AuthRetryableFetchError'||/failed to fetch|networkerror|network request failed|load failed|fetch failed|network error|err_connection/i.test(e.message??'')||[502,503,504].includes(e.context?.status??e.status??0)
}
