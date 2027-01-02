import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {createHash} from 'node:crypto';
import { stageCopies, rowsForJob } from '../src/js/platform/backgroundCopies.js';
import { install } from './install-copy-service.mjs';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const app = read('src/app.js');
assert.match(app,/isNativeAndroid && state.mode === 'copy' && destinationHandle\?\.kind === 'saf-tree'/);
for (const edition of ['free','pro']) {
  const workflow = read('.github/workflows/android'+(edition==='free'?'_free':'')+'.yml');
  assert.match(workflow,/registerPlugin\(br.com.photokairos.copies.CopyPlugin.class\)/);
  assert.match(workflow,/node scripts\/install-copy-service.mjs/);
  const dir = mkdtempSync(join(tmpdir(),'pk-copies-'));
  try {
    mkdirSync(join(dir,'src/main'),{recursive:true});
    writeFileSync(join(dir,'build.gradle'),'namespace "br.com.photokairos.app.'+edition+'"');
    const manifest = join(dir,'src/main/AndroidManifest.xml');
    writeFileSync(manifest,'<manifest><application></application></manifest>');
    install(dir); install(dir);
    const xml = readFileSync(manifest,'utf8');
    for(const key of ['ACCESS_NETWORK_STATE','POST_NOTIFICATIONS','FOREGROUND_SERVICE_DATA_SYNC','FOREGROUND_SERVICE_MEDIA_PROCESSING','WAKE_LOCK','<service','<receiver'])
      assert.equal(xml.split(key).length,2);
    assert.equal(xml.split('android:exported="false"').length,3);
    const service = readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyService.java'),'utf8');
    assert.ok(service.includes('import br.com.photokairos.app.'+edition+'.R;'));
    assert.ok(xml.includes('android:stopWithTask="false"'));
    assert.ok(!service.includes('watchdog') && !service.includes('.setProgress('));
    assert.ok(service.includes('new CopyJob(') && service.includes('new Thread('));
    assert.ok(!service.includes('owner.cancel') && !service.includes('WebView.'));
    const io=readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyIO.java'),'utf8');
    const retry=readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyRetry.java'),'utf8');
    const releases=readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyReleases.java'),'utf8');
    assert.ok(!releases.includes('API_BASE') && !releases.includes('token='));
    assert.ok(releases.includes('copy_releases_v1') && releases.includes('.commit()'));
    assert.equal(releases.includes('photokairos-demo.'),process.env.VITE_DEMO_REWARDS==='true');
    assert.ok(service.indexOf('io.release(op)')>0 && service.indexOf('io.release(op)')<service.indexOf('releases.remove(op)'));
    assert.ok(service.includes('Aguardando liberação do crédito'));
    const network=readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyNetwork.java'),'utf8');
    for(const key of ['registerDefaultNetworkCallback','unregisterNetworkCallback','NET_CAPABILITY_VALIDATED','NET_CAPABILITY_INTERNET','onLost','onCapabilitiesChanged'])
      assert.ok(network.includes(key));
    assert.ok(service.includes('tracker.start()')&&service.includes('network.stop()'));
    assert.ok(io.includes('service.signal.begin(c)')&&io.includes('service.signal.end(c)'));
    assert.ok(retry.includes('MAX_WAIT') && io.includes('service.retry.call('));
    assert.ok(service.includes('boolean pro=io.authorize();') && service.includes('worker.execute(pro);'));
    assert.ok(service.includes('Aguardando conexão com a internet…'));
    assert.ok(service.includes('retry.active(') && service.includes('signal.notifyAll()'));
    assert.match(io,/MediaStore.setRequireOriginal/);
    assert.match(io,/fingerprint\(readBack\(target.getUri\(\)\)\)/);
    assert.ok(!io.includes('API_BASE'));
    assert.equal(io.includes('photokairos-demo.'),process.env.VITE_DEMO_REWARDS==='true');
    const layout = readFileSync(join(dir,'src/main/res/layout/copy_progress.xml'),'utf8');
    for(const id of ['title','bar','eta','elapsed','speed','stage','file']){
      assert.ok(layout.includes('@+id/copy_'+id));
      assert.ok(service.includes('R.id.copy_'+id));
    }
    for(const token of ['PARTIAL_WAKE_LOCK','wake.release()','stopForeground(true)','setSilent(true)','FLAG_IMMUTABLE','VISIBILITY_PRIVATE','onTimeout','current.id.equals(intent.getAction())']) assert.ok(service.includes(token));
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

assert.ok(app.includes('p?.total || p?.waiting'));
assert.ok(app.includes('isNativeAndroid && state.exporting && !state.items.length'));
assert.ok(app.includes('announce && response.authorized'));
const bytes=Buffer.alloc(1000000,107);
const expected=createHash('sha256').update(bytes).digest('base64');
for(const mode of ['cancel','complete','disk','metadata']){
  const data=[];
  let sealed,discarded=false;
  const plugin={
    async prepare(){return {id:'job'};},
    async append({offset,chunk}){
      if(mode==='disk')throw Error('full');
      assert.equal(Buffer.concat(data).length,offset);
      data.push(Buffer.from(chunk,'base64'));
    },
    async seal({job}){sealed=job;},
    async discard(){discarded=true;}
  };
  const promise=stageCopies({pairs:[{row:{id:1,name:'x.jpg'},output:{name:'y.jpg'}}],
    tree:'content://folder',destination:'folder',account:'a',allow:1,previous:[],report(){},
    cancelled:()=>mode==='cancel'&&data.length>0,plugin,
    async prepare(){
      if(mode==='metadata')throw Error('date');
      return {file:new File([bytes],'y.jpg'),date:'2026:12:31 20:00:00'};
    }
  });
  if(mode==='disk'){await assert.rejects(promise,/full/);assert.ok(discarded);continue;}
  const job=await promise;
  if(mode==='cancel'){assert.equal(job,null);assert.ok(discarded && !sealed);continue;}
  assert.ok(!discarded && sealed);
  if(mode==='metadata'){assert.equal(rowsForJob(job)[0].outcome,'error');continue;}
  assert.deepEqual(Buffer.concat(data),bytes);
  assert.equal(sealed.rows[0].hash,expected);
  assert.ok(!JSON.stringify(sealed).includes('token'));
  for(const state of ['pending','cancelled','running','interrupted']){
    const row=rowsForJob({...job,state})[0];
    assert.equal(row.outcome,state==='running'?'interrupted':state);
    assert.ok(!('hash' in row));
  }
  job.previous=[{id:1,ok:false},{id:2,ok:true}];
  job.rows[0].ok=true;
  assert.deepEqual(rowsForJob(job).map(r=>r.ok),[true,true]);
}
console.log('OK transferência em blocos, integridade, limpeza, recuperação, notificação e instalações Android');
