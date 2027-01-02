import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {getStatus,usage,confirmReward,invalidateStatus,deleteAccount} from '../src/js/account/api.js';
import {snapshot,nativeMetrics,resetMetrics,releaseMetrics} from '../src/js/account/metrics.js';
import {releaseWatch,pendingText} from '../src/js/account/releaseWatch.js';
import {rewardSequence} from '../src/js/account/rewardSequence.js';
const originalFetch=globalThis.fetch,clock=Date.now;
let now=Date.parse('2027-01-02T12:00:00Z'),hits=0,pro=false;
const session={token:'fake',expires:now+86400000};
const panel=readFileSync(new URL('../src/js/account/panel.js',import.meta.url),'utf8');
try {
  Date.now=()=>now;
  globalThis.fetch=async url=>{
    if(url.includes('/status')){
      hits++;
      return Response.json({edition:pro?'pro':'free',unlimited:pro,remainingPhotos:10,dailyLimit:10,bonusPhotos:10});
    }
    return Response.json({ok:true,reserved:true,cancelled:true,chargedPhotos:1});
  };
  await Promise.all([getStatus(session),getStatus(session)]);
  now+=14999;await getStatus(session);
  assert.equal(hits,1);
  assert.equal(snapshot().shared,1);
  now++;await getStatus(session);assert.equal(hits,2);
  await getStatus({...session});assert.equal(hits,3);
  for(const action of ['reserve','commit','cancel']){
    const old=hits;
    await usage(session,action,'operation');
    await getStatus(session);
    assert.equal(hits,old+1);
  }
  now=Date.parse('2027-01-03T02:59:59Z');
  await getStatus(session);
  const prev=hits;
  now+=1001;
  await getStatus(session);assert.equal(hits,prev+1);
  pro=true;
  await getStatus(session,{fresh:true});
  now+=29999;
  await getStatus(session);assert.equal(hits,prev+2);
  const authorize=panel.slice(panel.indexOf('async authorizePro()'),panel.indexOf('async authorize()'));
  const scope={ready:Promise.resolve(),session,generation:1,getStatus,balance:{},showBalance(){}};
  const auth=runInNewContext('({'+authorize+'})',scope);
  await auth.authorizePro();
  pro=false;
  await assert.rejects(auth.authorizePro(),/exige uma conta Pro/);
  assert.equal(hits,prev+4);
  const leave=panel.slice(panel.indexOf('async function leave('),panel.indexOf('async function sync('));
  await runInNewContext(leave+';leave()', {...scope,invalidateStatus,clearTimeout,timer:null,releases:{reset(){}},
    button:{replaceChildren(){}},android:true,render(){},clearSession:async()=>{},channel:null,signOutAndroid:async()=>{}});
  await getStatus(session);
  assert.equal(hits,prev+5);
  await deleteAccount(session,'test');
  await getStatus(session);
  assert.equal(hits,prev+6);
  const delays=[];
  await assert.rejects(confirmReward(session,'op',()=>true,async ms=>delays.push(ms)),{code:'pending'});
  assert.deepEqual(delays,[1000,2000,3000,4000,6000]);
  assert.equal(hits,prev+12);
  resetMetrics();
  const job={id:'secret',network:{calls:{reserve:3,status:1,commit:2,cancel:1},byTypeMs:{reserve:45,commit:30},requestMs:75}};
  nativeMetrics(job,false);nativeMetrics(job,false);
  await getStatus(session,{fresh:true});
  assert.equal(snapshot().totalCalls,8);
  releaseMetrics({id:'other',network:{calls:{cancel:12}}});
  assert.equal(snapshot().totalCalls,8);
  releaseMetrics({id:job.id,network:{...job.network,calls:{...job.network.calls,cancel:2}}});
  assert.equal(snapshot().totalCalls,9);
  assert.ok(snapshot().requestMs>=75);
  assert.equal(snapshot().byTypeMs.reserve,45);
  assert.equal(snapshot().byTypeMs.commit,30);
  assert.equal(snapshot().calls.ssv,null);
  assert.doesNotMatch(JSON.stringify(snapshot()),/secret|fake|operationId/);
  const connectivity={state:'validated',waitMs:100,events:[{event:'offline'},{event:'validated'}]};
  nativeMetrics({...job,network:{...job.network,connectivity}},true);
  assert.deepEqual(snapshot().connectivity,connectivity);
  assert.equal(snapshot(false).connectivity,undefined);
  resetMetrics();assert.equal(snapshot().totalCalls,0);
  assert.equal(snapshot().connectivity,undefined);
}finally{Date.now=clock;globalThis.fetch=originalFetch;}
let task,elapsed=0,polls=0,note;
const delays=[];
const control=releaseWatch({available:()=>true,now:()=>elapsed,notify:text=>note=text,
  poll:async()=>polls++,clear:()=>task=null,set:(fn,ms)=>{delays.push(ms);task=fn;return 1;}});
control.track(true);
for(let i=0;i<20;i++){const fn=task;task=null;await fn();}
assert.deepEqual(delays.slice(0,5),[5000,10000,20000,60000,60000]);
assert.equal(polls,20);assert.equal(note,pendingText);assert.ok(!task);
elapsed=60000;control.focus();assert.ok(!task);
elapsed++;control.focus();assert.equal(delays.at(-1),5000);
control.reset();control.track(true);assert.equal(delays.at(-1),5000);
control.reconnect();assert.equal(delays.at(-1),0);
control.track(false);assert.ok(!task);
assert.match(panel,/refresh.onclick = .*releases.reset\(\).*sync\(false,true\)/);
for(const legacy of [false,true]){
  let reads=0,ads=0;
  const state=()=>({unlimited:false,remainingPhotos:ads*10,rewardCount:ads,quotaDate:'today'});
  const success=await rewardSequence({count:20,bonus:10,valid:()=>true,status:async()=>{reads++;return state();},
    ask:async()=>true,watch:async()=>({rewarded:true}),claim:async()=>{ads++;return legacy?undefined:state();}});
  assert.equal(ads,2);assert.equal(reads,legacy?3:1);assert.equal(success,true);
}
console.log('OK cache, invalidação, Pro, logout, diagnóstico, liberações e recibos de vídeo');
const remember=panel.slice(panel.indexOf('  function receiptKey'),panel.indexOf('  function observeStatus'));
const storage=new Map();
const scope={accountStore:'test',accountId:'A',enabled:true,demo:false,localStorage:{
  getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)
}};
const receipts=runInNewContext(remember+';({rememberReward,pendingReward})',scope);
const id=crypto.randomUUID();
receipts.rememberReward(id);
assert.equal(receipts.pendingReward(),id);
scope.accountId='B';assert.equal(receipts.pendingReward(),undefined);
scope.accountId='A';receipts.rememberReward(null);assert.equal(receipts.pendingReward(),undefined);
let intents=0;
await assert.rejects(rewardSequence({count:20,bonus:10,valid:()=>true,status:async()=>({remainingPhotos:0}),
  ask:async()=>true,begin:async()=>{intents++;return id;},watch:async()=>({rewarded:true}),
  claim:async()=>{throw Object.assign(Error('aguarde'),{code:'pending'});}}),{code:'pending'});
assert.equal(intents,1);
let notice;
assert.equal(await rewardSequence({count:10,bonus:10,valid:()=>true,status:async()=>({remainingPhotos:0}),
  ask:async()=>true,begin:async()=>id,watch:async()=>({rewarded:true}),notify:text=>notice=text,
  claim:async()=>({creditedDate:'2027-01-01',quotaDate:'2027-01-02',remainingPhotos:0})}),false);
assert.match(notice,/expiraram/);
console.log('OK pendência por conta, intenção única e crédito do dia anterior');
