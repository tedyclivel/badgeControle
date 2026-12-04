import {DUREE_CODE_QR_MS} from '../../../../../supabase/functions/partage/cryptographie_qr.ts'
import {z} from 'zod'
const payload=z.object({version:z.literal(1),identifiantCodeQr:z.string().uuid(),identifiantBadge:z.string().uuid(),identifiantEcole:z.string().uuid(),numeroSequence:z.number().int().positive(),valableDepuis:z.string(),valableJusqua:z.string()})
const code=z.object({id:z.string().uuid(),donnees_signees:payload,signature_base64:z.string().regex(/^[A-Za-z0-9_-]{86}$/),etat:z.enum(['PREPARE','CONSOMME','ANNULE']),valable_depuis:z.string().datetime({offset:true}),valable_jusqu_a:z.string().datetime({offset:true})}).refine(c=>c.id===c.donnees_signees.identifiantCodeQr&&c.donnees_signees.numeroSequence===Math.floor(Date.parse(c.valable_depuis)/DUREE_CODE_QR_MS)&&Date.parse(c.valable_jusqu_a)-Date.parse(c.valable_depuis)===DUREE_CODE_QR_MS&&Date.parse(c.valable_depuis)===Date.parse(c.donnees_signees.valableDepuis)&&Date.parse(c.valable_jusqu_a)===Date.parse(c.donnees_signees.valableJusqua))
export const responseBadge=z.object({heureServeur:z.string().datetime(),codes:z.array(code)})
export type Code=z.infer<typeof responseBadge>['codes'][number]
export function codeCourant(codes:Code[],now:number){return codes.find(c=>c.etat==='PREPARE'&&Date.parse(c.valable_depuis)<=now&&now<Date.parse(c.valable_jusqu_a))}
export function codesRestants(codes:Code[],now:number){return codes.filter(c=>c.etat==='PREPARE'&&Date.parse(c.valable_jusqu_a)>now&&Date.parse(c.valable_jusqu_a)-Date.parse(c.valable_depuis)===DUREE_CODE_QR_MS&&c.id===c.donnees_signees.identifiantCodeQr)}
