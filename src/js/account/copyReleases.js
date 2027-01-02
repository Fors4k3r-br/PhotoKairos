import {usage,getStatus} from './api.js';

// O Worker fornece a reserva total da conta, não a lista de IDs.
// A fila local identifica apenas pedidos de liberação deste APK.
export function reservationCounts(status) {
  const total = status.reservedPhotos || 0;
  const releasing = Math.min(total, status.pendingReleases || 0);
  return { processing: total - releasing, releasing };
}

export async function reconcileCopies(status, session, plugin, valid, send=usage, read=s=>getStatus(s,{fresh:true})) {
  const account=status.accountId;
  if(!account || !valid())return status;
  const list=await plugin.releases({account});
  const ids=list.operations || [];
  // A notificação pode ter finalizado entre a consulta do saldo e a leitura da fila.
  if(!ids.length)return list.recent && status.reservedPhotos && valid()?read(session):status;
  const pending=()=>({...status,pendingReleases:list.photos??ids.length});
  if(list.active || !valid())return pending();
  for(const id of ids){
    if(!valid() || !/^[a-f0-9-]{36}$/.test(id))return pending();
    try {
      await send(session,'cancel',id);
    }catch(error){
      // Um cancelamento sem reserva pode coincidir com a requisição original.
      if(error.code!=='CONFLICT')return pending();
      if(!valid())return pending();
      await new Promise(resolve=>setTimeout(resolve,1500));
      if(!valid())return pending();
      try {await send(session,'cancel',id);}
      catch(second){if(second.code!=='CONFLICT')return pending();}
    }
    if(!valid())return pending();
    await plugin.releases({account,confirmed:id});
  }
  return valid()?read(session):status;
}
