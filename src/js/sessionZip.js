import {createZipBlob, crc32Blob} from './zip.js';
import {readSnapshot, restore} from './photoSession.js';

// O leitor aceita apenas o perfil ZIP sem compressão escrito pelo PhotoKairos.
// Arquivos e diretório são lidos por fatias, sem descompactação de dados externos.
const MAX_PHOTOS = 10000;
const MAX_MANIFEST = 16 * 1024 * 1024;
const MAX_FILE = 256 * 1024 * 1024;
const MAX_ZIP = 0xffffffff;
const decoder = new TextDecoder('utf-8',{fatal:true});
function requireValid(ok) {
  if (!ok) throw new Error('ZIP de sessão inválido ou incompleto. Selecione o arquivo original salvo pelo PhotoKairos.');
}
function segment(text) {
  return [...text.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')].slice(0,90).join('').replace(/[. ]+$/,'') || 'Grupo';
}
function checkPath(path) {
  requireValid(typeof path==='string' && path.length<=2048 && !/[\\:\x00-\x1f]/.test(path) &&
    path.split('/').every(part=>part && part!=='.' && part!=='..'));
  return path;
}
function paths(s) {
  const folders = new Map();
  let groupNumber = 0;
  for (const entry of s.queue) {
    if (entry.kind!=='group') continue;
    const group=s.groups[entry.index];
    const folder=String(++groupNumber).padStart(2,'0')+' - '+segment(group.name);
    group.members.forEach(i=>folders.set(i,folder));
  }
  return s.photos.map((photo,i)=>{
    const folder=folders.get(i) || 'Sem grupo';
    const name=photo.name.replace(/[<>:"|?*]/g,'_');
    return checkPath('Fotos/'+folder+'/'+String(i+1).padStart(5,'0')+'_'+name);
  });
}
async function hash(blob) {
  const digest=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
function imageType(value) {
  return typeof value==='string' && /^image\/(?:jpe?g|png|webp|heic|heif|tiff?)$/i.test(value) ? value.toLowerCase() : '';
}
function checkSize(size) {
  if (!size || size>MAX_FILE) throw new Error('Cada foto deve ter conteúdo e no máximo 256 MB.');
}
export async function packSession(snapshot,step,items,resolveFile,progress=()=>{}) {
  const s=readSnapshot(JSON.stringify(snapshot));
  if (items.length>MAX_PHOTOS || items.reduce((sum,i)=>sum+i.file.size,0)>=MAX_ZIP)
    throw new Error('Divida a sessão em lotes de até 10 mil fotos e menos de 4 GB.');
  s.format='PhotoKairos-ZIP';
  s.step=step;
  s.mode='copy';
  const names=paths(s), entries=[];
  for (const [i,item] of items.entries()) {
    const photo=s.photos[i];
    checkSize(photo.size);
    progress(i,items.length,photo.name);
    const file=await resolveFile(item);
    requireValid(file.size===photo.size);
    photo.path=names[i];
    photo.type=imageType(file.type);
    photo.relativePath=checkPath(item.relativePath || photo.name);
    photo.sha256=await hash(file);
    entries.push({path:photo.path,file});
  }
  const manifest=new Blob([JSON.stringify(s)],{type:'application/json'});
  if(manifest.size>MAX_MANIFEST) throw new Error('A lista de fotos é grande demais. Divida a sessão em lotes menores.');
  const zip=await createZipBlob([{path:'sessao.json',file:manifest},...entries],progress);
  if (zip.size>MAX_ZIP) throw new Error('O ZIP excede 4 GB. Divida a sessão em lotes menores.');
  return zip;
}

async function directory(zip) {
  requireValid(zip.size>=22 && zip.size<=MAX_ZIP);
  const end=new DataView(await zip.slice(-22).arrayBuffer());
  const count=end.getUint16(10,true), length=end.getUint32(12,true), start=end.getUint32(16,true);
  requireValid(end.getUint32(0,true)===0x06054b50 && !end.getUint32(4,true) && !end.getUint16(20,true) &&
    end.getUint16(8,true)===count && count>=2 && count<=MAX_PHOTOS+1 &&
    start+length===zip.size-22 && length<=MAX_MANIFEST);
  const buf=await zip.slice(start,start+length).arrayBuffer(), view=new DataView(buf);
  let pos=0, offset=0;
  const entries=new Map();
  for(let n=0;n<count;n++){
    requireValid(pos+46<=length);
    const u16=i=>view.getUint16(pos+i,true), u32=i=>view.getUint32(pos+i,true);
    const size=u32(24), nameSize=u16(28), crc=u32(16);
    requireValid(u32(0)===0x02014b50 && u16(8)===0x800 && u16(10)===0 &&
      u32(20)===size && !u16(30) && !u16(32) && !u16(34) && u32(42)===offset &&
      nameSize<=4096 && pos+46+nameSize<=length);
    const path=checkPath(decoder.decode(new Uint8Array(buf,pos+46,nameSize)));
    requireValid(!entries.has(path) && offset+30+nameSize+size<=start);
    const header=await zip.slice(offset,offset+30+nameSize).arrayBuffer();
    const local=new DataView(header);
    requireValid(local.getUint32(0,true)===0x04034b50 && local.getUint16(6,true)===0x800 &&
      !local.getUint16(8,true) && local.getUint32(14,true)===crc && local.getUint32(18,true)===size &&
      local.getUint32(22,true)===size && local.getUint16(26,true)===nameSize && !local.getUint16(28,true) &&
      decoder.decode(new Uint8Array(header,30))===path);
    offset+=30+nameSize;
    entries.set(path,{blob:zip.slice(offset,offset+size),crc});
    offset+=size;
    pos+=46+nameSize;
  }
  requireValid(pos===length && offset===start);
  return entries;
}
export async function unpackSession(zip,progress=()=>{}) {
  const entries=await directory(zip);
  const manifest=entries.get('sessao.json');
  requireValid(manifest && manifest.blob.size<=MAX_MANIFEST && await crc32Blob(manifest.blob)===manifest.crc);
  const s=readSnapshot(await manifest.blob.text());
  requireValid(s.format==='PhotoKairos-ZIP' && [1,2,3,4].includes(s.step) && s.photos.length===entries.size-1);
  const names=paths(s), items=[];
  for(const [i,photo] of s.photos.entries()){
    progress(i,s.photos.length,photo.name);
    const entry=entries.get(names[i]);
    checkSize(photo.size);
    requireValid(photo.path===names[i] && entry && photo.size===entry.blob.size && photo.type===imageType(photo.type));
    // Materializar uma foto por vez evita depender do descritor temporário do ZIP.
    const file=new File([await entry.blob.arrayBuffer()],photo.name,{type:photo.type,lastModified:photo.lastModified});
    if(await hash(file)!==photo.sha256 || await crc32Blob(file)!==entry.crc)
      throw new Error('Falha de integridade em '+photo.name+'. Escolha outra cópia da sessão.');
    items.push({file,id:crypto.randomUUID(),source:'session',relativePath:checkPath(photo.relativePath),
      selected:false,requiresStaging:false,handle:null,safUri:null,gpsStatus:'not_checked'});
  }
  const restored=restore(s,items);
  requireValid(!restored.missing.length);
  restored.mode='copy';
  return {manifest:s,restored};
}
