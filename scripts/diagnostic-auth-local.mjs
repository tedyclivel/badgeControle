// Diagnostic local en lecture seule. Ne publie aucune valeur secrète de Docker/CLI.
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const auth='supabase_auth_badgeControle';
const gateway='supabase_kong_badgeControle';
const cli=process.platform==='win32'?'npx.cmd':'npx';
function run(cmd,args){
  const result=spawnSync(cmd,args,{encoding:'utf8',maxBuffer:2*1024*1024,timeout:20000,shell:process.platform==='win32'&&cmd===cli});
  if(result.error||result.status!==0)throw Error('Commande locale indisponible : '+cmd+' '+args[0]);
  return result.stdout;
}
const failures=[];
function check(label,ok){
  console.log((ok?'OK ':'ECHEC ')+label);
  if(!ok)failures.push(label);
}
try{
  const raw=JSON.parse(run('docker',['inspect',auth,'--format','{{json .Config.Env}}']));
  const values=new Map(raw.map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]));
  check('GoTrue : confirmation email obligatoire',values.get('GOTRUE_MAILER_AUTOCONFIRM')==='false');
  check('GoTrue : quota jetons 30',values.get('GOTRUE_RATE_LIMIT_TOKEN_REFRESH')==='30');
  // Le CLI peut relever le quota e-mail pour le serveur de courrier de test.
  const email=values.get('GOTRUE_RATE_LIMIT_EMAIL_SENT');
  if(email==='2')console.log('OK GoTrue : quota email 2');
  else console.log('AVERTISSEMENT quota email différent de 2'+(/^\d+$/.test(email??'')?' (effectif '+email+')':'')+' : SMTP local de test, ne pas assimiler à un quota de production.');
  const ports=JSON.parse(run('docker',['inspect',auth,'--format','{{json .HostConfig.PortBindings}}']));
  check('GoTrue : aucun port hôte direct',!ports||Object.keys(ports).length===0);
  const active=run('docker',['exec',gateway,'cat','/usr/local/kong/nginx.conf']);
  check('Kong : limiteur actif sur token et signup',[
    'map $request_method:$uri $passage_auth_key',
    '~^POST:/auth/v1/(token|signup)(/|$) $binary_remote_addr;',
    'limit_req_zone $passage_auth_key zone=passage_auth:10m rate=6r/m;',
    'limit_req zone=passage_auth burst=29 nodelay;',
    'limit_req_status 429;'
  ].every(rule=>active.includes(rule)));
  const status=JSON.parse(run(cli,['--no-install','supabase','status','-o','json']));
  const url=new URL(status.API_URL);
  const key=status.PUBLISHABLE_KEY||status.ANON_KEY;
  if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!key||key.startsWith('sb_secret_'))throw Error('URL ou clé publique locale invalide');
  let confirmation=false;
  for(let i=0;i<10;i++){
    try{
      const response=await fetch(url.origin+'/auth/v1/settings',{headers:{apikey:key},signal:AbortSignal.timeout(4000)});
      if(response.ok){confirmation=(await response.json()).mailer_autoconfirm===false;break}
    }catch{/* démarrage en cours */}
    if(i<9)await delay(1000);
  }
  check('HTTP /auth/v1/settings : confirmation obligatoire',confirmation);
}catch(error){
  // Les commandes ne journalisent pas stdout/stderr ni les objets de configuration.
  console.error('Diagnostic interrompu : vérifier Docker et le statut du projet Passage.');
  if(error instanceof Error&&error.message.startsWith('Commande locale indisponible :'))console.error(error.message);
  process.exitCode=1;
}
if(failures.length){
  console.error('Dérive détectée ('+failures.length+' contrôle(s)). Ne pas exposer la pile ; appliquer le démarrage sécurisé sans réinitialiser la base.');
  process.exitCode=1;
}else if(!process.exitCode){
  console.log('OK diagnostic configuration Auth/Kong. La recette HTTP sur instance jetable reste nécessaire pour prouver les quotas et les sessions.');
}
