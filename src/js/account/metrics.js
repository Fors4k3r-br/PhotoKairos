// Apenas contadores e durações. Nenhuma URL, credencial ou identificação no relatório.
const types=['status','reserve','commit','cancel','intent','claim'];
function empty(){
  return {calls:Object.fromEntries(types.map(k=>[k,0])),byTypeMs:Object.fromEntries(types.map(k=>[k,0])),requestMs:0,cacheHits:0,shared:0};
}
let current=empty(), native=new Map(), prior=null;
export function resetMetrics(){current=empty();native.clear();prior=null;}
export function reused(key){current[key]++;}
export function measure(path){
  const key=path.split('?')[0].split('/').pop();
  const type=key==='reward'?'claim':key;
  if(!types.includes(type))return ()=>{};
  const target=current,start=performance.now();
  target.calls[type]++;
  return ()=>{const ms=performance.now()-start;target.byTypeMs[type]+=ms;target.requestMs+=ms;};
}
export function nativeMetrics(job,reopened){
  if(reopened && job.clientMetrics && !prior)prior=job.clientMetrics;
  if(job.network)native.set(job.id,job.network);
}
export function releaseMetrics(event){
  // A liberação pode terminar depois de o painel já ter recebido o lote cancelado.
  if(event?.network && native.has(event.id))native.set(event.id,event.network);
}
export function snapshot(includeNative=true){
  const result=empty();
  for(const data of [current,prior,...(includeNative?native.values():[])]){
    if(!data)continue;
    if(includeNative && data.connectivity)result.connectivity=data.connectivity;
    for(const key of types)result.calls[key]+=Number(data.calls?.[key])||0;
    for(const key of types)result.byTypeMs[key]+=Number(data.byTypeMs?.[key])||0;
    for(const key of ['requestMs','cacheHits','shared'])result[key]+=Number(data[key])||0;
  }
  for(const k of types)result.byTypeMs[k]=Math.round(result.byTypeMs[k]);
  result.requestMs=Math.round(result.requestMs);
  result.totalCalls=Object.values(result.calls).reduce((a,b)=>a+b,0);
  result.calls.ssv=null; // Callback entre Google e Worker, invisível ao cliente.
  return result;
}
