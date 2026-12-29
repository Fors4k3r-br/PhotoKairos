import {day} from './ssv.js';
const DAY = 86400000;
const batchSize = 500;
const sqlTime = ms => new Date(ms).toISOString().slice(0,19).replace('T',' ');

// Only static names are interpolated. A backlog drains over successive executions.
export async function cleanup(db, now, apply=false) {
  const before = days => sqlTime(now-days*DAY);
  const rules = [
    ['daily_quotas','quota_date','quota_date < ?',day(now-60*DAY)],
    ['usage_events','created_at',"created_at < ? AND status IN ('completed','rejected','pending')",before(60)],
    ['reward_events','created_at','created_at < ?',before(90)],
    ['reward_intents','expires_ms',`status='pending' AND expires_ms < ?
      AND NOT EXISTS(SELECT 1 FROM reward_transactions t WHERE t.operation_id=reward_intents.operation_id)`,now-30*DAY],
    // Delete only pairs whose *receipt* is also old. ON DELETE CASCADE removes the receipt.
    ['reward_intents','expires_ms',`status='credited' AND expires_ms < ?
      AND EXISTS(SELECT 1 FROM reward_transactions t WHERE t.operation_id=reward_intents.operation_id AND t.received_at < ?)`,now-180*DAY,before(180)]
  ];
  const totals = {};
  for (const [table,sort,filter,...params] of rules) {
    const select = `SELECT rowid FROM ${table} WHERE ${filter} ORDER BY ${sort} LIMIT ${batchSize}`;
    const statement=apply ? `DELETE FROM ${table} WHERE rowid IN (${select}) RETURNING rowid` : select;
    const passes=apply && table==='usage_events' ? 20 : 1;
    let n=0;
    for(let pass=0;pass<passes;pass++){
      const result=await db.prepare(statement).bind(...params).all();
      const count=(result.results ?? result).length;
      n+=count;
      if(count<batchSize) break;
    }
    totals[table]=(totals[table]||0)+n;
    if(params.length===2) totals.reward_transactions=n;
  }
  return totals;
}

export async function scheduled(event,env) {
  const apply=env.CLEANUP_MODE==='apply';
  try {
    const rows=await cleanup(env.DB,event.scheduledTime,apply);
    console.log(JSON.stringify({event:'retention',apply,rows,batchSize}));
  } catch {
    console.error(JSON.stringify({event:'retention_failed'}));
    throw new Error('retention_failed');
  }
}

export async function setEdition(request,env,json) {
  const secret=env.ADMIN_SECRET;
  if(typeof secret!=='string' || secret.length<32 || secret===env.SESSION_SECRET)
    return json({error:'not-found'},404);
  if(env.ADMIN_LIMIT) {
    const key=request.headers.get('cf-connecting-ip') || 'admin';
    const {success}=await env.ADMIN_LIMIT.limit({key});
    if(!success) return json({error:'too-many-attempts'},429);
  }
  const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1] || '';
  const bytes=new TextEncoder();
  const actual=bytes.encode(token), expected=bytes.encode(secret);
  if (actual.length!==expected.length || !crypto.subtle.timingSafeEqual(actual,expected))
    return json({error:'unauthorized'},401);
  const body=await request.json().catch(()=>null);
  const email=typeof body?.email==='string' ? body.email.trim().toLowerCase() : '';
  if(!/^[^\s@]+@[^\s@]+$/.test(email) || email.length>254 || !['free','pro'].includes(body.edition))
    return json({error:'invalid-request'},400);
  // Google login stores lowercase email. The audit trigger runs in the same statement.
  const user=await env.DB.prepare(`UPDATE users SET edition=?,updated_at=CURRENT_TIMESTAMP
    WHERE email=? AND google_sub IS NOT NULL RETURNING email,edition,updated_at`).bind(body.edition,email).first();
  if(!user) return json({error:'user-not-found'},404);
  console.log(JSON.stringify({event:'edition_set',edition:user.edition}));
  return json({user});
}
