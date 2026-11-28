import { assertEquals } from 'jsr:@std/assert@1';
import { FournisseurSimule, traiterNotifications, type Notification } from './service.ts';
const messages:Notification[]=[{message_id:'a',recipient_id:'p',claim_id:'c',message_text:'Alerte neutre'},{message_id:'b',recipient_id:'p',claim_id:'d',message_text:'Rectification'}];
Deno.test('simulateur : succès sans appel externe',async()=>{
  const calls:unknown[]=[];
  const result=await traiterNotifications({reserver:()=>Promise.resolve(messages),terminer:(m,s)=>{calls.push([m.message_id,s]);return Promise.resolve(true);}},new FournisseurSimule(),2);
  assertEquals(result,{traites:2,simules:2,echecs:0,sansAcquittement:0});
  assertEquals(calls,[['a',true],['b',true]]);
});
Deno.test('port fournisseur : échec et acquittement manquant',async()=>{
  const result=await traiterNotifications({reserver:()=>Promise.resolve(messages),terminer:(m,s)=>Promise.resolve(m.message_id==='a'&&!s)},{envoyer:()=>Promise.reject(new Error('échec fictif'))},2);
  assertEquals(result,{traites:2,simules:0,echecs:1,sansAcquittement:1});
});
