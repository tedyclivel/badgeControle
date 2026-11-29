import {expect,it} from 'vitest'
import {messageRepli} from './messageRepli'
it('explique clairement le plafond sans exposer de code interne',()=>{
  expect(messageRepli('BUDGET_LIMIT')).toContain('Plafond IA')
  expect(messageRepli('BUDGET_LIMIT')).not.toContain('BUDGET_LIMIT')
  expect(messageRepli('NO_API_KEY')).toContain('non configuré')
  expect(messageRepli('UNKNOWN')).toContain('chiffres calculés')
})
