import { APP_VERSION } from '../../changelog.js';
import { normalizeSettings, validatePattern } from './naming.js';

function check(value) {
  if (!value) throw new Error('Arquivo de sessão inválido ou incompleto.');
}
function safe(value) {
  if (typeof value !== 'string' || /[a-z]:[\\/]|(?:file|content):\/\//i.test(value) || /(?:^|\s)(?:[a-z]:[\\/]|\/|file:|content:)|\\|[\x00-\x1f]/i.test(value)) {
    throw new Error('Use nomes e modelos sem caminhos absolutos.');
  }
  return value;
}
function dates(d) {
  check(['interval','window'].includes(d.mode) && Number.isFinite(d.intervalMin) && d.intervalMin>=0);
  for (const v of [d.startDate,d.endDate]) check(typeof v==='string' && /^(?:\d{4}-\d\d-\d\d)?$/.test(v));
  for (const v of [d.startTime,d.endTime]) check(typeof v==='string' && /^(?:\d\d:\d\d(?::\d\d)?)?$/.test(v));
  return {mode:d.mode,startDate:d.startDate,startTime:d.startTime,endDate:d.endDate,endTime:d.endTime,intervalMin:d.intervalMin};
}
function identity(file) {
  check(file.name && !file.name.includes('/') && Number.isSafeInteger(file.size) && file.size>=0 && Number.isSafeInteger(file.lastModified));
  return {name:safe(file.name),size:file.size,lastModified:file.lastModified};
}
// As referências são índices locais. Nenhuma URI ou identificação da conta é necessária.
export function snapshot(state, schedule) {
  const photos=state.items.map(item=>identity(item.file));
  const ids=new Map(state.items.map((item,i)=>[item.id,i]));
  const groups=state.groups.map(g=>({...dates(g),name:safe(g.name),followQueue:g.followQueue!==false,
    members:g.memberIds.map(id=>ids.get(id))}));
  const groupIds=new Map(state.groups.map((g,i)=>[g.id,i]));
  const queue=state.entries.map(({kind,id})=>({kind,index:(kind==='group'?groupIds:ids).get(id)}));
  const naming=normalizeSettings(state.namingSettings);
  safe(naming.pattern);
  check(validatePattern(naming.pattern).ok);
  return {schemaVersion:1,appVersion:APP_VERSION,savedAt:new Date().toISOString(),
    dates:dates(schedule),intervalChoice:state.intervalChoice,naming,mode:state.mode,
    preserveLastModified:!!state.preserveLastModified,photos,groups,queue};
}

export function readSnapshot(text) {
  const s=JSON.parse(text);
  if(s?.schemaVersion!==1) throw new Error('Versão de sessão desconhecida. Abra o arquivo com uma versão compatível do PhotoKairos.');
  check(typeof s.appVersion==='string' && Number.isFinite(Date.parse(s.savedAt)) &&
    Array.isArray(s.photos) && s.photos.length && Array.isArray(s.groups) && Array.isArray(s.queue));
  check(['copy','replace'].includes(s.mode) && ['0','1','5','15','30','60','custom'].includes(s.intervalChoice));
  dates(s.dates);
  s.photos.forEach(identity);
  check(validatePattern(safe(s.naming.pattern)).ok);
  const seen=new Set(), grouped=new Set();
  function take(i) {
    check(Number.isInteger(i) && s.photos[i] && !seen.has(i));
    seen.add(i);
  }
  for(const e of s.queue) {
    if(e.kind==='photo') take(e.index);
    else {
      check(e.kind==='group' && Number.isInteger(e.index) && !grouped.has(e.index));
      grouped.add(e.index);
      const g=s.groups[e.index];
      check(g && Array.isArray(g.members) && g.members.length);
      safe(g.name);
      dates(g);
      g.members.forEach(take);
    }
  }
  check(seen.size===s.photos.length && grouped.size===s.groups.length);
  return s;
}
export function restore(s,items) {
  const buckets=new Map(), names=new Set(), missing=[];
  const key=f=>JSON.stringify([f.name,f.size,f.lastModified]);
  for(const item of items) {
    const k=key(item.file);
    names.add(item.file.name);
    if(!buckets.has(k)) buckets.set(k,[]);
    buckets.get(k).push(item);
  }
  const matches=s.photos.map(f=>{
    const item=buckets.get(key(f))?.shift();
    if(!item) missing.push({name:f.name,reason:names.has(f.name)?'Tamanho ou data diferente, ou cópia já associada':'Não encontrada'});
    return item;
  });
  const groups=s.groups.map(g=>({...dates(g),id:crypto.randomUUID(),name:g.name,followQueue:g.followQueue!==false,
    memberIds:g.members.map(i=>matches[i]?.id).filter(Boolean)}));
  const entries=s.queue.flatMap(({kind,index})=>{
    const id=kind==='photo'?matches[index]?.id:groups[index].memberIds.length && groups[index].id;
    return id?[{kind,id}]:[];
  });
  return {missing,items:matches.filter(Boolean),groups:groups.filter(g=>g.memberIds.length),entries,
    namingSettings:normalizeSettings(s.naming),dateMode:s.dates.mode,intervalChoice:s.intervalChoice,
    preserveLastModified:s.preserveLastModified===true,mode:s.mode};
}
