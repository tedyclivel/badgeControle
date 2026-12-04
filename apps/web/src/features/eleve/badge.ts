import {z} from 'zod'
const payload=z.object({version:z.literal(1),identifiantCodeQr:z.string().uuid(),identifiantBadge:z.string().uuid(),identifiantEcole:z.string().uuid(),numeroSequence:z.number().int().positive(),valableDepuis:z.string(),valableJusqua:z.string()})
export const responseBadge=z.object({heureServeur:z.string().datetime(),codes:z.array(z.object({id:z.string().uuid(),donnees_signees:payload,signature_base64:z.string(),etat:z.string(),valable_depuis:z.string(),valable_jusqu_a:z.string()}))})
export type Code=z.infer<typeof responseBadge>['codes'][number]
export function codeCourant(codes:Code[],now:number){return codes.find(c=>c.etat==='PREPARE'&&Date.parse(c.valable_depuis)<=now&&now<Date.parse(c.valable_jusqu_a)&&c.id===c.donnees_signees.identifiantCodeQr&&Date.parse(c.valable_depuis)===Date.parse(c.donnees_signees.valableDepuis)&&Date.parse(c.valable_jusqu_a)===Date.parse(c.donnees_signees.valableJusqua))}
export function codesRestants(codes:Code[],now:number){return codes.filter(c=>c.etat==='PREPARE'&&Date.parse(c.valable_jusqu_a)>now)}
