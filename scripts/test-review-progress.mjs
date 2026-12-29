import {plural} from "../src/js/utils.js";
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const app = read('src/app.js');
const html = read('index.html');
const css = read('src/css/style.css');
function extract(name) {
  const start = app.indexOf('function ' + name + '(');
  assert.ok(start >= 0);
  return app.slice(start, app.indexOf('\n}', start) + 2);
}
for (const id of ['loadProgress','saveProgress']) {
  const block = html.split('id="'+id+'"')[1].split('\n  </div>')[0];
  const lines = [...block.matchAll(/<p class="progress-\w+">([^:]+):/g)].slice(0,3);
  assert.deepEqual(lines.map(match => match[1]), ['Tempo estimado','Etapa','Arquivo']);
  const nodes = {};
  const fake = () => ({classList:{toggle(){}},style:{},setAttribute(){},removeAttribute(){}});
  let now=0;
  const make = runInNewContext('('+extract('makeProgress')+')', {
    $: selector => nodes[selector] ??= fake(), sessionBusy:false,
    performance:{now:()=>now}, clearTimeout
  });
  const progress = make({...fake(),id});
  progress.set(0,'Iniciando');
  assert.equal(nodes['.eta'].textContent,'Calculando…');
  assert.equal(nodes.bdi.textContent,'—');
  now=3000;
  progress.set(.25,'Verificando',2,8,'foto.jpg');
  assert.equal(nodes['.eta'].textContent,'Cerca de 9 s');
  assert.equal(nodes['.stage'].textContent,'Verificando');
  assert.equal(nodes.bdi.textContent,'foto.jpg');
  progress.set(1,'Concluído');
  assert.equal(nodes['.eta'].textContent,'0 s');
  assert.equal(nodes.bdi.textContent,'—');
}
assert.match(extract('updateChrome'),/toggle\('result-actions', state.step === 4 && !!state.results\)/);
assert.match(css,/\.result-actions #backBtn, \.result-actions #nextBtn\s*\{[^}]*min-width:min-content;[^}]*overflow-wrap:normal;/);

// Exercita a entrada real de exportação até o primeiro efeito externo.
async function verify({apk=false,free=false,folder=false,source='files',mode='copy',build=false}, expected) {
  const effects=[];
  const state={step:4, mode,items:[{id:1,source}],preview:[{}],namingSettings:{pattern:'{original}'}};
  const original = JSON.stringify(state.items);
  const stop = new Error('fim do teste');
  const context={
    state,plural,isNativeAndroid:apk,isNativeAndroidApp:()=>apk,isFreeEdition:()=>free,
    isAppEditionConfigured:()=>true, collectNamingSettings(){},validatePattern:()=>({ok:true}),
    destinationHandle:folder?{kind:'saf-tree'}:null,
    account:{authorize:async()=>({remaining:1}),authorizePro:async()=>{effects.push('licença');}},
    toast:(_,kind)=>effects.push(kind),goTo:step=>state.step=step,
    ensureWritablePermission:async()=>{effects.push('pasta');return false;},
    confirmDialog:async()=>{effects.push('substituir');return false;},
    reviewSequence:0,$:()=>({}),setKeepScreenOn:async()=>{effects.push('exportar');throw stop;}
  };
  const flag=app.match(/const androidPackage = [^;]+;\s*const requiresCopyFolder = [^;]+;\s*const requiresProLicense = [^;]+;/)[0].replace('import.meta.env.VITE_ANDROID_PRO',JSON.stringify(String(build)));
  try {
    await runInNewContext(flag+'\n'+extract('missingCopyFolder')+'\nasync '+extract('runExport')+'\nrunExport()',context);
  } catch(e) { if (e!==stop) throw e; }
  assert.deepEqual(effects,expected);
  assert.equal(state.step, expected[0]==='warn'?3:4);
  assert.equal(JSON.stringify(state.items),original);
  assert.equal(state.namingSettings.pattern,'{original}');
}
for (const source of ['files','session']) {
  await verify({apk:true,source},['warn']);
  await verify({build:true,source},['warn']);
  await verify({apk:true,source,folder:true},['licença','pasta','error']);
  await verify({source},['exportar']);
}
await verify({apk:true,free:true},['warn']);
await verify({free:true},['exportar']);
await verify({apk:true,mode:'replace'},['licença','substituir']);
console.log('OK progresso, botões de resultado, pasta obrigatória nos APKs e downloads web');
