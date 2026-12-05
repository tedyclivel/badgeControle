import { describe, expect, it } from 'vitest'
import { CsvImportError } from './csv'
import { messageErreurGestion } from './erreurGestion'

describe('messageErreurGestion', () => {
  it('affiche une erreur CSV contrôlée',()=>expect(messageErreurGestion(new CsvImportError('Le fichier contient trop de lignes.'))).toBe('Le fichier contient trop de lignes.'))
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
  it('ne révèle pas les détails internes ou les identifiants du serveur', () => {
    expect(messageErreurGestion({code:'23505',message:'duplicate constraint students_school_reference_unique'})).not.toContain('constraint')
    expect(messageErreurGestion({code:'P0001',message:'Échec pour 00000000-0000-4000-8000-000000000001'})).not.toContain('00000000')
    expect(messageErreurGestion(new Error('NetworkError internal host'))).not.toContain('internal')
  })
})
