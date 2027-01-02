import { demo } from './environment.js';
import {measure,reused} from './metrics.js';
let cache=new WeakMap();
export function invalidateStatus(session){
  if(session)cache.delete(session);
  else cache=new WeakMap();
}
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export const quotaDay=()=>day.format(Date.now());
const API = demo ? 'https://photokairos-demo.appsbyfors4k3r.workers.dev' : 'https://photokairos-api.appsbyfors4k3r.workers.dev';

const messages={
  pending:'Ainda confirmando sua recompensa. Atualize em instantes.',
  OFFLINE:'Sem internet. Reconecte-se para consultar a conta e o saldo.',
  NETWORK_ERROR:'Não foi possível acessar o servidor. Verifique a conexão e tente novamente.',
  TIMEOUT:'O servidor demorou para responder. Tente novamente em alguns instantes.',
  UNAVAILABLE:'Serviço temporariamente indisponível. Tente novamente mais tarde.',
  QUOTA_LIMIT:'Saldo insuficiente. Atualize a conta antes de continuar.',
  CONFLICT:'Não foi possível confirmar a operação. Atualize o saldo antes de continuar.',
  RECENT_LOGIN:'O Google precisa confirmar sua identidade novamente. Use a mesma conta.',
  WRONG_ACCOUNT:'Você escolheu outra conta Google. A conta original foi mantida.',
  INVALID_PROOF:'O Google não confirmou sua identidade. Tente novamente com a mesma conta.',
  FORBIDDEN:'Acesso não autorizado. Confira sua conta e o ambiente selecionado.'
};
function failure(code,status) {
  return Object.assign(new Error(messages[code] || 'Falha na API'),{code,status});
}
export function explain(error,fallback) { return messages[error?.code] || fallback; }

async function request(path, options) {
  if (globalThis.navigator?.onLine===false) throw failure('OFFLINE');
  const finish=measure(path);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const stop=()=>controller.abort();
  if (!options.method || options.method==='GET') globalThis.addEventListener?.('offline',stop,{once:true});
  try {
    const response = await fetch(API + path, {
      ...options, signal: controller.signal, redirect: 'error',
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) {
      const status=response.status;
      const detail=await response.json().catch(()=>null);
      if ([403,409].includes(status) && detail?.error==='daily-quota-exceeded') throw failure('QUOTA_LIMIT',status);
      if (status===403 && detail?.error==='different-account') throw failure('WRONG_ACCOUNT',status);
      if (status===403 && detail?.error==='reauth-failed') throw failure('INVALID_PROOF',status);
      if (status===403 && detail?.error==='recent-login-required') throw failure('RECENT_LOGIN',status);
      throw failure(status===409?'CONFLICT':status===403?'FORBIDDEN':
        status>=500 || status===429?'UNAVAILABLE':'API_ERROR',status);
    }
    return await response.json();
  } catch(error) {
    if(error.status) throw error;
    if(globalThis.navigator?.onLine===false) throw failure('OFFLINE');
    if(controller.signal.aborted || error.name==='AbortError') throw failure('TIMEOUT');
    if(error instanceof SyntaxError) throw failure('UNAVAILABLE');
    throw failure(globalThis.navigator?.onLine===false?'OFFLINE':'NETWORK_ERROR');
  } finally {
    globalThis.removeEventListener?.('offline',stop);
    finish();
    clearTimeout(timer);
  }
}

export async function exchange(idToken) {
  invalidateStatus();
  if (!idToken || typeof idToken !== 'string') throw new Error('Credencial ausente');
  const { sessionToken, expiresIn, user } = await request('/api/auth/google', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  if (typeof sessionToken !== 'string' || !sessionToken || !user?.email ||
      !Number.isSafeInteger(expiresIn) || expiresIn <= 0) throw new Error('Sessão inválida');
  return { token: sessionToken, expires: Date.now() + expiresIn * 1000,
    email: user.email, name: user.name || '' };
}

export async function getStatus(session,options={}) {
  if (!session?.token || !(session.expires>Date.now())) throw failure('API_ERROR',401);
  const operationId=typeof options==='string'?options:options.operationId;
  if(operationId){
    invalidateStatus(session);
    return readStatus(session,operationId);
  }
  const now=Date.now(), today=quotaDay();
  const old=cache.get(session);
  if(!options.fresh && globalThis.navigator?.onLine!==false && old?.day===today && old.token===session.token){
    if(old.inflight){reused('shared');return old.inflight;}
    if(old.until>now && now>=old.at){reused('cacheHits');return old.value;}
  }
  const entry={day:today,token:session.token,at:now};
  cache.set(session,entry);
  entry.inflight=readStatus(session).then(data=>{
    entry.value=data;
    entry.until=now+(data.unlimited?30000:15000);
    return data;
  }).finally(()=>{entry.inflight=null;});
  return entry.inflight;
}
async function readStatus(session,operationId) {
  if (!session?.token || !(session.expires > Date.now())) throw Object.assign(new Error('Sessão expirada'), { status: 401 });
  const data = await request('/api/status' + (operationId ? '?operationId='+encodeURIComponent(operationId) : ''), { headers: { Authorization: 'Bearer ' + session.token } });
  if (!['free', 'pro'].includes(data.edition) || data.unlimited !== (data.edition === 'pro') ||
      (!data.unlimited && ![data.remainingPhotos, data.bonusPhotos, data.dailyLimit].every(n => Number.isSafeInteger(n) && n >= 0))) {
    throw new Error('Saldo inválido');
  }
  return data;
}

export async function usage(session, action, operationId, photoCount) {
  invalidateStatus(session);
  try {return await sendUsage(session, action, operationId, photoCount);}
  finally {invalidateStatus(session);}
}
async function sendUsage(session, action, operationId, photoCount) {
  if (!['reserve','commit','cancel'].includes(action)) throw new Error('Operação inválida');
  const response = await request('/api/' + action, {
    method: 'POST', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationId, photoCount })
  });
  if (response.ok !== true || !(action === 'reserve' ? (photoCount === undefined ? response.reserved === true : Number.isInteger(response.reserved) && response.reserved>0 && response.reserved<=photoCount) || response.unlimited === true
    : action === 'commit' ? response.chargedPhotos === (photoCount ?? 1) : response.cancelled === true)) {
    throw new Error('Confirmação inválida');
  }
  return response;
}

export async function claimDemo(session, operationId, quotaDate) {
  invalidateStatus(session);
  try {return await sendDemoClaim(session, operationId, quotaDate);}
  finally {invalidateStatus(session);}
}
async function sendDemoClaim(session, operationId, quotaDate) {
  if (!demo) throw new Error('Demonstração desativada');
  const send = () => request('/api/demo/reward', {
    method: 'POST', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ operationId, quotaDate })
  });
  const receipt = await send().catch(error => {
    if (error.status && error.status < 500) throw error;
    return send();
  });
  if (receipt.demo !== true || receipt.operationId !== operationId || receipt.bonus !== 10)
    throw new Error('Recibo de demonstração inválido');
  return receipt;
}

export async function rewardIntent(session) {
  const result = await request('/api/reward/intent', {
    method:'POST', headers:{Authorization:'Bearer '+session.token}
  });
  if (!/^[0-9a-f-]{36}$/.test(result.operationId)) throw new Error('Intenção inválida');
  return result.operationId;
}

export async function confirmReward(session,id,valid,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  for (const delay of [0,1000,2000,3000,4000,6000]) {
    if (delay) await wait(delay);
    if (!valid()) throw new Error('Sessão encerrada');
    let status;
    try {status=await getStatus(session,{operationId:id,fresh:true});}
    catch(error){
      if(['NETWORK_ERROR','TIMEOUT','UNAVAILABLE'].includes(error.code))continue;
      throw error;
    }
    // Um bônus de outra sessão ou a renovação da cota não confirmam este vídeo.
    if (status.creditedDate) return status;
  }
  throw Object.assign(new Error('Confirmação pendente'),{code:'pending'});
}

export async function deleteAccount(session,idToken) {
  invalidateStatus(session);
  try {return await sendDeletion(session,idToken);}
  finally {invalidateStatus(session);}
}
async function sendDeletion(session,idToken) {
  const result=await request('/api/account/delete',{
    method:'POST',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},
    body:JSON.stringify({confirm:'DELETE',idToken})
  });
  if(result?.ok!==true) throw failure('UNAVAILABLE');
}
