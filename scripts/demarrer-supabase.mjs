// Point d'entrée local sécurisé : ne jamais laisser une pile démarrée sans limiteur.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cli=process.platform==='win32'?'npx.cmd':'npx';
const run=(cmd,args)=>spawnSync(cmd,args,{stdio:'inherit',shell:process.platform==='win32'&&cmd===cli});
const extra=process.argv.slice(2);
// N'accepter que les exclusions nécessaires à la CI ; aucun argument shell libre.
if(extra.length!==0&&!(extra.length===2&&['-x','--exclude'].includes(extra[0])&&/^[a-z0-9,-]+$/.test(extra[1])))throw Error('Arguments Supabase non autorisés');
try{
  const start=run(cli,['--no-install','supabase','start',...extra]);
  if(start.error||start.status!==0)throw Error('Démarrage Supabase impossible');
  const secured=run(process.execPath,[fileURLToPath(new URL('./securiser-passerelle-locale.mjs',import.meta.url))]);
  if(secured.error||secured.status!==0)throw Error('Passerelle non sécurisée');
  const diagnostic=run(process.execPath,[fileURLToPath(new URL('./diagnostic-auth-local.mjs',import.meta.url))]);
  if(diagnostic.error||diagnostic.status!==0)throw Error('Configuration Auth effective non conforme');
}catch(error){
  const stop=run(cli,['--no-install','supabase','stop']);
  if(stop.error||stop.status!==0)console.error('Attention : arrêter manuellement la pile Docker avant exposition.');
  throw error;
}
