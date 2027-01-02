import { registerPlugin } from '@capacitor/core';

export const copies = registerPlugin('PhotoKairosCopies');
export function rowsForJob(job) {
  const results=[...(job.previous||[])];
  for(const row of job.rows){
    const {id,name,oldDate,newDate,gpsStatus,savedAs,confirmed}=row;
    const ok=!!row.ok;
    const status=ok?'saved':row.outcome || (row.error?'error':job.state==='cancelled'?'cancelled':job.state==='pending'?'pending':'interrupted');
    const result={id,name,oldDate,newDate,gpsStatus,ok,savedAs:savedAs||'',confirmed:ok?confirmed:'',
      mode:'copy',outcome:status,error:ok?'':row.error||job.reason||'Lote interrompido. Retome as fotos restantes.'};
    const index=results.findIndex(r=>r.id===id);
    if(index<0)results.push(result);else results[index]=result;
  }
  return results;
}

function encode(bytes) {
  let value='';
  for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(value);
}

// A data já foi validada pelo mesmo motor usado na gravação normal. O serviço
// só aceita os bytes que correspondem à impressão calculada nesta etapa.
export async function stageCopies({pairs,clientMetrics,account,tree,destination,allow,previous,prepare,report,cancelled,plugin=copies}) {
  const {id}=await plugin.prepare();
  const rows=[];
  let sealed=false;
  try {
    for(const [index,pair] of pairs.entries()){
      if(cancelled())return null;
      report(index,pair);
      const row={...pair.row,output:pair.output.name,folder:pair.output.folder||''};
      rows.push(row);
      let result;
      try { result=await prepare(pair); }
      catch(error){row.error=error.message||'Falha ao preparar a data.'; continue;}
      const file=result.file;
      const bytes=new Uint8Array(await file.arrayBuffer());
      Object.assign(row,{size:bytes.length,mime:file.type||'image/jpeg',output:result.outputName||row.output,
        confirmed:result.date,hash:encode(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))});
      const chunkSize=384*1024;
      for(let offset=0;offset<bytes.length;offset+=chunkSize){
        if(cancelled())return null;
        const block=bytes.subarray(offset,offset+chunkSize);
        await plugin.append({id,index,offset,chunk:encode(block),last:offset+block.length===bytes.length});
      }
    }
    if(cancelled())return null;
    const job={clientMetrics,account,tree,destination,previous,rows,allow};
    await plugin.seal({id,job});
    sealed=true;
    return {...job,id,state:'ready'};
  } finally {
    if(!sealed)await plugin.discard({id,account}).catch(()=>{});
  }
}
