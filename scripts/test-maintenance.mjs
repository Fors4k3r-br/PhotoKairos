const getStatus=session=>readStatus(session,{fresh:true}); // O teste muda a licença diretamente no banco.
import assert from 'node:assert/strict';
import { timingSafeEqual,randomBytes } from 'node:crypto';
import { APP_VERSION, APP_BUILD } from '../changelog.js';
import { cleanup } from '../worker/src/maintenance.js';
import { getStatus as readStatus,exchange } from '../src/js/account/api.js';

export async function testMaintenance({fixture,db,env,call,worker,session,sandbox,demoEnv,login,token}){
  const key=randomBytes(32).toString('hex');
  const admin={...env,ADMIN_SECRET:key};
  const email='demo@example.invalid';
  const set=(edition,secret=key,target=email)=>call('admin/set-edition',{email:target,edition},secret,admin,worker);
  const del=(body={confirm:'DELETE'})=>call('account/delete',body,session.token,env,worker);
  const total=table=>db.prepare('SELECT COUNT(*) n FROM '+table).get().n;
  const log=[], warn=console.warn, info=console.log, originalClock=Date.now;
  const original=crypto.subtle.timingSafeEqual;
  if(!original) crypto.subtle.timingSafeEqual=timingSafeEqual;
  try {
    console.warn=console.log=message=>log.push(message);
    for(const [app,config,name,environment] of [[worker,env,'photokairos-api','production'],[sandbox,demoEnv,'photokairos-demo','demo']]){
      const health=await app.fetch(new Request('https://local/api/health'),config);
      assert.deepEqual(await health.json(),{ok:true,service:name,environment,version:APP_VERSION,build:APP_BUILD});
    }
    assert.equal((await call('admin/set-edition',{},key,env,worker)).status,404);
    assert.equal((await call('admin/set-edition',{},key,{...demoEnv,ADMIN_SECRET:key},sandbox)).status,404);
    assert.equal((await set('pro','x'.repeat(key.length))).status,401);
    const throttled={...admin,ADMIN_LIMIT:{limit:async()=>({success:false})}};
    assert.equal((await call('admin/set-edition',{email,edition:'pro'},key,throttled,worker)).status,429);
    assert.equal((await set('invalid')).status,400);
    assert.equal((await set('pro',key,'missing@example.invalid')).status,404);
    db.exec("UPDATE users SET edition='free'; DELETE FROM edition_history");
    assert.equal((await (await set('pro',key,email.toUpperCase())).json()).user.edition,'pro');
    assert.equal((await getStatus(session)).unlimited,true);
    assert.equal((await set('pro')).status,200);
    assert.equal(total('edition_history'),1);
    assert.equal((await set('free')).status,200);
    env.PRO_ADMIN_EMAILS=email;
    assert.equal((await getStatus(await exchange(login.idToken))).edition,'free');
    assert.equal(total('edition_history'),2);
    const now=Date.now(), id=db.prepare('SELECT id FROM users').get().id;
    const existing=await cleanup(env.DB,now);
    db.prepare("INSERT INTO daily_quotas(user_id,quota_date) VALUES(?,'2000-01-01')").run(id);
    db.prepare("INSERT INTO usage_events(operation_id,user_id,quota_date,photo_count,status,created_at) VALUES('old',?,'2000-01-01',1,'completed','2000-01-01')").run(id);
    db.prepare("INSERT INTO reward_events(transaction_id,user_id,quota_date,created_at) VALUES('old',?,'2000-01-01','2000-01-01')").run(id);
    for(const op of ['old','recent','expired','active']){
      db.prepare("INSERT INTO reward_intents(operation_id,user_id,quota_date,created_ms,expires_ms) VALUES(?,?,'2000-01-01',1,?)").run(op,id,op==='active'?now+1000:2);
      if(['old','recent'].includes(op))
        db.prepare("INSERT INTO reward_transactions VALUES(?,?,'2000-01-01',1,'unit',10,?)").run(op,op,op==='old'?'2000-01-01':'2099-01-01');
    }
    const counts=await cleanup(env.DB,now);
    assert.equal(counts.reward_transactions,1);
    assert.equal(counts.reward_intents,existing.reward_intents+2);
    assert.equal(counts.daily_quotas,1);
    assert.equal(counts.usage_events,1);
    assert.equal(counts.reward_events,1);
    await worker.scheduled({scheduledTime:now},env);
    assert.deepEqual(await cleanup(env.DB,now),counts);
    await worker.scheduled({scheduledTime:now},{...env,CLEANUP_MODE:'apply'});
    assert.ok(Object.values(await cleanup(env.DB,now)).every(n=>n===0));
    assert.equal(total('users'),1);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM reward_intents WHERE operation_id IN ('recent','active')").get().n,2);
    assert.ok(db.prepare("SELECT 1 FROM reward_transactions WHERE transaction_id='recent'").get());
    assert.equal((await call('account/delete',{},null,env,worker)).status,401);
    assert.equal((await del({confirm:'DELETE',email:'other'})).status,400);
    Date.now=()=>now+601000;
    assert.equal((await del()).status,403);
    assert.equal((await del({confirm:'DELETE',idToken:'bad'})).status,403);
    const wrong=await del({confirm:'DELETE',idToken:fixture('local-free','other')});
    assert.equal((await wrong.json()).error,'different-account');
    assert.equal(total('users'),1);
    Date.now=originalClock;
    await worker.fetch(new Request('https://local/api/reward/ssv?signature=PRIVATE'),env);
    assert.equal((await call('commit',{operationId:crypto.randomUUID()},session.token,env,worker)).status,409);
    db.exec("INSERT INTO users(id,email) VALUES('separate','other@example.invalid')");
    Date.now=()=>now+602000;
    assert.equal((await del({confirm:'DELETE',idToken:fixture('local-free')})).status,200);
    Date.now=originalClock;
    assert.equal(total('users'),1);
    assert.ok(db.prepare("SELECT id FROM users WHERE id='separate'").get());
    for(const table of ['daily_quotas','usage_events','reward_events','reward_intents','reward_transactions','edition_history']) assert.equal(total(table),0);
    await assert.rejects(getStatus(session),{status:401});
    assert.equal((await del()).status,401);
    const events=log.map(line=>JSON.parse(line).event);
    for(const name of ['edition_set','ssv_rejected','authentication_failed','operation_conflict','retention','account_deleted']) assert.ok(events.includes(name));
    for(const value of [key,session.token,id,email,'PRIVATE']) assert.ok(!log.join('').includes(value));
    const fresh=await exchange(login.idToken);
    const initial=await getStatus(fresh);
    assert.equal(initial.unlimited,false);
    assert.equal(initial.remainingPhotos,0);
    assert.notEqual(initial.accountId,id);
    db.exec("UPDATE daily_quotas SET bonus_photos=10");
    assert.equal((await getStatus(fresh)).remainingPhotos,10);
    Date.now=()=>now+86400000;
    assert.equal((await getStatus(fresh)).remainingPhotos,0);
    Date.now=originalClock;
    assert.equal((await call('account/delete',{confirm:'DELETE'},fresh.token,env,worker)).status,200);
  } finally {
    console.warn=warn; console.log=info; Date.now=originalClock;
    if(!original) delete crypto.subtle.timingSafeEqual;
  }
  console.log('OK administração, histórico, limpeza simulada e efetiva, exclusão, isolamento, logs e versão');
}
