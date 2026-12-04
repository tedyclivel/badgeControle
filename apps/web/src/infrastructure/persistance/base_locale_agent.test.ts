import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { BaseLocaleAgent } from './base_locale_agent.ts'

const passage = {
  identifiantCodeQr: 'code-opaque',
  identifiantBadge: 'badge-opaque',
  identifiantEcole: 'ecole-opaque',
  identifiantAppareil: 'appareil-opaque',
  identifiantPointControle: 'point-opaque',
  heureLocale: '2026-11-27T08:00:05.000Z',
  decalageHorlogeSecondes: 120,
  donneesSignees: {
    version: 1 as const,
    identifiantCodeQr: 'code-opaque',
    identifiantBadge: 'badge-opaque',
    identifiantEcole: 'ecole-opaque',
    numeroSequence: 1,
    valableDepuis: '2026-11-27T08:00:00.000Z',
    valableJusqua: '2026-11-27T08:00:10.000Z',
  },
  signatureBase64: 'signature-de-test',
}

afterEach(async () => {
  await BaseLocaleAgent.delete('passage-agent')
})

describe('BaseLocaleAgent', () => {
  it('conserve le rejeu distinct sans fausse confirmation et après le passage initial',async()=>{
    const base=new BaseLocaleAgent()
    await expect(base.enregistrerRejeuLocal(passage)).rejects.toThrow()
    await base.consommerCodeEtEnregistrerPassage({...passage,identiteConfirmee:true})
    await base.enregistrerRejeuLocal({...passage,identiteConfirmee:true,versionPhoto:'photo'})
    base.close()
    const reopened=new BaseLocaleAgent()
    const rows=await reopened.listerPassagesEnAttente()
    reopened.close()
    expect(rows).toHaveLength(2)
    expect(rows[0]?.rejeuLocal).toBeUndefined()
    expect(rows[1]?.rejeuLocal).toBe(true)
    expect(rows[1]?.identiteConfirmee).toBeUndefined()
    expect(rows[1]?.versionPhoto).toBeUndefined()
    expect(rows[1]?.methodeVerification).toBeUndefined()
    expect(rows[0]?.identifiantEvenementLocal).not.toBe(rows[1]?.identifiantEvenementLocal)
  })
  it('conserve un passage accepté après la réouverture de la base locale', async () => {
    const premiereBase = new BaseLocaleAgent()
    const resultat = await premiereBase.consommerCodeEtEnregistrerPassage(passage)
    premiereBase.close()

    const secondeBase = new BaseLocaleAgent()
    const passages = await secondeBase.passagesEnAttente.toArray()
    const tentatives = await secondeBase.tentatives.toArray()
    secondeBase.close()

    expect(resultat.accepte).toBe(true)
    expect(passages).toHaveLength(1)
    expect(passages[0]?.identifiantCodeQr).toBe(passage.identifiantCodeQr)
    expect(passages[0]?.decalageHorlogeSecondes).toBe(120)
    expect(tentatives).toHaveLength(1)
    expect(tentatives[0]?.resultat).toBe('ACCEPTE')
  })

  it('refuse le second scan et mémorise une anomalie locale', async () => {
    const base = new BaseLocaleAgent()
    await base.consommerCodeEtEnregistrerPassage(passage)
    const resultat = await base.consommerCodeEtEnregistrerPassage(passage)
    const passages = await base.passagesEnAttente.toArray()
    const anomalies = await base.anomalies.toArray()
    base.close()

    expect(resultat).toEqual({ accepte: false, motif: 'CODE_QR_DEJA_CONSOMME' })
    expect(passages).toHaveLength(2)
    expect(passages.filter(p=>p.rejeuLocal)).toHaveLength(1)
    expect(anomalies).toHaveLength(1)
    expect(anomalies[0]?.type).toBe('CODE_QR_REUTILISE')
  })
})

it('remplace la préparation atomiquement sans perdre les passages en attente',async()=>{
  const base=new BaseLocaleAgent()
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const service={id:'service-a',agentId:'agent',schoolId:'ecole',deviceId:'terminal',point:{id:'p',label:'Entrée',type:'ENTRY'},expiresAt:Date.now()+60000,preparedAt:Date.now(),offset:0,reference:'ref',key}
  await base.consommerCodeEtEnregistrerPassage(passage)
  const identite={badgeId:'student-no-photo',iv:new Uint8Array(12),cipher:new ArrayBuffer(16)}
  await base.remplacerPreparation(service,{kty:'EC'},['old'],[],[identite])
  await expect(base.remplacerPreparation({...service,id:'service-b'},{kty:'RSA'},['new'],[{badgeId:'x',version:'v',iv:new Uint8Array(12),cipher:(()=>{}) as unknown as ArrayBuffer}])).rejects.toThrow()
  expect(await base.services.get('service-a')).toBeDefined()
  expect(await base.services.get('service-b')).toBeUndefined()
  expect(await base.badgeEstRevoque('old')).toBe(true)
  expect(await base.identitesSansPortrait.get('student-no-photo')).toEqual(identite)
  expect(await base.badgeEstRevoque('new')).toBe(false)
  expect((await base.obtenirClePublique('ecole'))?.kty).toBe('EC')
  expect(await base.listerPassagesEnAttente()).toHaveLength(1)
  base.close()
})
