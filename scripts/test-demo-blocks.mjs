import assert from 'node:assert/strict';
export async function testBlocks(db,call,token){
  const post=async(action,id,count,code=200)=>{
    const r=await call(action,{operationId:id,photoCount:count},token);
    const receipt=await r.json();
    assert.equal(r.status,code,JSON.stringify(receipt));
    return receipt;
  };
  const uuid=()=>crypto.randomUUID();
  const previous=db.prepare('SELECT * FROM daily_quotas').all();
  db.exec("UPDATE daily_quotas SET bonus_photos=10,used_photos=0,legacy_used=0");
  for(const n of [0,11,1.5,'2',null])assert.equal((await post('reserve',uuid(),n,400)).error,'invalid-count');
  const id=uuid();
  for(const r of await Promise.all([post('reserve',id,10),post('reserve',id,10)])){
    assert.equal(r.reserved,10);assert.equal(r.remainingPhotos,0);
  }
  assert.equal((await post('reserve',uuid(),1,409)).error,'daily-quota-exceeded');
  for(let i=0;i<2;i++)assert.equal((await post('commit',id,3)).remainingPhotos,7);
  await post('cancel',id,3,409);
  await post('commit',id,4,409);
  await post('reserve',id,10,409);
  const a=uuid(),b=uuid();
  const granted=await Promise.all([post('reserve',a,3),post('reserve',b,10)]);
  assert.equal(granted[1].reserved,4);
  await post('commit',b,5,400);
  for(let i=0;i<2;i++)assert.equal((await post('cancel',b,4)).remainingPhotos,4);
  await post('cancel',a);
  const old=uuid();
  assert.equal((await post('reserve',old)).reserved,true);
  assert.equal((await post('commit',old)).chargedPhotos,1);
  db.exec('UPDATE daily_quotas SET used_photos=0');
  const full=uuid();
  await post('reserve',full,10);
  assert.equal((await post('cancel',full,10)).remainingPhotos,10);
  await post('commit',full,1,409);
  const stale=uuid();
  await post('reserve',stale,10);
  db.prepare("UPDATE usage_events SET created_at=datetime('now','-16 minutes') WHERE operation_id=?").run(stale);
  await post('commit',stale,8,409);
  for(const row of previous)db.prepare('UPDATE daily_quotas SET used_photos=?,bonus_photos=?,legacy_used=? WHERE user_id=? AND quota_date=?')
    .run(row.used_photos,row.bonus_photos,row.legacy_used,row.user_id,row.quota_date);
  console.log('OK Demo: validação, reserva parcial, concorrência, repetição, expiração e compatibilidade');
}
