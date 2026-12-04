import {it,expect,describe} from 'vitest'
import {codeCourant,codesRestants,responseBadge,type Code} from './badge'

const start='2026-12-04T12:00:00.000Z'
const valid:Code={
  id:'00000000-0000-4000-8000-000000000001',
  donnees_signees:{version:1,identifiantCodeQr:'00000000-0000-4000-8000-000000000001',identifiantBadge:'00000000-0000-4000-8000-000000000002',identifiantEcole:'00000000-0000-4000-8000-000000000003',numeroSequence:179638560,valableDepuis:start,valableJusqua:'2026-12-04T12:00:10.000Z'},
  signature_base64:'a'.repeat(86),etat:'PREPARE',valable_depuis:start,valable_jusqu_a:'2026-12-04T12:00:10.000Z',
}

describe('badge QR court',()=>{
  it('affiche seulement le créneau courant de dix secondes',()=>{
    expect(codeCourant([valid],Date.parse(start))).toEqual(valid)
    expect(codeCourant([valid],Date.parse('2026-12-04T12:00:10.000Z'))).toBeUndefined()
    expect(codeCourant([{...valid,etat:'CONSOMME'}],Date.parse(start))).toBeUndefined()
    expect(codesRestants([valid],Date.parse('2026-12-04T12:00:01.000Z'))).toHaveLength(1)
  })
  it('valide le contrat serveur et refuse les anciennes fenêtres de cinq minutes',()=>{
    expect(responseBadge.parse({heureServeur:'2026-12-04T12:00:01.000Z',codes:[valid]}).codes).toHaveLength(1)
    const ancien={...valid,valable_jusqu_a:'2026-12-04T12:05:00.000Z',donnees_signees:{...valid.donnees_signees,valableJusqua:'2026-12-04T12:05:00.000Z'}}
    expect(()=>responseBadge.parse({heureServeur:'2026-12-04T12:00:01.000Z',codes:[ancien]})).toThrow()
    expect(codesRestants([ancien],Date.parse('2026-12-04T12:00:01.000Z'))).toHaveLength(0)
  })
})
