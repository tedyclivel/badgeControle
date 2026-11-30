// Charge limitée sur une instance fictive locale, pas un benchmark de production.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {login,request,demo} from './lib/http-local.mjs';
assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Recette locale fictive uniquement');
const a=await login('parent.a@demo.passage.test'),b=await login('parent.b@demo.passage.test');
const durations=[];
try{
  let cursor=0;
  const total=200;
  await Promise.all(Array.from({length:10},async()=>{
    for(;;){
      const i=cursor++;if(i>=total)return;
      const token=i%2===0?a:b;
      const own=i%4<2;
      const id=own?(i%2===0?demo.studentA:demo.studentB):(i%2===0?demo.studentB:demo.studentA);
      const start=performance.now();
      const r=await request('/rest/v1/parent_enfants?select=id&id=eq.'+id,{token});
      durations.push(performance.now()-start);
      assert.equal(r.data.length,own?1:0,'L’isolation parent doit rester effective sous requêtes simultanées');
      if(own)assert.equal(r.data[0].id,id);
    }
  }));
  durations.sort((a,b)=>a-b);
  assert.equal(durations.length,total);
  const p=n=>Math.round(durations[Math.ceil(durations.length*n)-1]);
  console.log('OK charge locale : '+total+' lectures, 10 concurrentes, isolation conservée ; p50='+p(.5)+'ms, p95='+p(.95)+'ms (runner, sans SLA).');
}finally{
  await Promise.all([a,b].map(token=>request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true})));
}
