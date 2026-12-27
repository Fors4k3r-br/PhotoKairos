import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {guardFree} from './check-free-release.mjs';
const dir=mkdtempSync(join(tmpdir(),'photokairos-'));
try {
  mkdirSync(join(dir,'assets'));
  guardFree(dir,{PUBLICAR:'true'});
  assert.throws(()=>guardFree(dir,{PUBLICAR:'true',VITE_DEMO_REWARDS:'true'}),/publicada/);
  writeFileSync(join(dir,'assets','test.js'),'https://photokairos-demo.appsbyfors4k3r.workers.dev');
  assert.throws(()=>guardFree(dir,{}),/demonstração/);
  guardFree(dir,{VITE_DEMO_REWARDS:'true',PUBLICAR:'false'});
  const workflow=readFileSync('.github/workflows/android_free.yml','utf8');
  assert.match(workflow,/npm run build\s+node scripts\/check-free-release.mjs/);
  assert.match(workflow,/VITE_DEMO_REWARDS.*true[\s\S]*PUBLICAR.*true/);
} finally {rmSync(dir,{recursive:true,force:true});}
console.log('OK proteção do build Free');

import {spawnSync} from 'node:child_process';
import {copyFileSync} from 'node:fs';
const demoDir=mkdtempSync(join(tmpdir(),'demo-d1-'));
try {
  for(const f of ['configurar-demo.mjs','wrangler.demo.toml.example'])
    copyFileSync('worker/'+f,join(demoDir,f));
  const a=crypto.randomUUID(), b=crypto.randomUUID();
  const run=id=>spawnSync(process.execPath,['configurar-demo.mjs',id],{cwd:demoDir,env:{}}).status;
  assert.notEqual(run(a),0);
  writeFileSync(join(demoDir,'wrangler.toml'),'database_id = "'+a+'"');
  assert.notEqual(run(a),0);
  assert.equal(run(b),0);
  assert.ok(readFileSync(join(demoDir,'wrangler.demo.toml'),'utf8').includes(b));
} finally {rmSync(demoDir,{recursive:true,force:true});}
