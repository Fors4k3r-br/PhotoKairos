import assert from 'node:assert/strict';
import { generateKeyPairSync,sign } from 'node:crypto';
import { day, intent, callback, REWARD_WARNING_AT } from '../worker/src/ssv.js';

export async function testSSV({db,env,call,worker,session}) {
  const user = db.prepare('SELECT id FROM users').get().id;
  const config={...env,ADMOB_REWARDED_UNIT_ID_FREE:'ca-app-pub-1234567890123456/1234567890'};
  const post=()=>call('reward/intent',{},session.token,config,worker);
  assert.equal((await call('reward/intent',{},null,config,worker)).status,401);
  const op=(await (await post()).json()).operationId;
  assert.match(op,/^[a-f0-9-]{36}$/);
  const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const prev=globalThis.fetch, clock=Date.now;
  try {
    globalThis.fetch=async url=>{
      assert.equal(url,'https://www.gstatic.com/admob/reward/verifier-keys.json');
      return Response.json({keys:[{keyId:7,base64:publicKey.export({type:'spki',format:'der'}).toString('base64')}]});
    };
    function url(id,tx,stamp=Date.now(),unit='1234567890') {
      const query='ad_network=42&ad_unit='+unit+'&custom_data='+id+'&reward_amount=1&reward_item=foto%20extra&timestamp='+stamp+'&transaction_id='+tx+'&user_id=ignored';
      return 'https://local/api/reward/ssv?'+query+'&signature='+sign('sha256',Buffer.from(query),privateKey).toString('base64url')+'&key_id=7';
    }
    const send=async link=>(await worker.fetch(new Request(link),config)).status;
    const create=async()=> (await (await intent(config,user)).json()).operationId;
    const link=url(op,'a');
    const timing=db.prepare('SELECT expires_ms-created_ms ttl FROM reward_intents WHERE operation_id=?').get(op);
    assert.equal(timing.ttl,7200000);
    assert.equal(await send(link.replace('key_id=7','key_id=8')),403);
    assert.equal(await send(link+'&transaction_id=twice'),400);
    db.exec("CREATE TRIGGER simulate_failure BEFORE UPDATE ON daily_quotas BEGIN SELECT RAISE(ABORT,'fixture'); END");
    await assert.rejects(callback(new URL(link),config),/fixture/);
    db.exec('DROP TRIGGER simulate_failure');
    assert.equal(db.prepare('SELECT status FROM reward_intents WHERE operation_id=?').get(op).status,'pending');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM reward_transactions').get().n,0);
    assert.equal(await send(link.replace('foto%20','foto+')),403);
    assert.equal(await send(url(op,'x',Date.now(),'555')),400);
    assert.equal(await send(url(crypto.randomUUID(),'none')),409);
    assert.deepEqual(await Promise.all([send(link),send(link)]),[200,200]);
    const receipt=await (await worker.fetch(new Request('https://local/api/status?operationId='+op,
      {headers:{Authorization:'Bearer '+session.token}}),config)).json();
    assert.equal(receipt.creditedDate,day(Number(new URL(link).searchParams.get('timestamp'))));
    assert.equal(receipt.rewardWarningAt,REWARD_WARNING_AT);
    assert.equal(receipt.rewardUnit,config.ADMOB_REWARDED_UNIT_ID_FREE);
    assert.equal(await send(url(op,'other')),409);
    assert.equal(await send(url(await create(),'a')),409);
    const dead=await create();
    db.prepare('UPDATE reward_intents SET expires_ms=0 WHERE operation_id=?').run(dead);
    assert.equal(await send(url(dead,'dead')),409);
    assert.equal(db.prepare('SELECT count(*) n FROM reward_transactions').get().n,1);
    let now=Date.parse('2032-05-15T02:59:00Z');
    Date.now=()=>now;
    const early=await create(), late=await create(), earlyUrl=url(early,'early');
    now+=120000;
    assert.equal(await send(earlyUrl),200);
    assert.equal(await send(url(late,'late',now*1000)),200);
    assert.equal(day(now),'2032-05-15');
    assert.deepEqual([...Object.values(db.prepare('SELECT i.quota_date a,t.quota_date b FROM reward_intents i JOIN reward_transactions t USING(operation_id) WHERE operation_id=?').get(late))],['2032-05-14','2032-05-15']);
    const spare=await create();
    for(let i=1;i<REWARD_WARNING_AT;i++) assert.equal(await send(url(await create(),'tx'+i)),200);
    const eleventh=await create();
    const url11=url(eleventh,'eleven');
    assert.equal(await send(url11),200);
    assert.equal(await send(url11),200);
    assert.equal(await send(url(spare,'twelve')),200);
    const total=db.prepare("SELECT bonus_photos,reward_count FROM daily_quotas WHERE quota_date='2032-05-15'").get();
    assert.equal(total.bonus_photos,120);
    assert.equal(total.reward_count,12);
    now+=86400000;
    assert.equal(await send(url(await create(),'tomorrow')),200);
    assert.equal(db.prepare("SELECT bonus_photos FROM daily_quotas WHERE quota_date='2032-05-16'").get().bonus_photos,10);
    console.log('OK SSV local, repetição, 12 vídeos, datas, assinatura ECDSA de teste');
  } finally {Date.now=clock; globalThis.fetch=prev;}
}
