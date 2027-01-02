import { demo } from './environment.js';
import { getStatus, usage, explain } from './api.js';

const prefix = demo ? 'photokairos.demo.usage.' : 'photokairos.usage.';
const keyFor = accountId => prefix + accountId;

async function send(session, action, id, count) {
  try { return await usage(session, action, id, count); }
  catch (error) {
    if (error.status && error.status < 500) throw error;
    // Uma resposta perdida não deve gerar outro identificador.
    return usage(session, action, id, count);
  }
}

async function settle(session, accountId, action, id, count) {
  const key = keyFor(accountId);
  try { await send(session, action, id, count); }
  catch (error) {
    if(count && error.code==='QUOTA_LIMIT'){
      // Recusa definitiva de reserva vencida. Não bloquear outras sessões nem cobrar em outra data.
      if(localStorage.getItem(key)===action+':'+id+':'+count)localStorage.removeItem(key);
      throw new Error('Reserva expirada. Confira as fotos salvas e o saldo.');
    }
    if (count || error.code !== 'CONFLICT') throw error;
    // Expirada ou já encerrada. Nunca criar um novo débito para esta foto.
  }
  if (localStorage.getItem(key) === action + ':' + id + (count?':'+count:'')) localStorage.removeItem(key);
}

export async function syncQuota(session,options={}) {
  const status = await getStatus(session,options);
  if (!status.accountId) throw Object.assign(new Error('Atualize a API do PhotoKairos antes de exportar.'), { code: 'UPDATE_API' });
  const pending = localStorage.getItem(keyFor(status.accountId));
  if (!pending || active.has(keyFor(status.accountId))) return status;
  const [action,id,n]=pending.split(':');
  const count=n===undefined?undefined:Number(n);
  if(n!==undefined && (action!=='commit'||!Number.isInteger(count)||count<1||count>10))throw new Error('Evento inválido');
  if (!['commit','cancel'].includes(action) || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Evento inválido');
  await settle(session, status.accountId, action, id, count);
  return getStatus(session,{fresh:true});
}

const active=new Set();

// A cada foto persistimos a ação que encerraria o bloco se o app fechasse agora.
// Enquanto a exportação está ativa, uma atualização do painel não pode encerrá-la.
function blocks(session,status,connected){
  const key=keyFor(status.accountId);
  let block,short=false;
  const record=()=>block.saved?'commit:'+block.id+':'+block.saved:'cancel:'+block.id;
  async function flush(){
    if(!block)return;
    const {id,saved}=block;
    block=null;
    try {await settle(session,status.accountId,saved?'commit':'cancel',id,saved||undefined);}
    finally {active.delete(key);}
  }
  return {
    remaining:status.remainingPhotos,flush,
    async reserve(left=1){
      if(short)throw Object.assign(new Error('Saldo insuficiente.'),{code:'QUOTA_LIMIT'});
      if(!connected()||Date.now()>=session.expires)throw new Error('Entre novamente para continuar.');
      if(block)return block.id;
      if(active.has(key)||localStorage.getItem(key))throw new Error('Sincronização pendente.');
      const id=crypto.randomUUID(),count=Math.min(10,left);
      active.add(key);
      try {
        localStorage.setItem(key,'cancel:'+id);
        const result=await send(session,'reserve',id,count);
        if(result.unlimited){localStorage.removeItem(key);active.delete(key);return null;}
        block={id,left:result.reserved,saved:0,partial:result.reserved<count};
        if(!connected()){await flush();throw new Error('Sessão encerrada.');}
        return id;
      }catch(error){
        active.delete(key);
        if(error.code==='QUOTA_LIMIT')localStorage.removeItem(key);
        throw error;
      }
    },
    async finish(id,saved,last){
      if(!block||id!==block.id)throw new Error('Confira a reserva do lote.');
      if(saved)block.saved++;
      block.left--;
      try {localStorage.setItem(key,record());}
      catch {await flush();return;}
      if(!block.left||last){
        short=block.partial;
        await flush();
      }
    }
  };
}

export function exportQuota(session, status, stillConnected) {
  if(status.blockSize===10&&!status.unlimited)return blocks(session,status,stillConnected);
  const key = keyFor(status.accountId);
  return {
    remaining: status.unlimited ? Infinity : status.remainingPhotos,
    async reserve() {
      if (!stillConnected() || Date.now() >= session.expires) throw new Error('Entre novamente para continuar.');
      if (globalThis.navigator?.onLine === false) throw Object.assign(new Error('Sem internet. Conecte-se para exportar.'),{code:'OFFLINE'});
      const id = crypto.randomUUID();
      try {
        if (localStorage.getItem(key)) throw new Error('Sincronização pendente.');
        localStorage.setItem(key + '.probe', '1');
        localStorage.removeItem(key + '.probe');
        let response;
        try { response = await send(session, 'reserve', id); }
        catch (error) {
          // O servidor pode ter reservado a foto antes de a resposta se perder.
          if (!error.status || error.status >= 500) localStorage.setItem(key, 'cancel:' + id);
          throw error;
        }
        if (!stillConnected()) {
          if (response.reserved) await this.finish(id, false);
          throw new Error('Sessão encerrada.');
        }
        return response.unlimited ? null : id;
      } catch (error) {
        if (explain(error,'')) throw error;
        if (error.status === 401) throw new Error('Sessão expirada. Entre novamente.');
        throw new Error('Não foi possível reservar saldo. Confira a conexão e o armazenamento.');
      }
    },
    async finish(id, saved) {
      if (!id) return;
      const action = saved ? 'commit' : 'cancel';
      // Persiste somente a ação e o UUID. Nenhum token, nome de arquivo ou foto.
      const entry = action + ':' + id;
      try { localStorage.setItem(key, entry); }
      catch { await send(session, action, id); return; }
      await settle(session, status.accountId, action, id);
    }
  };
}

export function clearAccountUsage(id) {
  if(id) localStorage.removeItem(keyFor(id));
}
