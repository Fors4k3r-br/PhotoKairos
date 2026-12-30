import assert from 'node:assert/strict';
import { adsNeeded, rewardSequence } from '../src/js/account/rewardSequence.js';

assert.deepEqual([0,1,10,11,31].map(n => adsNeeded(n,0,10)), [0,1,1,2,4]);
assert.equal(adsNeeded(31,12,10),2);
async function simulate(count, available, responses, overrides={}) {
  const prompts=[], ids=new Set();
  let watches=0;
  const process = await rewardSequence({
    count, pending:true, bonus:10,
    valid:()=>true, notify:()=>{},
    status:async()=>({rewardWarningAt:10,rewardCount:0,remainingPhotos:available,quotaDate:'today'}),
    ask:async prompt=>{prompts.push(prompt);return responses.shift() ?? false;},
    watch:async()=>{watches++;return {rewarded:true};},
    claim:async(id,date)=>{
      assert.equal(date,'today');
      assert.ok(!ids.has(id));
      ids.add(id);
      available+=10;
    },
    ...overrides
  });
  return {process,available,prompts,watches};
}
const batch=await simulate(31,0,[true,true,true,true,true]);
assert.equal(batch.process,true);
assert.equal(batch.watches,4);
assert.equal(batch.available,40);
assert.match(batch.prompts[0].text,/4 anúncios/);
assert.match(batch.prompts[4].text,/9 créditos/);
for(let i=1;i<4;i++) assert.equal(batch.prompts[i].okLabel,'Próximo anúncio');
const stopped=await simulate(31,0,[true,false]);
assert.equal(stopped.available,10);
assert.equal(stopped.process,false);
assert.equal(stopped.watches,1);
assert.equal((await simulate(31,31,[false])).watches,0);
assert.equal((await simulate(0,0,[true,true])).watches,1);
assert.equal((await simulate(31,0,[true],{watch:async()=>({rewarded:false})})).available,0);
assert.equal((await simulate(31,0,[true],{status:async()=>({unlimited:true})})).watches,0);
let reads=0;
const changed=await simulate(31,0,[true,false],{status:async()=>({remainingPhotos:reads++ ? 35 : 0,quotaDate:'today'})});
assert.equal(changed.prompts[1].cancelLabel,'Voltar');
assert.equal(changed.process,false);
assert.equal(changed.watches,1);
console.log('OK: anúncios por lote, atualização remota, saldo suficiente, cancelamento, Início e Pro.');
const { confirmReward }=await import('../src/js/account/api.js');
let msg;
for(const rewardCount of [9,10,11]) {
  const status=async()=>({rewardCount,rewardWarningAt:10,remainingPhotos:1,quotaDate:'today'});
  const accepted=await simulate(0,1,[true],{status});
  assert.equal(accepted.watches,1);
  assert.equal(accepted.available,11);
  assert.equal(accepted.prompts[0].title.includes('expiram'),rewardCount>=10);
  assert.match(accepted.prompts[0].callouts[0].text,/não são cumulativos/);
  assert.equal(accepted.prompts[0].tone,rewardCount>=10?'warning':'info');
  assert.equal((await simulate(0,1,[false],{status})).watches,0);
}
const steps=[];
const run=await simulate(0,0,[true],{begin:async()=>{steps.push('intent');return 'custom';},watch:async id=>{steps.push(id);return {rewarded:true}},claim:async()=>{steps.push('ssv')}});
assert.deepEqual(steps,['intent','custom','ssv']);
assert.equal(run.prompts[0].title,'Ganhar mais 10 fotos hoje');
assert.equal(run.prompts[0].cancelLabel,'Agora não');
assert.doesNotMatch(run.prompts[0].text,/até 10 vídeos por dia/);
await simulate(0,0,[true],{watch:async()=>({rewarded:false,diagnostic:{stage:'reward-validation'}}),notify:m=>msg=m});
assert.match(msg,/Nenhuma recompensa/);
const oldFetch=globalThis.fetch;
try {
  let polls=0;
  const session={token:'test',expires:Date.now()+100000};
  globalThis.fetch=async url=>{
    assert.ok(url.endsWith('/api/status?operationId=test'));
    return Response.json({edition:'free',unlimited:false,remainingPhotos:20,dailyLimit:20,bonusPhotos:10,creditedDate:++polls===3?'today':null});
  };
  assert.equal((await confirmReward(session,'test',()=>true,async()=>{})).creditedDate,'today');
  assert.equal(polls,3);
  await assert.rejects(confirmReward(session,'test',()=>true,async()=>{}),{code:'pending'});
  assert.equal(polls,10);
} finally {globalThis.fetch=oldFetch;}
const shortage=await simulate(31,0,[false],{status:async()=>({rewardCount:9,rewardWarningAt:10,remainingPhotos:0})});
assert.match(shortage.prompts[0].text,/4 anúncios/);
assert.equal((await simulate(2,2,[true],{status:async()=>({rewardCount:10,rewardWarningAt:10,remainingPhotos:2})})).process,true);
assert.match(run.prompts[0].text,/no seu saldo de hoje/);
