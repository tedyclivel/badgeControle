// Compare les objets JSON du contrat QR indépendamment de l'ordre des clés.
export function donneesQrIdentiques(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object'
    || Array.isArray(a) || Array.isArray(b)) return false;
  const champs = ['version', 'identifiantCodeQr', 'identifiantBadge',
    'identifiantEcole', 'numeroSequence', 'valableDepuis', 'valableJusqua'] as const;
  const gauche = a as Record<string, unknown>;
  const droite = b as Record<string, unknown>;
  if (Object.keys(gauche).length !== champs.length || Object.keys(droite).length !== champs.length) return false;
  return champs.every((champ) => Object.hasOwn(gauche, champ)
    && Object.hasOwn(droite, champ)
    && (champ === 'version' ? gauche[champ] === 1
      : champ === 'numeroSequence' ? typeof gauche[champ] === 'number' && Number.isSafeInteger(gauche[champ])
      : typeof gauche[champ] === 'string')
    && gauche[champ] === droite[champ]);
}
