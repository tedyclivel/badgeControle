import { describe, expect, it } from 'vitest'
import { messageErreurGestion } from './erreurGestion'

describe('messageErreurGestion', () => {
  it('explique une migration absente au responsable', () => {
    expect(messageErreurGestion({ code: 'PGRST202', message: 'Could not find the function' }))
      .toContain('base de données utilisée par cette application n’est pas à jour')
  })

  it('conserve une erreur métier renvoyée par Supabase', () => {
    expect(messageErreurGestion({ code: '22023', message: 'Réémission explicite requise' }))
      .toContain('Réémission explicite requise')
  })

  it('donne une consigne concrète pour un lot invalide', () => {
    expect(messageErreurGestion(new Error('lot'))).toBe('Sélectionnez entre 1 et 100 élèves.')
  })
})
