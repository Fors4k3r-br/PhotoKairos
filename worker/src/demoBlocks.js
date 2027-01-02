// Apenas o Worker de demonstração anuncia este protocolo. O D1 executa o batch atomicamente.
export async function demoBlock(db,user,date,action,body,ensure) {
  const id=body.operationId, n=body.photoCount ?? 1;
  const fail=(error,status=409)=>Response.json({error},{status});
  if(typeof id!=='string'||!/^[A-Za-z0-9_-]{12,100}$/.test(id))return fail('invalid-consumption-request',400);
  if(body.photoCount===null||!Number.isSafeInteger(n)||n<1||n>10)return fail('invalid-count',400);
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const key='operation_id=? AND user_id=?';
  const live="status='pending' AND created_at>datetime('now','-15 minutes')";
  const available=`MAX(0,bonus_photos-used_photos+legacy_used-COALESCE(
    (SELECT SUM(photo_count) FROM usage_events e WHERE e.user_id=d.user_id AND e.quota_date=d.quota_date AND ${live}),0))`;
  const ops=[];
  if(action==='reserve'){
    const u=await q('SELECT edition FROM users WHERE id=?',user).first();
    if(!u)return fail('user-not-found',404);
    if(u.edition==='pro')return Response.json({ok:true,unlimited:true,reserved:n,remainingPhotos:null});
    await ensure(db,user,date);
    ops.push(q(`INSERT OR IGNORE INTO usage_events(operation_id,user_id,quota_date,photo_count,status)
      SELECT ?,?,?,MAX(1,MIN(?,balance)),CASE WHEN balance>0 THEN 'pending' ELSE 'rejected' END
      FROM (SELECT ${available} AS balance FROM daily_quotas d WHERE user_id=? AND quota_date=?)`,id,user,date,n,user,date));
  }
  ops.push(q(`UPDATE usage_events SET status='rejected' WHERE ${key} AND status='pending'
    AND created_at<=datetime('now','-15 minutes')`,id,user));
  if(action==='commit'){
    ops.push(q(`UPDATE usage_events SET status='processing',photo_count=?
      WHERE ${key} AND status='pending' AND photo_count>=?`,n,id,user,n),
      q(`UPDATE daily_quotas SET used_photos=used_photos+?,updated_at=CURRENT_TIMESTAMP
        WHERE user_id=? AND quota_date=(SELECT quota_date FROM usage_events WHERE ${key} AND status='processing')`,n,user,id,user),
      q(`UPDATE usage_events SET status='completed' WHERE ${key} AND status='processing'`,id,user));
  }else if(action==='cancel'){
    ops.push(q(`UPDATE usage_events SET status='rejected' WHERE ${key} AND status='pending' AND photo_count>=?`,id,user,n));
  }
  ops.push(q(`SELECT status,photo_count,quota_date FROM usage_events WHERE ${key}`,id,user),
    q(`SELECT ${available} AS remaining FROM daily_quotas d WHERE user_id=? AND quota_date=?`,user,date));
  const results=await db.batch(ops), row=results.at(-2).results[0];
  if(!row)return fail('operation-id-conflict');
  const receipt={ok:true,unlimited:false,remainingPhotos:results.at(-1).results[0]?.remaining??0};
  if(row.status==='rejected')return action==='cancel'?Response.json({...receipt,cancelled:true}):fail('daily-quota-exceeded');
  if(action==='reserve'&&row.status==='pending'&&row.quota_date===date&&row.photo_count<=n)
    return Response.json({...receipt,reserved:row.photo_count});
  if(action==='commit'&&row.status==='completed'&&row.photo_count===n)
    return Response.json({...receipt,chargedPhotos:n});
  if(row.status==='pending'&&action!=='reserve'&&n>row.photo_count)return fail('invalid-count',400);
  return fail('operation-id-conflict');
}
