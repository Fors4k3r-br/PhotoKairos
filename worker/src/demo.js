import { demoBlock } from './demoBlocks.js';
import { scheduled } from './maintenance.js';
// Entrada exclusiva de demonstração. O SDK local não comprova uma exibição via SSV.
import { createWorker } from './index.js';

async function reward(request, env, userId, today) {
  const data = await request.json().catch(() => null);
  if (typeof data?.operationId !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.operationId))
    return Response.json({error:'invalid-operation'}, {status:400});
  if (data.quotaDate !== today) return Response.json({error:'date-changed'}, {status:409});
  const id = 'demo:' + data.operationId;
  const sql = (statement,...args) => env.DB.prepare(statement).bind(...args);
  // A transição demo_pending → demo ocorre dentro do mesmo lote transacional.
  const results = await env.DB.batch([
    sql(`INSERT INTO reward_events(transaction_id,user_id,quota_date,bonus_photos,ad_unit,source)
      SELECT ?,id,?,10,'ca-app-pub-3940256099942544/5224354917','demo_pending'
      FROM users WHERE id=? AND edition='free' AND email=?
      AND EXISTS (SELECT 1 FROM daily_quotas WHERE user_id=? AND quota_date=?)
      ON CONFLICT(transaction_id) DO NOTHING`, id,today,userId,env.DEMO_EMAIL.trim().toLowerCase(),userId,today),
    sql(`UPDATE daily_quotas SET bonus_photos=bonus_photos+10,reward_count=reward_count+1,updated_at=CURRENT_TIMESTAMP
      WHERE user_id=? AND quota_date=? AND EXISTS (SELECT 1 FROM reward_events
      WHERE transaction_id=? AND source='demo_pending' AND user_id=? AND quota_date=?)`,userId,today,id,userId,today),
    sql("UPDATE reward_events SET source='demo' WHERE transaction_id=? AND source='demo_pending'",id),
    sql(`SELECT q.bonus_photos AS bonusPhotos,q.reward_count AS rewardCount,q.used_photos AS usedPhotos,
      q.legacy_used AS legacyUsed,COALESCE((SELECT SUM(photo_count) FROM usage_events
        WHERE user_id=q.user_id AND quota_date=q.quota_date AND status='pending'
        AND created_at>datetime('now','-15 minutes')),0) AS reservedPhotos
      FROM daily_quotas q JOIN reward_events e ON e.user_id=q.user_id AND e.quota_date=q.quota_date
      WHERE e.transaction_id=? AND q.user_id=? AND q.quota_date=? AND e.source='demo'`,id,userId,today)
  ]);
  const row=results[3].results[0];
  return row ? Response.json({demo:true,operationId:data.operationId,bonus:10,...row,
    quotaDate:today,creditedDate:today,unlimited:false,dailyLimit:row.bonusPhotos,baseDailyLimit:0,
    remainingPhotos:Math.max(0,row.bonusPhotos-row.usedPhotos+row.legacyUsed-row.reservedPhotos)})
    : Response.json({error:'demo-forbidden'}, {status:403});
}
const worker = createWorker(Object.assign(reward,{block:demoBlock}));
export default {
  scheduled(event,env) {
    if(!env.DEMO_DB || env.DB) throw new Error('invalid_demo_binding');
    return scheduled(event,{DB:env.DEMO_DB,CLEANUP_MODE:env.CLEANUP_MODE});
  },
  fetch(request, env) {
    if (!env.DEMO_DB || env.DB || !env.DEMO_EMAIL?.trim() || !env.DEMO_SESSION_SECRET || env.DEMO_SESSION_SECRET.length < 32)
      return new Response(null, {status:503});
    return worker.fetch(request, {...env, DB:env.DEMO_DB, SESSION_SECRET:env.DEMO_SESSION_SECRET, demoOnly:true, PRO_ADMIN_EMAILS:''});
  }
};
