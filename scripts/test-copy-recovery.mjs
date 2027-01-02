import assert from 'node:assert/strict';
import {monitorRecovery} from '../src/js/platform/copyRecovery.js';
import {readFileSync} from 'node:fs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({offline=true,pending=true,allowed=true,probe}={}){
  const win=Object.assign(new EventTarget(),{navigator:{onLine:!offline}});
  let clock=1020,visible=false,dismiss,queries=0;
  const messages=[];
  const plugin={async hasPending(){
    queries++;
    if(probe)return probe();
    return {pending,account:'private',name:'secret.jpg'};
  }};
  const view={
    show(message){messages.push(message);visible=true;return true;},
    close(){if(visible){visible=false;dismiss();}},
    onDismiss(fn){dismiss=fn;}
  };
  const monitor=monitorRecovery({plugin,win,view,openedAt:1000,now:()=>clock,canShow:()=>allowed});
  return {monitor,view,messages,visible:()=>visible,queries:()=>queries,
    online(){clock+=30000;win.navigator.onLine=true;win.dispatchEvent(new Event('online'));}};
}
for(const opts of [{pending:false},{allowed:false},{offline:false},{probe:()=>Promise.reject(Error('old plugin'))}]){
  const f=fixture(opts);await flush();assert.equal(f.visible(),false);f.monitor.reset();
}
for(const dismiss of [true,false]){
  const f=fixture();await flush();
  assert.ok(f.visible());assert.match(f.messages[0],/Aguardando conexão/);
  if(dismiss)f.view.close();
  f.online();assert.equal(f.visible(),!dismiss);
  if(!dismiss)assert.match(f.messages.at(-1),/validação/);
  f.monitor.ready();assert.ok(!f.visible());
  f.monitor.starting();
  const result=f.monitor.result({events:[{state:'running',at:800},{state:'running',at:32000},{state:'done',at:35000}]});
  assert.equal(result.recoveryMs,31000);
  assert.ok(result.noticeShown && result.startedOffline);
  assert.equal(result.events.filter(e=>e.event==='noticeDismissed').length,Number(dismiss));
  assert.equal(f.queries(),1);
  assert.doesNotMatch(JSON.stringify([result,f.messages]),/private|secret/);
}
{
  let resolve;
  const f=fixture({probe:()=>new Promise(done=>{resolve=done;})});
  f.monitor.ready();resolve({pending:true});await flush();
  assert.equal(f.messages.length,0);
}
{
  const f=fixture();await flush();
  f.monitor.issue('login');assert.match(f.messages.at(-1),/Entre com a conta/);
  f.monitor.reset();f.online();assert.ok(!f.visible());
  assert.equal(f.monitor.result({}),undefined);
}
{
  const f=fixture({offline:false});await flush();
  f.monitor.issue('unavailable');assert.match(f.messages.at(-1),/Atualizar/);
  f.monitor.ready();f.monitor.starting();
  assert.equal(f.monitor.result({events:[{state:'running',at:900}]}).recoveryMs,null);
}
const java=readFileSync(new URL('../android-copies/CopyPlugin.java',import.meta.url),'utf8');
const check=java.split('void hasPending(')[1].split('@PluginMethod')[0];
assert.match(check,/ready\|running\|interrupted/);
assert.match(check,/!CopyService\.busy\(\)/);
assert.deepEqual([...check.matchAll(/reply\.put\("([^"]+)"/g)].map(m=>m[1]),['pending']);
assert.doesNotMatch(check,/\.save\(|\.clear\(|\.start\(|\.delete\(/);
console.log('OK: aviso local, privacidade, saída, corrida de validação, sessão e tempo de recuperação.');

for(const mode of ['recover','exhaust','login','reset','hidden']){
  const win=Object.assign(new EventTarget(),{navigator:{onLine:false},document:new EventTarget()});
  let timer,clock=100,calls=0,message,dismiss;
  win.setTimeout=(fn,delay)=>{assert.ok(!timer);timer={fn,delay};return 1;};
  win.clearTimeout=()=>{timer=null;};
  const tick=async delay=>{
    assert.equal(timer.delay,delay);
    const {fn}=timer;timer=null;clock+=delay;
    await fn();
  };
  const monitor=monitorRecovery({win,openedAt:100,now:()=>clock,canShow:()=>true,
    view:{show(text){message=text;return true;},close(){},onDismiss(fn){dismiss=fn;}},
    plugin:{async hasPending(){return {pending:true};}},
    retry:async()=>{
      calls++;
      if(mode==='recover'&&calls===2)monitor.ready();
      else monitor.issue('unavailable');
    }});
  await flush();
  assert.ok(!timer);
  if(mode==='recover')dismiss();
  win.navigator.onLine=true;
  win.dispatchEvent(new Event('online'));
  if(mode==='reset')monitor.reset();
  if(mode==='login')monitor.issue('login');
  if(mode==='hidden'){
    win.document.hidden=true;await tick(250);assert.equal(calls,0);
    win.document.hidden=false;win.document.dispatchEvent(new Event('visibilitychange'));
    await tick(250);assert.equal(calls,1);
    win.navigator.onLine=false;win.dispatchEvent(new Event('offline'));
  }
  if(mode==='exhaust'){
    for(const delay of [250,1000,2500,5000,10000,20000])await tick(delay);
    assert.match(message,/Atualizar/);assert.equal(calls,6);
  }
  if(mode==='recover'){
    await tick(250);await tick(1000);
    assert.equal(calls,2);
    monitor.starting();
    const first=monitor.result({events:[]});
    clock+=500;
    monitor.starting();
    const second=monitor.result({events:[{state:'running',at:clock}]});
    assert.equal(first.events.at(-1).event,'resumeUnconfirmed');
    assert.equal(second.events.filter(e=>e.event==='resumeRequested').length,2);
    assert.equal(second.events.at(-1).event,'resumed');
  }
  assert.ok(!timer);
}
console.log('OK: validação automática limitada, segundo plano, login e histórico de retomadas.');
