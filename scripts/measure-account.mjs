// Rode em processo isolado. Mesmo roteiro de abertura, revisão, autorização,
// gravação e retorno ao painel, com pasta e transporte simulados.
import {readFileSync,existsSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {getStatus} from '../src/js/account/api.js';
import {syncQuota,exportQuota} from '../src/js/account/quota.js';
import {APP_VERSION} from '../changelog.js';
const metrics=existsSync(new URL('../src/js/account/metrics.js',import.meta.url)) ?
  await import('../src/js/account/metrics.js'):null;
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
function extract(name){
  const start=app.indexOf('function '+name+'(');
  return app.slice(start,app.indexOf('\n}',start)+2);
}
const storage=new Map();
globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
for(const blockSize of [1,10])for(const size of [32,50,100]){
  metrics?.resetMetrics();
  const session={token:'local',expires:Date.now()+60000};
  const counts={status:0,reserve:0,commit:0,cancel:0};
  const ids=new Map();
  let used=0;
  globalThis.fetch=async(url,opts)=>{
    const type=url.split('/').pop();
    counts[type]++;
    if(type==='status')return Response.json({blockSize,accountId:'A',edition:'free',unlimited:false,remainingPhotos:size-used,dailyLimit:size,bonusPhotos:size});
    const {operationId:id,photoCount:n=1}=JSON.parse(opts.body);
    if(type==='reserve'){ids.set(id,n);return Response.json({ok:true,reserved:blockSize===1?true:n});}
    assert.equal(n,ids.get(id));used+=n;
    assert.ok(ids.delete(id));
    return Response.json({ok:true,chargedPhotos:n});
  };
  const pairs=Array.from({length:size},(_,id)=>({item:{id,file:{name:id+'.jpg'}},date:1,output:{}}));
  const run=runInNewContext(extract('upsertExportResult')+'\nasync '+extract('exportCopies')+'\nexportCopies',{
    getNamedExportPairs:()=>pairs,state:{},destinationHandle:{},exportCancelRequested:false,
    formatDate:String,formatExifDate:String,saveProgress:{set(){}},toast(){},
    saveCopyToDirectory:async item=>({savedAs:item.file.name,confirmed:1})
  });
  await syncQuota(session);
  await getStatus(session);
  const quota=exportQuota(session,await syncQuota(session,{fresh:true}),()=>true);
  const results=[];
  await run(results,size,quota);
  await syncQuota(session,{fresh:true});
  await syncQuota(session);
  assert.equal(results.filter(r=>r.ok).length,size);
  assert.equal(ids.size,0);
  assert.equal(used,size);
  assert.equal(counts.reserve,Math.ceil(size/blockSize));
  assert.equal(counts.commit,Math.ceil(size/blockSize));
  const report=metrics?.snapshot();
  if(report)for(const k in counts)assert.equal(report.calls[k],counts[k]);
  console.log(APP_VERSION,"bloco",blockSize,size,JSON.stringify(counts),Object.values(counts).reduce((a,b)=>a+b),JSON.stringify(report||null));
}
