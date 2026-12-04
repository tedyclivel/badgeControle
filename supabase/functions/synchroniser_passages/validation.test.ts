import { assertEquals } from 'jsr:@std/assert@1';
import { evenementEstCoherent, identifiantEvenement, lireLot, memesDonneesQr } from './validation.ts';
import type { DonneesCodeQr } from '../partage/cryptographie_qr.ts';

const id = '00000000-0000-4000-8000-000000000001';
const donnees: DonneesCodeQr = {
  version: 1, identifiantCodeQr: id, identifiantBadge: id, identifiantEcole: id,
  numeroSequence: 179585280, valableDepuis: '2026-11-28T08:00:00.000Z',
  valableJusqua: '2026-11-28T08:00:10.000Z',
};
const valide = {
  identifiantEvenementLocal: id, identifiantCodeQr: id, identifiantBadge: id,
  identifiantEcole: id, identifiantAppareil: id, identifiantPointControle: id,
  heureLocale: '2026-11-28T08:00:05.000Z', decalageHorlogeSecondes: null,
  identiteConfirmee: true, methodeVerification: 'PHOTO', versionPhoto: id,
  donneesSignees: donnees, signatureBase64: 'a'.repeat(86),
};

Deno.test('validation : lot borné et entrées non objets', () => {
  for (const x of [null, 42, [], {}, {evenements: []}, {evenements: Array(101).fill(null)}]) {
    assertEquals(lireLot(x), null);
  }
  assertEquals(lireLot({evenements: [null, valide]})?.length, 2);
  assertEquals(evenementEstCoherent(null), false);
  assertEquals(identifiantEvenement(null), null);
});
Deno.test('validation : événements indépendants, UUID, signature, dates et offset', () => {
  assertEquals(evenementEstCoherent(valide), true);
  assertEquals(evenementEstCoherent({...valide,methodeVerification:'MANUEL',versionPhoto:undefined}),true);
  assertEquals(evenementEstCoherent({...valide, decalageHorlogeSecondes: 7200}), true);
  for (const changement of [
    {identifiantAppareil: 'invalide'}, {signatureBase64: '!!!'},
    {heureLocale: 'hier'}, {decalageHorlogeSecondes: 1.5},
    {decalageHorlogeSecondes: 86401}, {donneesSignees: null},
    {donneesSignees: {...donnees, numeroSequence: 0}},
    {donneesSignees: {...donnees, valableJusqua: '2026-11-28T08:00:11.000Z'}},
    {donneesSignees: {...donnees, identifiantBadge: '00000000-0000-4000-8000-000000000002'}},
  ]) assertEquals(evenementEstCoherent({...valide, ...changement}), false);
});
Deno.test('validation : ordre JSONB indépendant, altération refusée', () => {
  const inverse = Object.fromEntries(Object.entries(donnees).reverse());
  assertEquals(memesDonneesQr(inverse, donnees), true);
  assertEquals(memesDonneesQr({...inverse, numeroSequence: 2}, donnees), false);
  assertEquals(memesDonneesQr({...inverse, autre: true}, donnees), false);
});

Deno.test('rejeu local explicite sans fausse confirmation visuelle',()=>{
  assertEquals(evenementEstCoherent({...valide,rejeuLocal:true,identiteConfirmee:undefined,methodeVerification:undefined,versionPhoto:undefined}),true);
  assertEquals(evenementEstCoherent({...valide,rejeuLocal:'true'}),false);
  assertEquals(evenementEstCoherent({...valide,rejeuLocal:true,identiteConfirmee:true}),false);
  assertEquals(evenementEstCoherent({...valide,rejeuLocal:true,versionPhoto:undefined}),false);
  assertEquals(evenementEstCoherent({...valide,methodeVerification:'MANUEL',versionPhoto:id}),false);
  assertEquals(evenementEstCoherent({...valide,methodeVerification:'PHOTO',versionPhoto:undefined}),false);
  assertEquals(evenementEstCoherent({...valide,methodeVerification:'INCONNU'}),false);
  assertEquals(evenementEstCoherent({...valide,methodeVerification:undefined}),false);
});
