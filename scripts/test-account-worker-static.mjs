import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../worker/migrations/0001_initial.sql', import.meta.url), 'utf8');
const authMigration = readFileSync(new URL('../worker/migrations/0002_google_auth_and_events.sql', import.meta.url), 'utf8');
const checks = [
  ['Google ID token RS256 verification', /RSASSA-PKCS1-v1_5/.test(worker)],
  ['Google audience validation with separate dashboard Client IDs', /GOOGLE_CLIENT_ID_FREE/.test(worker) && /GOOGLE_CLIENT_ID_PRO/.test(worker) && /GOOGLE_CLIENT_ID_WEB/.test(worker) && /claims\.azp/.test(worker)],
  ['Signed server session', /SESSION_SECRET/.test(worker) && /SESSION_ISSUER/.test(worker)],
  ['São Paulo quota date', /America\/Sao_Paulo/.test(readFileSync(new URL('../worker/src/ssv.js',import.meta.url),'utf8'))],
  ['Authenticated user status', /\/api\/status/.test(worker) && /authenticate\(request, env\)/.test(worker)],
  ['Idempotent server consumption', /operationId/.test(worker) && /usage_events/.test(worker)],
  ['SSV público e intenção autenticada', worker.includes('/api/reward/ssv') && worker.indexOf('/api/reward/intent') > worker.indexOf('await authenticate(request')],
  ['No client-provided user identity header', !/headers\.get\(['"]x-user-id['"]\)/i.test(worker)],
  ['D1 reward event uniqueness', /transaction_id TEXT PRIMARY KEY/.test(authMigration)],
  ['D1 quota and usage tables', /CREATE TABLE IF NOT EXISTS daily_quotas/.test(migration) && /CREATE TABLE IF NOT EXISTS usage_events/.test(authMigration)],
  ['D1 migration upgrades existing users schema', /ALTER TABLE users ADD COLUMN google_sub TEXT/.test(authMigration) && /ALTER TABLE users ADD COLUMN display_name/.test(authMigration)]
];
for (const [label, ok] of checks) {
  console.log(`${ok ? 'OK' : 'FALHOU'} - ${label}`);
  if (!ok) process.exitCode = 1;
}
