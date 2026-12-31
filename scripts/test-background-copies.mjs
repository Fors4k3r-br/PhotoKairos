import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { beginCopies, summary } from '../src/js/platform/backgroundCopies.js';
import { install } from './install-copy-service.mjs';

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
const app = read('src/app.js');
assert.match(app,/isNativeAndroid && state.mode === 'copy' && destinationHandle\?\.kind === 'saf-tree'/);
assert.match(app,/finally \{\s*const cancelled = wasCancelled\(\);\s*saveProgress.report = null;\s*if \(service\) await service.finish/);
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
    for(const key of ['POST_NOTIFICATIONS','FOREGROUND_SERVICE_DATA_SYNC','FOREGROUND_SERVICE_MEDIA_PROCESSING','WAKE_LOCK','<service','<receiver'])
      assert.equal(xml.split(key).length,2);
    assert.equal(xml.split('android:exported="false"').length,3);
    const service = readFileSync(join(dir,'src/main/java/br/com/photokairos/copies/CopyService.java'),'utf8');
    assert.ok(service.includes('import br.com.photokairos.app.'+edition+'.R;'));
    const layout = readFileSync(join(dir,'src/main/res/layout/copy_progress.xml'),'utf8');
    for(const id of ['title','bar','eta','elapsed','speed','stage','file']){
      assert.ok(layout.includes('@+id/copy_'+id));
      assert.ok(service.includes('R.id.copy_'+id));
    }
    for(const token of ['PARTIAL_WAKE_LOCK','wake.release()','stopForeground(true)','setSilent(true)','FLAG_IMMUTABLE','VISIBILITY_PRIVATE','onTimeout','current.id.equals(intent.getAction())']) assert.ok(service.includes(token));
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

for(const mode of ['ok','denied','startFail','stopFail']) {
  let id, emit, cancelled=0, removed=0, finished=0;
  const warnings=[], reports=[];
  const plugin={
    async addListener(name,fn){assert.equal(name,'cancel'); emit=fn;return {async remove(){removed++}}},
    async start(data){id=data.id;if(mode==='startFail') throw Error();return {visible:mode!=='denied'}},
    async advance(data){assert.equal(data.id,id);return {allowed:data.index===0}},
    async progress(data){reports.push(data)},
    async finish(data){assert.equal(data.id,id);finished++;if(mode==='stopFail') throw Error()}
  };
  const job=await beginCopies({plugin,cancel:()=>cancelled++,warn:msg=>warnings.push(msg)});
  if(mode==='startFail') {assert.equal(job,null);assert.equal(removed,1);assert.match(warnings[0],/Mantenha/);continue;}
  assert.equal(warnings.length,mode==='denied'?1:0);
  assert.equal(await job.advance(0,2),true);
  const snapshot={percent:30,eta:'5 s',elapsed:'2 s',speed:'20 fotos/min',stage:'Conferindo',file:'foto.jpg',label:'Foto 1 de 2 · 30%'};
  job.paint(snapshot);
  assert.deepEqual(reports,[{id,...snapshot}]);
  emit({id:'old'});assert.equal(cancelled,0);
  emit({id});assert.equal(cancelled,1);
  assert.equal(await job.advance(1,2),false);
  await job.finish({});await job.finish({});
  emit({id});job.paint({percent:100});
  assert.equal(cancelled,1);assert.equal(removed,1);assert.equal(finished,1);assert.equal(reports.length,1);
  if(mode==='stopFail') assert.equal(warnings.length,1);
}
for(const [status,expected] of [['pending','parcial'],['error','erros'],['interrupted','interrompido'],['cancelled','cancelado'],['saved','concluído']]){
  const result=summary([{ok:true},{ok:status==='saved',outcome:status}],status==='cancelled',false,'12 s');
  assert.ok(result.title.endsWith(expected));
  assert.ok(result.text.includes('12 s'));
  assert.ok(result.text.includes(status==='saved'?'2 fotos salvas':'1 foto salva'));
}
assert.match(summary([{ok:true}],false,true,'1 s').title,/interrompido/);

// Ocultar a tela não altera a sequência reserva → escrita → confirmação.
// Cancelar na notificação bloqueia o item seguinte antes da reserva.
const extract=name=>{const start=app.indexOf('function '+name+'(');return app.slice(start,app.indexOf('\n}',start)+2)};
for(const when of ['reserve','saved','denied','complete']) {
  const actions=[],rows=[];
  const context={document:{hidden:true},state:{},exportCancelRequested:false,
    destinationHandle:{kind:'saf-tree'},saveProgress:{set(){}},formatDate:String,formatExifDate:String,toast(){},
    getNamedExportPairs:()=>[1,2].map(id=>({item:{id,file:{name:id+'.jpg'}},date:id,output:{}})),
    saveCopyToDirectory:async()=>{actions.push('write');if(when==='saved')context.exportCancelRequested=true;return {}}
  };
  const run=runInNewContext(extract('upsertExportResult')+'\nasync '+extract('exportCopies')+'\nexportCopies',context);
  const stopped=await run(rows,2,{
    async reserve(){actions.push('reserve');if(when==='reserve')context.exportCancelRequested=true;return 'op'},
    async finish(id,ok){actions.push(ok?'commit':'cancel')}
  },{async advance(i,total){assert.equal(total,2);return when!=='denied'}});
  assert.equal(stopped,when==='denied');
  const one=['reserve','write','commit'];
  assert.deepEqual(actions,{reserve:['reserve','cancel'],saved:one,denied:[],complete:[...one,...one]}[when]);
  assert.equal(rows.length,2);
}
console.log('OK serviço de cópias, notificação, cancelamento, saldo, resultados e instalação Free/Pro');
