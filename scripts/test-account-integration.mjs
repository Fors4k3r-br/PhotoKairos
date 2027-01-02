const getStatus=session=>readStatus(session,{fresh:true}); // As verificações consultam o Worker após mutações externas.
import { testSSV } from './test-ssv.mjs';
// Teste local isolado (Node 22.13+). Sem acesso ao Google ou ao D1 remoto.
import assert from 'node:assert/strict';
// Apenas no carregamento do módulo, em versões do Node que ainda emitem esse aviso.
const originalWarning = process.emitWarning;
const { DatabaseSync } = await (async () => {
  process.emitWarning = function(warning,type,...args) {
    if ((type === 'ExperimentalWarning' || type?.type === 'ExperimentalWarning' || warning?.name === 'ExperimentalWarning') &&
        /^SQLite is an experimental feature/.test(warning?.message ?? warning)) return;
    return originalWarning.call(process,warning,type,...args);
  };
  try { return await import('node:sqlite'); }
  finally { process.emitWarning = originalWarning; }
})();
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import worker from '../worker/src/index.js';
import { exportQuota, syncQuota } from '../src/js/account/quota.js';
import { exchange, getStatus as readStatus, usage } from '../src/js/account/api.js';

const db = new DatabaseSync(':memory:');
for (const file of ['0001_initial.sql','0002_google_auth_and_events.sql','0003_reward_intents.sql','0004_maintenance.sql']) {
  db.exec(readFileSync(new URL('../worker/migrations/' + file, import.meta.url), 'utf8'));
}
db.exec(`INSERT INTO users (id) VALUES('before');
  INSERT INTO daily_quotas(user_id,quota_date,used_photos,bonus_photos)
  VALUES ('before',DATE('now','-3 hours'),12,10),('before','2001-01-01',5,0)`);
db.exec(readFileSync(new URL('../worker/migrations/0005_video_only.sql',import.meta.url),'utf8'));
assert.deepEqual(db.prepare('SELECT legacy_used FROM daily_quotas ORDER BY quota_date').all().map(r=>r.legacy_used),[0,10]);
db.exec("DELETE FROM users WHERE id='before'");
const env = {
  GOOGLE_CLIENT_ID_WEB: 'local-web', GOOGLE_CLIENT_ID_FREE: 'local-free', GOOGLE_CLIENT_ID_PRO: 'local-pro',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  DB: { prepare(sql) {
    const stmt = db.prepare(sql);
    return { bind: (...params) => ({ first: () => stmt.get(...params), run: () => stmt.run(...params), all: () => stmt.all(...params) }) };
  }, batch(ops) {
    db.exec('BEGIN');
    try {
      const out = ops.map(op => ({ results: op.all() }));
      db.exec('COMMIT');
      return out;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } }
};
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
function fixture(azp,sub='local') {
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = encode({ kid: 'fixture', alg: 'RS256' }) + '.' + encode({
    sub, name: 'João', email: 'demo@example.invalid', email_verified: true,
    iat, exp: iat + 600, aud: 'local-web', azp, iss: 'https://accounts.google.com'
  });
  return unsigned + '.' + sign('sha256', Buffer.from(unsigned), privateKey).toString('base64url');
}
const original = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture' }] });
    }
    return worker.fetch(new Request(url, options), env);
  };
  for (const app of ['local-web','local-free','local-pro']) {
    const session = await exchange(fixture(app));
    assert.equal(session.name, 'João');
    const status = await getStatus(session);
    assert.equal(status.edition, 'free');
    assert.equal(status.remainingPhotos, 0);
    assert.equal(status.baseDailyLimit,0);
  }
  assert.equal(db.prepare('SELECT count(*) AS total FROM users').get().total, 1);
  const session = await exchange(fixture('local-free'));
  const other = await exchange(fixture('local-web'));
  const store = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k)
  } });
  for (const action of ['reserve','consume']) {
    const denied=await worker.fetch(new Request('https://localhost/api/'+action,{
      method:'POST',headers:{Authorization:'Bearer '+session.token},
      body:JSON.stringify({operationId:crypto.randomUUID(),photoCount:1})
    }),env);
    assert.equal(denied.status,409);
  }
  db.exec('UPDATE daily_quotas SET used_photos=12,legacy_used=10,bonus_photos=10');
  assert.equal((await getStatus(session)).remainingPhotos,8);
  const oldQuota=exportQuota(session,await getStatus(session),()=>true);
  const item=await oldQuota.reserve();
  assert.equal((await getStatus(session)).remainingPhotos,7);
  await oldQuota.finish(item,false);
  db.exec('UPDATE daily_quotas SET legacy_used=0,used_photos=0,bonus_photos=10');
  const status = await syncQuota(session);
  const {reconcileCopies,reservationCounts}=await import('../src/js/account/copyReleases.js');
  db.exec('UPDATE daily_quotas SET used_photos=22,bonus_photos=30');
  const lost=crypto.randomUUID();
  await usage(session,'reserve',lost);
  const reservedStatus=await getStatus(session);
  assert.equal(reservedStatus.remainingPhotos,7);
  let operations=[lost],active=true;
  const plugin={async releases({account,confirmed}){
    if(account!==reservedStatus.accountId)return {operations:[]};
    if(confirmed)operations=operations.filter(id=>id!==confirmed);
    return {operations,active};
  }};
  const during=await reconcileCopies(reservedStatus,session,plugin,()=>true);
  assert.deepEqual(reservationCounts(during),{processing:0,releasing:1});
  assert.deepEqual(reservationCounts({...during,reservedPhotos:3}),{processing:2,releasing:1});
  active=false;
  const waiting=await reconcileCopies({...reservedStatus,reservedPhotos:10},session,
    {releases:async()=>({active:true,operations:[lost],photos:10})},()=>true);
  assert.deepEqual(reservationCounts(waiting),{processing:0,releasing:10});
  const wrong={...reservedStatus,accountId:'another'};
  assert.equal(await reconcileCopies(wrong,session,plugin,()=>true),wrong);
  await reconcileCopies(reservedStatus,session,plugin,()=>false);
  assert.equal((await getStatus(session)).remainingPhotos,7);
  const offline=await reconcileCopies(reservedStatus,session,plugin,()=>true,async()=>{throw Error('offline');});
  assert.equal(offline.pendingReleases,1);
  assert.deepEqual(operations,[lost]);
  const after=await reconcileCopies(reservedStatus,session,plugin,()=>true);
  assert.equal(after.remainingPhotos,8);
  assert.equal(after.usedPhotos,22);
  assert.equal(after.reservedPhotos,0);
  assert.deepEqual(operations,[]);
  operations=[lost]; // reinício após cancelamento aceito e antes da remoção local
  assert.equal((await reconcileCopies(after,session,plugin,()=>true)).remainingPhotos,8);
  assert.deepEqual(operations,[]);
  assert.equal((await reconcileCopies(reservedStatus,session,{releases:async()=>({recent:true})},()=>true)).remainingPhotos,8);
  console.log('OK liberação 7 → 8, conta isolada, repetição e sincronização após reconexão');
  db.exec('UPDATE daily_quotas SET used_photos=0,bonus_photos=10');
  const quota = exportQuota(session, status, () => true);
  const cancelled = await quota.reserve();
  assert.equal((await getStatus(other)).remainingPhotos, 9);
  assert.equal((await getStatus(other)).usedPhotos, 0);
  await quota.finish(cancelled, false);
  assert.equal((await getStatus(other)).remainingPhotos, 10);
  await assert.rejects(usage(session, 'commit', cancelled), { status: 409 });
  const id = await quota.reserve();
  const dispatch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    await dispatch(...args);
    throw new Error('Resposta perdida');
  };
  await assert.rejects(quota.finish(id, true));
  assert.equal(store.size, 1);
  globalThis.fetch = dispatch;
  assert.equal((await syncQuota(session)).usedPhotos, 1);
  assert.equal(store.size, 0);
  await usage(session, 'commit', id);
  assert.equal((await getStatus(other)).usedPhotos, 1);
  await assert.rejects(usage(session, 'reserve', id), {status:409});
  globalThis.fetch = async (...args) => {
    await dispatch(...args);
    throw new Error('Resposta de reserva perdida');
  };
  await assert.rejects(quota.reserve());
  globalThis.fetch = dispatch;
  assert.equal((await getStatus(other)).reservedPhotos,1);
  assert.equal((await syncQuota(session)).reservedPhotos,0);
  const expired = await quota.reserve();
  db.prepare("UPDATE usage_events SET created_at=datetime('now','-16 minutes') WHERE operation_id=?").run(expired);
  await assert.rejects(usage(session, 'commit', expired), {status:409});
  assert.equal((await getStatus(other)).remainingPhotos, 9);
  db.exec("UPDATE daily_quotas SET used_photos=9");
  const attempts = await Promise.allSettled([quota.reserve(), quota.reserve()]);
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  const last = attempts.find(a => a.status === 'fulfilled').value;
  assert.equal((await getStatus(other)).remainingPhotos, 0);
  const consume = operationId => worker.fetch(new Request('https://localhost/api/consume', {
    method:'POST',headers:{Authorization:'Bearer '+session.token}, body:JSON.stringify({operationId,photoCount:1})
  }),env);
  assert.equal((await consume('direct_when_full')).status,409);
  await Promise.all([quota.finish(last,true),usage(session,'commit',last)]);
  assert.equal((await getStatus(other)).usedPhotos,10);
  await assert.rejects(quota.reserve(),/Saldo insuficiente/);
  db.exec('UPDATE daily_quotas SET bonus_photos=20');
  assert.equal((await consume('direct_with_bonus')).status,200);
  assert.equal((await consume('direct_with_bonus')).status,200);
  assert.equal((await getStatus(other)).remainingPhotos,9);
  db.exec("UPDATE users SET edition='pro'");
  assert.equal(await quota.reserve(),null);
  assert.equal((await getStatus(other)).usedPhotos,11);
  db.exec("UPDATE users SET edition='free'");
  assert.equal((await getStatus(other)).remainingPhotos,9);
  const hold = await quota.reserve();
  assert.ok(hold);
  await quota.finish(hold,false);
  await assert.rejects(exportQuota(session,status,()=>false).reserve(),/Entre novamente/);
  console.log('OK: disputa pelo último crédito, cancelamento, expiração, confirmação repetida, perda de resposta, bônus e troca de licença.');
  db.exec("UPDATE users SET edition='pro'");
  assert.equal((await getStatus(await exchange(fixture('local-web')))).unlimited, true);
  await assert.rejects(exchange(fixture('unknown')), {status: 401});
  console.log('OK: sessão, saldo, identidade única e licença em SQLite local.');
  const {default: sandbox} = await import('../worker/src/demo.js');
  const demoEnv = {...env, DB: undefined, DEMO_DB:env.DB, DEMO_EMAIL:'demo@example.invalid',
    DEMO_SESSION_SECRET:randomBytes(32).toString('hex')};
  const call = (path,body,token,config=demoEnv,app=sandbox) => app.fetch(new Request('https://example.invalid/api/'+path,{
    method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)
  }),config);
  const login = {idToken:fixture('local-free')};
  assert.equal((await call('auth/google',login,null,{...demoEnv,DEMO_EMAIL:'other@example.invalid'})).status,403);
  const token = (await (await call('auth/google',login)).json()).sessionToken;
  const demoStatus=await sandbox.fetch(new Request("https://example.invalid/api/status",{headers:{Authorization:"Bearer "+token}}),demoEnv);
  assert.equal((await demoStatus.json()).blockSize,10);
  assert.equal((await getStatus(other)).blockSize,undefined);
  const bonus = {operationId:crypto.randomUUID(),quotaDate:status.quotaDate,amount:999};
  const grant = (body=bonus) => call('demo/reward',body,token);
  assert.equal((await call('demo/reward',bonus,session.token)).status,401);
  assert.equal((await call('demo/reward',bonus,session.token,env,worker)).status,404);
  assert.equal((await grant()).status,403);
  db.exec("UPDATE users SET edition='free'");
  assert.equal((await grant({...bonus,quotaDate:'2020-01-01'})).status,409);
  assert.equal((await grant({...bonus,operationId:'bad'})).status,400);
  const before = await getStatus(other);
  for (const response of await Promise.all([grant(),grant()])) {
    const receipt=await response.json();
    assert.equal(receipt.bonus,10);
    assert.equal(receipt.rewardCount,before.rewardCount+1);
    assert.equal(receipt.remainingPhotos,before.remainingPhotos+10);
    assert.ok(!('email' in receipt) && !('accountId' in receipt));
  }
  assert.equal((await getStatus(other)).remainingPhotos,before.remainingPhotos+10);
  assert.equal((await grant({...bonus,operationId:crypto.randomUUID()})).status,200);
  assert.equal((await getStatus(other)).rewardCount,before.rewardCount+2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM reward_events WHERE source='demo'").get().n,2);
  console.log('OK: isolamento das sessões, conta autorizada, data, plano, repetição e bônus fixo.');
  await (await import("./test-demo-blocks.mjs")).testBlocks(db,call,token);
  await testSSV({db,env,call,worker,session});
  const {testMaintenance}=await import('./test-maintenance.mjs');
  await testMaintenance({fixture,db,env,call,worker,session,sandbox,demoEnv,login,token});
} finally {
  globalThis.fetch = original;
  db.close();
}
