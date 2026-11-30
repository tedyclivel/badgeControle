// Configure la passerelle du Supabase CLI local, pas le navigateur.
// Réappliquer après chaque démarrage du conteneur Kong.
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const gateway='supabase_kong_badgeControle';
const auth='supabase_auth_badgeControle';
function docker(args,input){
  const r=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:1024*1024});
  if(r.error||r.status!==0)throw Error('Docker : échec de '+args.slice(0,2).join(' '));
  return r.stdout;
}
const ports=JSON.parse(docker(['inspect',auth,'--format','{{json .HostConfig.PortBindings}}'])||'null');
assert(!ports||Object.keys(ports).length===0,'GoTrue ne doit pas publier de port contournant Kong');
const template=docker(['exec',gateway,'cat','/home/kong/custom_nginx.template']);
assert.equal(template.split('http {').length,2,'Template Kong inconnu : ne pas continuer sans limite');
const rules=String.raw`
    # Passage : limite par adresse de connexion, pas par en-tête fourni par le client.
    map $request_method:$uri $passage_auth_key {
        default "";
        ~^POST:/auth/v1/(token|signup)(/|$) $binary_remote_addr;
    }
    limit_req_zone $passage_auth_key zone=passage_auth:10m rate=6r/m;
    limit_req zone=passage_auth burst=29 nodelay;
    limit_req_status 429;
`;
const patched=template.replace('http {',()=> 'http {\n'+rules);
docker(['exec','-i',gateway,'sh','-c','cat > /home/kong/passage-nginx.template'],patched);
docker(['exec',gateway,'kong','reload','--nginx-conf','/home/kong/passage-nginx.template']);
const active=docker(['exec',gateway,'cat','/usr/local/kong/nginx.conf']);
assert(active.includes('limit_req zone=passage_auth burst=29 nodelay;'),'Limite absente de la configuration active');
console.log('OK : Kong local limite les connexions et inscriptions à 30 en rafale, puis 6/minute par IP.');
