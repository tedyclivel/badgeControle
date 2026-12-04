import type {SupabaseClient} from '@supabase/supabase-js';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {exigerContexteSecurise,preparerService} from './preparation';

afterEach(()=>vi.unstubAllGlobals());

describe('Préparation sécurisée du terminal',()=>{
  it('refuse avant tout appel serveur lorsque le contexte est non sécurisé',async()=>{
    vi.stubGlobal('isSecureContext',false);
    vi.stubGlobal('crypto',{subtle:{}});
    const invoke=vi.fn();
    const db={functions:{invoke}} as unknown as SupabaseClient;

    await expect(preparerService(db,'agent','school','device','point'))
      .rejects.toThrowError('secure-context-required');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('accepte un contexte sécurisé disposant de SubtleCrypto',()=>{
    vi.stubGlobal('isSecureContext',true);
    vi.stubGlobal('crypto',{subtle:{}});

    expect(()=>exigerContexteSecurise()).not.toThrow();
  });

  it('refuse un contexte sécurisé sans SubtleCrypto',()=>{
    vi.stubGlobal('isSecureContext',true);
    vi.stubGlobal('crypto',{});

    expect(()=>exigerContexteSecurise()).toThrowError('secure-context-required');
  });
});
