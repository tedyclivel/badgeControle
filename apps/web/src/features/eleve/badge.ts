import {z} from 'zod'

const uuid=z.string().uuid()
const instant=z.string().refine(v=>Number.isFinite(Date.parse(v)))
const payload=z.object({
  version:z.literal(1),identifiantCodeQr:uuid,identifiantBadge:uuid,identifiantEcole:uuid,
  numeroSequence:z.number().int().positive().max(2147483647),valableDepuis:instant,valableJusqua:instant,
})
const codeSchema=z.object({
  id:uuid,donnees_signees:payload,signature_base64:z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  etat:z.enum(['PREPARE','CONSOMME','ANNULE']),valable_depuis:instant,valable_jusqu_a:instant,
})
export const responseBadge=z.object({codes:z.array(codeSchema).min(1).max(12)})
export type Code=z.infer<typeof codeSchema>

function creneauCoherent(c:Code){
  if(!codeSchema.safeParse(c).success)return false
  const d=Date.parse(c.valable_depuis),f=Date.parse(c.valable_jusqu_a),p=c.donnees_signees
  return f-d===10_000&&d%10_000===0&&p.numeroSequence===d/10_000
    &&c.id===p.identifiantCodeQr&&d===Date.parse(p.valableDepuis)&&f===Date.parse(p.valableJusqua)
}
export function codesRestants(codes:Code[],now:number){
  return codes.filter(c=>creneauCoherent(c)&&c.etat==='PREPARE'&&Date.parse(c.valable_jusqu_a)>now)
}
export function codeCourant(codes:Code[],now:number){
  return codesRestants(codes,now).find(c=>Date.parse(c.valable_depuis)<=now)
}
