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
assert.match(app,/async function savePhotoSession[\s\S]*?await account.authorizePro\(\);[\s\S]*?snapshot\(state/);
assert.match(app,/await account.authorizePro\(\);\s*const parsed=readSnapshot/);
