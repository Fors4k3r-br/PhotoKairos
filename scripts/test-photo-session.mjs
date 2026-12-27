import assert from 'node:assert/strict';
import {snapshot,readSnapshot,restore} from '../src/js/photoSession.js';
import {APP_VERSION} from '../changelog.js';
import {normalizeSettings} from '../src/js/naming.js';
const items=['a','b','c'].map(id=>({id,file:{name:id+'.jpg',size:80,lastModified:123,bytes:'secret'},thumbnail:'secret',gpsLatitude:23.123,absolutePath:'C:\\secret'}));
const schedule={mode:'window',startDate:'2026-12-26',endDate:'2026-12-27',startTime:'12:00',endTime:'14:00',intervalMin:12};
const state={items,mode:'copy',preserveLastModified:true,intervalChoice:'custom',token:'secret',groups:[
  {...schedule,mode:'interval',name:'Família',id:'g',memberIds:['c','a'],followQueue:false,location:'secret'}],
  entries:[{kind:'group',id:'g'},{kind:'photo',id:'b'}],
  namingSettings:normalizeSettings({pattern:'{n}_{original}',seqStart:13,seqDigits:4,folders:'bydate',extCase:'upper',jpegToJpg:true,onConflict:'skip'})};
const json=JSON.stringify(snapshot(state,schedule));
assert.doesNotMatch(json,/gps|latitud|longitud|23\.123|token|secret|thumbnail|bytes|absolutePath|data:image|content:|file:\/\//i);
assert.throws(()=>readSnapshot('{"schemaVersion":2}'),/desconhecida/);
const s=readSnapshot(json);
assert.equal(s.appVersion,APP_VERSION);
assert.deepEqual(s.dates,schedule);
const files=items.map(x=>({...x,id:x.id+'2'})).reverse();
const restored=restore(s,files);
assert.deepEqual(restored.items.map(i=>i.id),['a2','b2','c2']);
assert.deepEqual(restored.groups[0].memberIds,['c2','a2']);
assert.equal(restored.groups[0].followQueue,false);
assert.equal(restored.groups[0].name,'Família');
assert.deepEqual(restored.entries,[{kind:'group',id:restored.groups[0].id},{kind:'photo',id:'b2'}]);
assert.deepEqual(restored.namingSettings,state.namingSettings);
const again=snapshot(restored,s.dates);
for(const k of Object.keys(s)) if(k!=='savedAt') assert.deepEqual(again[k],s[k]);
for(const field of ['size','lastModified']) {
  const partial=restore(s,[files[0],{...files[1],file:{...files[1].file,[field]:1}}]);
  assert.equal(partial.missing.length,2);
  assert.match(partial.missing[1].reason,/diferente/);
  assert.deepEqual(partial.groups[0].memberIds,['c2']);
  assert.equal(partial.entries.length,1);
}
assert.throws(()=>snapshot({...state,groups:[{...state.groups[0],name:'/private/secret'}]},schedule));
console.log('OK sessão, privacidade, grupos, associação e ausências');

import { readFileSync } from 'node:fs';
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
assert.match(app,/const proSessions = isAppEditionConfigured\(\) && !isFreeEdition\(\)/);
assert.match(app,/function installSessions\(\) \{\s*if \(!proSessions\) return;/);
assert.ok(app.includes("$('#sessionReview').hidden=!proSessions"));
assert.ok(app.includes('await account.authorizePro();') && app.indexOf('await account.authorizePro();')<app.indexOf('await work();',app.indexOf('async function sessionOperation')));
for(const fn of ['savePhotoSession','openPhotoSession'])
  assert.match(app.split('async function '+fn)[1].split('\n}')[0],/await sessionOperation/);
assert.ok(app.includes("state.mode !== 'copy' && state.items.some(item=>item.source==='session')"));
import {packSession,unpackSession} from '../src/js/sessionZip.js';
import {createZipBlob} from '../src/js/zip.js';
const real=items.map(({id},i)=>({id,file:new File([new Uint8Array(80).fill(i+1)],'igual.jpg',{type:'image/jpeg',lastModified:123})}));
const before=snapshot({...state,items:real,mode:'replace'},schedule);
before.photos[0].scheduledLocal=[2026,12,26,12,0,0];
const archive=await packSession(before,4,real,i=>i.file);
const {manifest,restored:loaded}=await unpackSession(archive);
assert.equal(manifest.step,4);
assert.equal(loaded.mode,'copy');
assert.deepEqual(manifest.photos[0].scheduledLocal,before.photos[0].scheduledLocal);
assert.deepEqual(loaded.groups[0].memberIds,[loaded.items[2].id,loaded.items[0].id]);
assert.deepEqual(loaded.entries.map(e=>e.id),[loaded.groups[0].id,loaded.items[1].id]);
assert.deepEqual(loaded.namingSettings,before.naming);
assert.deepEqual(manifest.dates,schedule);
assert.match(manifest.photos[2].path,/01 - Família/);
assert.match(manifest.photos[1].path,/Sem grupo/);
for(const [i,item] of loaded.items.entries()){
  assert.equal(item.file.name,'igual.jpg');
  assert.deepEqual(await item.file.arrayBuffer(),await real[i].file.arrayBuffer());
}
await assert.rejects(unpackSession(archive.slice(0,-1)));
const damaged=Buffer.from(await archive.arrayBuffer());
const start=damaged.indexOf(Buffer.alloc(80,2));
assert.ok(start>0);
damaged[start]=3;
await assert.rejects(unpackSession(new Blob([damaged])),/integridade/);
const entries=real.map((r,i)=>({path:manifest.photos[i].path,file:r.file}));
const rebuild=(m,photos)=>createZipBlob([{path:'sessao.json',file:new Blob([JSON.stringify(m)])},...photos]);
await assert.rejects(unpackSession(await rebuild(manifest,entries.slice(1))));
await assert.rejects(unpackSession(await rebuild({...manifest,schemaVersion:2},entries)),/desconhecida/);
manifest.photos[0].relativePath='../privado';
await assert.rejects(unpackSession(await rebuild(manifest,entries)));
console.log('OK ZIP Pro completo, nomes repetidos, integridade, caminhos e dados ausentes');
