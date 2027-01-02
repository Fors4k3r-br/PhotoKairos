import {exportQuota,syncQuota} from '../src/js/account/quota.js';
import {snapshot,resetMetrics} from '../src/js/account/metrics.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function extract(name){
  const start=app.indexOf('function '+name+'(');
  return app.slice(start,app.indexOf('\n}',start)+2);
}
const store=new Map();
globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
for(const name of ['exportCopies','exportReplace']){
 for(const mode of ['32','50','100','partial','cancel','offline','lost','zero','error','reload']){
  resetMetrics();store.clear();
  const session={token:'test',expires:Date.now()+600000};
  const size=Number(mode)||32;
  const pairs=Array.from({length:size},(_,id)=>({item:{id,handle:{},file:{name:id+'.jpg'}},date:1,output:{}}));
  let writes=0,used=0,balance=mode==='partial'?15:size,lose=mode==='lost';
  const held=new Map(),completed=new Map(),requests=[],commits=[];
  const status={accountId:'test',edition:'free',unlimited:false,blockSize:10,dailyLimit:size,bonusPhotos:size,remainingPhotos:size};
  const write=async()=>{
    if(mode==='error')throw Error('falha');
    assert.ok(held.size===1&&writes-used<[...held.values()][0]);
    if(++writes===13&&mode==='cancel')context.exportCancelRequested=true;
    return {savedAs:'ok',confirmed:1};
  };
  const context={state:{gpsReplaceExcludedIds:new Set()},getNamedExportPairs:()=>pairs,getOrderedExportPairs:()=>pairs,
    destinationHandle:{},exportCancelRequested:false,getPreserveLastModified:()=>false,formatDate:String,formatExifDate:String,
    getBackup:async()=>({bytes:{}}),matchesFileBytes:async()=>true,savePendingBackup:async()=>{},deleteBackup:async()=>{},
    markBackupCommitted:async()=>{},releaseThumbnail(){},saveProgress:{set(){}},toast(){},confirmsDate:()=>true,
    readPhotoMetadata:async()=>({date:1}),resolveReadableSourceFile:async()=>({}),ensureWritablePermission:async()=>true,
    writePhotoDate:async()=>({file:{}}),overwriteTargetFile:write,saveCopyToDirectory:write};
  globalThis.fetch=async(url,opts)=>{
    const type=url.split('/').pop();
    if(type==='status')return Response.json({...status,remainingPhotos:balance});
    const {operationId:id,photoCount:n}=JSON.parse(opts.body);
    if(type==='reserve'){
      if(mode==='offline'&&used===20)throw Error('offline');
      const count=Math.min(balance,n);
      requests.push(n);held.set(id,count);
      if(mode==='zero')context.exportCancelRequested=true;
      return Response.json({ok:true,reserved:count});
    }
    if(type==='cancel'){held.delete(id);return Response.json({ok:true,cancelled:true});}
    if(!completed.has(id)){
      assert.ok(held.get(id)>=n);
      commits.push(n);balance-=n;used+=n;completed.set(id,n);held.delete(id);
    }
    if(lose)throw Error('resposta perdida');
    return Response.json({ok:true,chargedPhotos:completed.get(id)});
  };
  const q=exportQuota(session,await syncQuota(session,{fresh:true}),()=>true);
  if(mode==='reload'){
    for(let i=0;i<3;i++)await q.finish(await q.reserve(10-i),true);
    await syncQuota(session);assert.equal(used,0);
    const after=await import('../src/js/account/quota.js?reload='+name);
    await after.syncQuota(session);assert.equal(used,3);assert.equal(store.size,0);
    await q.flush();assert.equal(used,3);continue;
  }
  const run=runInNewContext(extract('upsertExportResult')+'\nasync '+extract(name)+'\n'+name,context);
  const results=[];
  await run(results,size,q);
  if(mode==='lost'||mode==='offline'){lose=false;await syncQuota(session,{fresh:true});}
  assert.equal(store.size,0);
  assert.equal(held.size,0);
  assert.equal(used,({partial:15,cancel:13,offline:20,lost:10,zero:0,error:0})[mode]??size);
  assert.equal(used,writes);
  assert.equal(results.filter(r=>r.ok).length,used);
  if(mode==='partial')assert.equal(results.filter(r=>r.outcome==='pending').length,17);
  if(mode==='offline')assert.match(results.at(-1).error,/servidor|conexão/);
  if(mode==='cancel')assert.deepEqual(commits,[10,3]);
  if(Number(mode)){
    await syncQuota(session,{fresh:true});await syncQuota(session,{fresh:true});
    assert.equal(requests.length,Math.ceil(size/10));assert.deepEqual(requests,commits);
    const report=snapshot();
    assert.equal(report.totalCalls,3+2*requests.length);
    assert.ok(Number.isFinite(report.byTypeMs.commit));
    console.log(name,size,JSON.stringify(report.calls),report.totalCalls);
  }
 }
}
console.log('OK JS blocos, cancelamento, saldo parcial, falhas de gravação e rede, recibo perdido e reabertura');

store.clear();
const id=crypto.randomUUID(), key='photokairos.usage.test';
store.set(key,'commit:'+id+':3');
globalThis.fetch=async url=>url.endsWith('/status')
  ?Response.json({accountId:'test',edition:'free',unlimited:false,dailyLimit:0,remainingPhotos:0,bonusPhotos:0})
  :Response.json({error:'daily-quota-exceeded'},{status:409});
await assert.rejects(syncQuota({token:'t',expires:Date.now()+10000}),/expirada/);
assert.equal(store.size,0);
