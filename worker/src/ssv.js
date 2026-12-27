export const REWARD_WARNING_AT = 10;
const BONUS = 10;
const keysUrl = 'https://www.gstatic.com/admob/reward/verifier-keys.json';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone:'America/Sao_Paulo', year:'numeric',month:'2-digit',day:'2-digit' });
export const day = ms => calendar.format(new Date(ms));
const reject = (status=400) => Response.json({error:'reward-rejected'},{status});
export function unit(env) {
  const id = env.ADMOB_REWARDED_UNIT_ID_FREE?.trim();
  return /^ca-app-pub-\d{16}\/\d+$/.test(id) && !id.startsWith('ca-app-pub-3940256099942544/') ? id : null;
}
export async function intent(env,user) {
  if (!unit(env)) return reject(503);
  const now = Date.now(), date = day(now), operationId = crypto.randomUUID();
  const inserted = await env.DB.prepare(`INSERT INTO reward_intents(operation_id,user_id,quota_date,created_ms,expires_ms)
    SELECT ?,id,?,?,? FROM users WHERE id=? AND edition='free'
    RETURNING operation_id`).bind(operationId,date,now,now+7200000,user).first();
  if (!inserted) return reject(403);
  return Response.json({operationId,quotaDate:date});
}

let cached, loading;
function bytes(value) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
}
async function loadKeys() {
  const res = await fetch(keysUrl,{redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw new Error();
  const keys = new Map();
  for (const key of (await res.json()).keys) {
    const raw = key.base64 || key.pem.replace(/-----[^-]+-----|\s/g,'');
    keys.set(String(key.keyId),await crypto.subtle.importKey('spki',bytes(raw),{name:'ECDSA',namedCurve:'P-256'},false,['verify']));
  }
  if (!keys.size) throw new Error();
  cached = {keys, at:Date.now()};
}
async function keyFor(id) {
  const age = Date.now() - (cached?.at || 0);
  if (!cached || age>=3600000 || (!cached.keys.has(id) && age>=60000)) {
    loading ??= loadKeys().finally(()=>{loading=null;});
    await loading;
  }
  return cached.keys.get(id);
}
// Google fornece ECDSA em DER. WebCrypto recebe r e s com 32 bytes cada.
function rawSignature(sig) {
  const der = bytes(sig), out = new Uint8Array(64);
  if (der[0]!==48 || der[1]!==der.length-2 || der.length>72) throw new Error();
  let i=2;
  for (const end of [32,64]) {
    if (der[i++]!==2) throw new Error();
    const n=der[i++];
    if (!n || n>33 || i+n>der.length || der[i]>=128 || (n>1 && !der[i] && der[i+1]<128)) throw new Error();
    if (n===33 && der[i]!==0) throw new Error();
    out.set(der.slice(i+Math.max(0,n-32),i+n),end-Math.min(n,32));
    i+=n;
  }
  if (i!==der.length) throw new Error();
  return out;
}

export async function callback(url,env) {
  const match = /^(.+)&signature=([^&]+)&key_id=(\d+)$/.exec(url.search.slice(1));
  const q = url.searchParams;
  if (!match || new Set(q.keys()).size!==q.size || !unit(env)) return reject();
  const ad = q.get('ad_unit'), op = q.get('custom_data'), tx = q.get('transaction_id');
  if (![unit(env),unit(env).split('/')[1]].includes(ad) || !op || !tx || tx.length>256 ||
      !q.get('ad_network') || !q.get('reward_item') || !q.get('reward_amount')) return reject();
  let key;
  try { key=await keyFor(match[3]); } catch { return reject(503); }
  try {
    if (!key || !await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,
      rawSignature(q.get('signature')),new TextEncoder().encode(match[1]))) return reject(403);
  } catch { return reject(403); }
  // A descrição do Google usa ms e seu exemplo tem 16 dígitos (microssegundos).
  const stamp=q.get('timestamp');
  if (!/^\d{13}(?:\d{3})?$/.test(stamp)) return reject();
  const time=Number(stamp.slice(0,13)), now=Date.now();
  if (time>now+60000) return reject();
  const date=day(time);
  const row=await env.DB.prepare(`INSERT INTO reward_transactions(transaction_id,operation_id,quota_date,completed_ms,ad_unit,bonus_photos)
    SELECT ?,i.operation_id,?,?,?,? FROM reward_intents i JOIN users u ON u.id=i.user_id
    WHERE i.operation_id=? AND i.status='pending' AND u.edition='free'
      AND i.created_ms<=? AND i.expires_ms>? AND i.expires_ms>?
    ON CONFLICT DO NOTHING RETURNING transaction_id`).bind(tx,date,time,ad,BONUS,op,time,time,now).first();
  if (row) return new Response('OK');
  const replay=await env.DB.prepare('SELECT 1 FROM reward_transactions WHERE transaction_id=? AND operation_id=? AND completed_ms=? AND ad_unit=?')
    .bind(tx,op,time,ad).first();
  return replay ? new Response('OK') : reject(409);
}
