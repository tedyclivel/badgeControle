import {it,expect} from 'vitest'
import {codeCourant,codesRestants,responseBadge,type Code} from './badge'
const id='00000000-0000-4000-8000-000000000001',start='2026-11-28T08:00:00Z',end='2026-11-28T08:00:10Z'
const c:Code={id,etat:'PREPARE',signature_base64:'a'.repeat(86),valable_depuis:start,valable_jusqu_a:end,donnees_signees:{version:1,identifiantCodeQr:id,identifiantBadge:id,identifiantEcole:id,numeroSequence:Date.parse(start)/10000,valableDepuis:start,valableJusqua:end}}
it('affiche seulement le créneau de dix secondes valide',()=>{
  expect(codeCourant([c],Date.parse(start))).toEqual(c)
  expect(codeCourant([c],Date.parse(end))).toBeUndefined()
  expect(codeCourant([{...c,etat:'CONSOMME'}],Date.parse(start))).toBeUndefined()
  expect(codeCourant([c],Date.parse(start)-1)).toBeUndefined()
})
it('accepte les représentations ISO équivalentes mais refuse un instant différent',()=>{
  const normalized={...c,valable_depuis:'2026-11-28T08:00:00+00:00',valable_jusqu_a:'2026-11-28T08:00:10.000Z'}
  expect(codeCourant([normalized],Date.parse(start))).toEqual(normalized)
  expect(codeCourant([{...normalized,valable_jusqu_a:'2026-11-28T08:00:11Z'}],Date.parse(start))).toBeUndefined()
})
it('écarte les anciens QR de cinq minutes du cache, les séquences incohérentes et les signatures mal formées',()=>{
  const old={...c,valable_jusqu_a:'2026-11-28T08:05:00Z',donnees_signees:{...c.donnees_signees,valableJusqua:'2026-11-28T08:05:00Z'}}
  const bad={...c,donnees_signees:{...c.donnees_signees,numeroSequence:1}}
  expect(codesRestants([old,bad,{...c,signature_base64:'test'},c],Date.parse(start))).toEqual([c])
})
it('refuse un lot élève de plus de douze codes',()=>{
  expect(responseBadge.safeParse({codes:Array(12).fill(c)}).success).toBe(true)
  expect(responseBadge.safeParse({codes:Array(13).fill(c)}).success).toBe(false)
})
