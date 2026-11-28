import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
const file='supabase/functions/.env.local';
if(existsSync(file)){
  console.log('Le fichier local existe déjà ; aucune clé remplacée.');
  process.exit(0);
}
const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk=privateKey.export({format:'jwk'});
mkdirSync(dirname(file),{recursive:true});
writeFileSync(file,'CLE_PRIVEE_QR_JWK='+JSON.stringify(jwk)+'\n# OPENAI_API_KEY non configurée : repli exact\n',{mode:0o600,flag:'wx'});
console.log('Clé de démonstration créée dans le fichier ignoré par Git. Aucune valeur affichée.');
