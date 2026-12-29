import assert from 'node:assert/strict';
import {installResume} from '../src/js/account/resume.js';
import {getStatus,deleteAccount} from '../src/js/account/api.js';
import {exportQuota} from '../src/js/account/quota.js';

let now=3000, last=1000, refreshes=0, available=true;
const timers=new Map(), win=new EventTarget(),doc=new EventTarget();
win.clearTimeout=id=>timers.delete(id);
win.setTimeout=(task,delay)=>timers.set(task,{at:now+delay,task}) && task;
const advance=ms=>{
  now+=ms;
  for(const [key,{at,task}] of timers) if(at<=now){timers.delete(key);task();}
};
installResume({win,doc,refresh:()=>{refreshes++;last=now;},now:()=>now,lastAttempt:()=>last,available:()=>available});
win.dispatchEvent(new Event('focus'));
doc.dispatchEvent(new Event('visibilitychange'));
assert.equal(timers.size,1);
advance(7999);
assert.equal(refreshes,0);
advance(1);
assert.equal(refreshes,1);
win.dispatchEvent(new Event('focus'));
doc.hidden=true;
advance(11000);
assert.equal(refreshes,1);
doc.hidden=false;
win.dispatchEvent(new Event('online'));
advance(300);
assert.equal(refreshes,2);
available=false;
win.dispatchEvent(new Event('focus'));
advance(11000);
assert.equal(refreshes,2);

const session={token:'fixture',expires:Date.now()+60000};
const original=globalThis.fetch;
const store=new Map();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)
}});
try {
  const quota=exportQuota(session,{accountId:'test',remainingPhotos:1},()=>true);
  for(const [status,reason,code] of [
    [409,'daily-quota-exceeded','QUOTA_LIMIT'],[409,'operation-id-conflict','CONFLICT'],
    [403,'origin-not-allowed','FORBIDDEN'],[403,'daily-quota-exceeded','QUOTA_LIMIT']
  ]){
    globalThis.fetch=async()=>Response.json({error:reason},{status});
    await assert.rejects(quota.reserve(),{code,status});
  }
  globalThis.fetch=async()=>Response.json({},{status:503});
  await assert.rejects(getStatus(session),{code:'UNAVAILABLE'});
  globalThis.fetch=async()=>{throw new TypeError('fetch failed');};
  await assert.rejects(getStatus(session),{code:'NETWORK_ERROR'});
  Object.defineProperty(globalThis.navigator,'onLine',{configurable:true,value:false});
  await assert.rejects(getStatus(session),{code:'OFFLINE'});
  await assert.rejects(quota.reserve(),{code:'OFFLINE'});
  delete globalThis.navigator.onLine;
  globalThis.fetch=async()=>{throw new DOMException('aborted','AbortError');};
  await assert.rejects(getStatus(session),{code:'TIMEOUT'});
  globalThis.fetch=async(url,options)=>{
    assert.ok(url.endsWith('/api/account/delete'));
    assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{confirm:'DELETE'});
    assert.equal(options.headers.Authorization,'Bearer fixture');
    return Response.json({ok:true});
  };
  await deleteAccount(session);
} finally {globalThis.fetch=original;}
console.log('OK foco, cooldown, reconexão, erros de rede, cota, conflito e pedido de exclusão');
