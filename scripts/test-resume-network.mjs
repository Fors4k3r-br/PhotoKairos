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

const phone=new EventTarget(), screen=new EventTarget();
phone.clearTimeout=win.clearTimeout;
phone.setTimeout=win.setTimeout;
let attempts=0;
installResume({win:phone,doc:screen,android:true,available:()=>true,
  refresh:async()=>{attempts++;return attempts<3?'retry':undefined;}});
phone.dispatchEvent(new Event('online'));
phone.dispatchEvent(new Event('online'));
for (const delay of [100,500,1200,5000]) { advance(delay); await Promise.resolve(); }
assert.equal(attempts,3);
phone.dispatchEvent(new Event('online'));
phone.dispatchEvent(new Event('offline'));
advance(5000);
assert.equal(attempts,3);
const {removeWithProof}=await import('../src/js/account/deletion.js');
for(const scenario of ['cancel','decline','changed','success','timeout']){
  const sent=[];
  let progress=0;
  const result=removeWithProof({session, valid:()=>scenario!=='changed',
    send:async(s,token)=>{
      assert.equal(s,session);
      sent.push(token);
      if(!token) throw Object.assign(new Error(),{code:scenario==='timeout'?'TIMEOUT':'RECENT_LOGIN'});
    },
    proof:async()=>scenario==='cancel'?null:'credential',
    confirm:async()=>scenario!=='decline', progress:()=>progress++
  });
  if(['timeout','changed'].includes(scenario)) await assert.rejects(result);
  else assert.equal(await result,scenario==='success');
  assert.deepEqual(sent,scenario==='success'?[undefined,'credential']:[undefined]);
  assert.equal(progress,scenario==='success'?1:0);
}
const {readFileSync}=await import('node:fs');
for(const name of ['wrangler.demo.toml.example','wrangler.toml.example','OPERACAO.md']){
  const file=readFileSync(new URL('../worker/'+name,import.meta.url),'utf8');
  assert.ok(file.includes('0 4 * * SUN') && !file.includes('0 4 * * 0'));
}
console.log('OK cron SUN, reconexão Android, confirmação Google, desistência e falha sem repetição da exclusão');
const {runDeletion}=await import('../src/js/account/deletion.js');
const elements={accountOperation:{querySelector:()=>({}),showModal(){this.open=true},close(){this.open=false}},operationTitle:{},operationText:{},operationGoogle:{replaceChildren(){}}};
const savedWindow=globalThis.window, savedDocument=globalThis.document;
try {
  globalThis.document={getElementById:key=>elements[key]};
  globalThis.window={google:{accounts:{id:{
    initialize({callback}){this.callback=callback},
    renderButton(){queueMicrotask(()=>this.callback({credential:'fixture'}))}
  }}}};
  for(const accepted of [false,true]){
    const notes=[];
    let calls=0;
    globalThis.fetch=async()=>++calls===1?Response.json({error:'recent-login-required'},{status:403}):Response.json({ok:true});
    assert.equal(await runDeletion({session,valid:()=>true,ask:async()=>accepted,status:m=>notes.push(m)}),accepted);
    assert.deepEqual(notes,['Verificando solicitação…','Confirmando sua identidade…','Aguardando confirmação…',...(accepted?['Excluindo sua conta…']:[])]);
    assert.equal(calls,accepted?2:1);
    assert.equal(elements.accountOperation.open,false);
  }
} finally {
  globalThis.window=savedWindow;
  globalThis.document=savedDocument;
  globalThis.fetch=original;
}
const panelSource=readFileSync(new URL('../src/js/account/panel.js',import.meta.url),'utf8');
assert.ok(panelSource.includes("toast('Exclusão cancelada. Sua conta foi mantida.', 'info')"));
assert.doesNotMatch(panelSource,/libera 10 fotos até a meia-noite/);
