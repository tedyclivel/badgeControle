import assert from 'node:assert/strict';
export async function lienConfirmation(email,apiOrigin){
  const root=new URL(apiOrigin);
  const mail=new URL(process.env.PASSAGE_MAILPIT_URL||'http://127.0.0.1:'+(Number(root.port)+3));
  for(const u of [root,mail])assert(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&!u.username&&!u.password,'Messagerie locale uniquement');
  let item;
  for(let i=0;i<30&&!item;i++){
    const r=await fetch(new URL('/api/v1/messages',mail),{signal:AbortSignal.timeout(5000)});
    assert(r.ok,'Mailpit inaccessible');
    item=(await r.json()).messages?.find(m=>m.To?.some(t=>t.Address?.toLowerCase()===email.toLowerCase()));
    if(!item)await new Promise(r=>setTimeout(r,1000));
  }
  assert(item?.ID,'Aucun mail de confirmation local');
  const response=await fetch(new URL('/api/v1/message/'+encodeURIComponent(item.ID),mail),{signal:AbortSignal.timeout(5000)});
  assert(response.ok,'Courriel local inaccessible');
  const message=await response.json();
  const html=String(message.HTML??'')+' '+String(message.Text??'');
  const link=html.match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/i)?.[0]?.replaceAll('&amp;','&');
  assert(link,'Lien de confirmation absent du courriel');
  let confirm;
  try{confirm=new URL(link)}catch{throw Error('Lien de confirmation invalide')}
  assert(confirm.pathname==='/auth/v1/verify'&&confirm.searchParams.get('token')&&confirm.searchParams.get('type')==='signup','Lien de confirmation inattendu');
  return root.origin+confirm.pathname+confirm.search;
}
