import {reconcileCopies,reservationCounts} from './copyReleases.js';
import {releaseMetrics} from './metrics.js';
import {releaseWatch,pendingText} from './releaseWatch.js';
import {invalidateStatus} from './api.js';
import {installResume} from './resume.js';
import {runDeletion,deletionError} from './deletion.js';
import {explain} from './api.js';
import {clearAccountUsage} from './quota.js';
import { messageBody } from '../messages.js';
import { accountStore, demo } from './environment.js';
import { exportQuota, syncQuota } from './quota.js';
import { rewardSequence, expiryMessage } from './rewardSequence.js';
import { getRewardedAdUnitId, showFreeRewardedAd, FREE_REWARD_BONUS_PHOTOS, hasRequiredPrivacyOptions, showAdMobPrivacyOptions } from '../platform/admobFree.js';
import { rewardIntent, confirmReward, exchange, getStatus, claimDemo } from './api.js';
import { saveSession, readSession, clearSession } from './storage.js';
import { showGoogleButton, signInAndroid, signOutAndroid } from './google.js';

function showBalance(node, result) {
  const heading = document.createElement('strong');
  heading.textContent = result.unlimited ? 'Conta Pro · Fotos ilimitadas' : 'Conta Free';
  node.replaceChildren(heading);
  if (result.unlimited) return;
  const details = document.createElement('dl');
  const add = (label, value) => {
    const term = document.createElement('dt');
    const data = document.createElement('dd');
    term.textContent = label;
    data.textContent = value;
    details.append(term, data);
  };
  const photos = n => n === 1 ? '1 foto' : n + ' fotos';
  const base=result.baseDailyLimit ?? result.dailyLimit-result.bonusPhotos;
  if (base) add('Saldo inicial', photos(base));
  add(base?'Créditos adicionais':'Créditos de vídeos', photos(result.bonusPhotos));
  add('Fotos utilizadas', photos(result.usedPhotos ?? result.dailyLimit - result.remainingPhotos - (result.reservedPhotos || 0)));
  if (result.legacyUsed) add('Cobertas pelo saldo anterior', photos(result.legacyUsed));
  const {processing,releasing}=reservationCounts(result);
  if (processing) add('Em processamento', photos(processing));
  if (releasing) add('Aguardando liberação', photos(releasing));
  add('Saldo disponível', result.dailyLimit ? result.remainingPhotos + ' de ' + result.dailyLimit + ' fotos' : '0 fotos');
  if (base && !result.bonusPhotos) add('Renovação', 'À meia-noite (Brasília)');
  node.append(details);
  if (!base) {
    const info=document.createElement('p');
    info.textContent='O saldo Free começa zerado todos os dias. Cada vídeo confirmado libera 10 fotos.';
    node.append(info);
  }
  if (result.bonusPhotos > 0) {
    const notice=document.createElement('div');
    messageBody(notice,'',[{tone:'warning',title:'Validade dos créditos',text:expiryMessage}]);
    node.append(notice);
  }
}

export function mountAccount({ android, free, confirmDialog, toast, copyPlugin, copiesReady, recoveryWaiting, recoveryIssue, onAccountRemoved }) {
  const el = id => document.getElementById(id);
  const login = el('accountLogin'), logout = el('accountLogout'), refresh = el('accountRefresh');
  const button = el('googleButton'), profile = el('accountProfile'), balance = el('accountBalance');
  const message = el('accountMessage'), mode = el('accountMode');
  if (!android) login.textContent = 'Conectar conta Google';
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(accountStore) : null;
  let session = null, busy = false, transient = false, generation = 0, timer, lastSync = 0;

  const remove=el('accountDelete');
  let deleting=false, lastAttempt=0, accountId=null;
  const enabled = android && free;
  const releases=releaseWatch({
    available:()=>!!session && !document.hidden && navigator.onLine!==false,
    poll:()=>sync(true,true), notify:note=>render(note)
  });
  let dirty=false;
  if(enabled && copyPlugin){
    const focus=()=>{
      if(document.hidden)return;
      releases.focus();
      if(dirty && !busy)void sync(true,true);
    };
    window.addEventListener('focus',focus);
    document.addEventListener('visibilitychange',focus);
    copyPlugin.addListener?.('creditsReleased',event=>{
      releaseMetrics(event);
      invalidateStatus(session);
      dirty=true;
      focus();
    })?.catch?.(()=>{});
  }
  function receiptKey(){return accountStore+'.pendingReward.'+accountId;}
  function rememberReward(id){
    try{
      if(!id)localStorage.removeItem(receiptKey());
      else localStorage.setItem(receiptKey(),JSON.stringify({id,at:Date.now()}));
    }catch{}
  }
  function pendingReward(){
    if(!enabled || demo || !accountId)return;
    try{
      const row=JSON.parse(localStorage.getItem(receiptKey()));
      if(row && Date.now()-row.at<7200000 && /^[a-f0-9-]{36}$/.test(row.id))return row.id;
      if(row)rememberReward(null);
    }catch{}
  }
  function observeStatus(result) {
    accountId=result.accountId;
    copiesReady?.();
    eligible = !result.unlimited && (demo || (!!result.rewardUnit && result.rewardUnit === getRewardedAdUnitId()));
  }
  const add = el('addCredits'), privacy = el('adPrivacy');
  el('demoLabel').hidden = !enabled || !demo;
  let eligible = false, playing = false;
  privacy.onclick = async () => {
    try { await showAdMobPrivacyOptions(); }
    catch { toast('Não foi possível abrir as opções de privacidade.', 'error'); }
    render();
  };
  add.onclick = () => earn();
  async function earn({ count = 0, pending = false } = {}) {
    if (!enabled || deleting || playing || !session || !eligible) return false;
    playing = true;
    const current = session;
    const valid = () => current === session && current.expires > Date.now();
    render();
    try {
      return await rewardSequence({
        count, pending, bonus: FREE_REWARD_BONUS_PHOTOS, valid,
        ask: options => confirmDialog({ ...options, reward: true }),
        watch: showFreeRewardedAd, notify: toast,
        begin: demo ? null : () => rewardIntent(current),
        claim: async (id, date, previous) => {
          if (demo){
            const receipt=await claimDemo(current,id,date);
            if(!Number.isSafeInteger(receipt.remainingPhotos) || !Number.isSafeInteger(receipt.rewardCount))return;
            const updated={...previous,...receipt};
            if(valid()){observeStatus(updated);showBalance(balance,updated);}
            return updated;
          }
          rememberReward(id);
          render('Confirmando sua recompensa…');
          const notice=document.createElement('div');
          notice.className='reward-confirming';
          notice.setAttribute('role','status');
          notice.textContent='Confirmando sua recompensa…';
          document.body.append(notice);
          try {
            const receipt=await confirmReward(current,id,valid);
            if (valid()) {
              rememberReward(null);
              observeStatus(receipt);
              showBalance(balance,receipt);
            }
            return receipt;
          } finally { notice.remove(); }
        },
        status: async () => {
          const result = await syncQuota(current,{fresh:true});
          if (valid()) {
            observeStatus(result);
            lastSync = Date.now();
            showBalance(balance, result);
          }
          return result;
        }
      });
    } catch (error) {
      if (valid()) toast(
        explain(error,'Não foi possível confirmar a recompensa. Atualize o saldo em Minha conta antes de assistir novamente.'), 'warn', 5500);
      return false;
    } finally {
      playing = false;
      render();
    }
  }

  function render(note = '') {
    if (!session) eligible = false;
    add.hidden = !enabled || !session || !eligible;
    remove.hidden=!session;
    remove.disabled=busy || playing || deleting;
    add.disabled = playing || deleting;
    logout.disabled = privacy.disabled = playing || deleting;
    privacy.hidden = !enabled || !hasRequiredPrivacyOptions();
    profile.textContent = session ? [session.name, session.email].filter(Boolean).join(' · ') : 'Entre para consultar sua licença e seus créditos em outros dispositivos.';
    message.textContent = [releases.exhausted ? pendingText : note, transient && session ? 'Sessão temporária. Ao fechar ou recarregar, entre novamente.' : ''].filter(Boolean).join(' ');
    login.hidden = !!session;
    login.disabled = refresh.disabled = busy || playing || deleting;
    logout.hidden = refresh.hidden = !session;
    button.hidden = !!session || busy || !button.childElementCount;
    if (!session) balance.textContent = '';
    mode.textContent = !android ? 'Neste dispositivo, o uso da versão web é ilimitado durante os testes.'
      : !free ? 'APK Pro · Para exportar, entre com uma conta Pro e mantenha a conexão com a internet.'
      : session ? 'APK Free · A exportação usa a licença e o saldo da conta. É preciso estar online.'
      : 'APK Free · Entre com Google e conecte-se à internet para exportar fotos.';
  }

  function schedule() {
    clearTimeout(timer);
    if (!session) return;
    const remaining = session.expires - Date.now();
    if (remaining <= 0) return void leave(true);
    timer = setTimeout(schedule, Math.min(remaining, 86400000));
  }

  async function leave(expired = false) {
    const run = ++generation;
    clearTimeout(timer);
    releases.reset();dirty=false;
    invalidateStatus(session);
    session = null;
    accountId=null;
    transient = false;
    busy = true;
    button.replaceChildren();
    if (!android) {
      login.textContent = 'Conectar conta Google';
      login.classList.remove('account-retry');
    }
    render('Encerrando sessão…');
    let note = expired ? 'Sessão expirada. Entre novamente.' : 'Você saiu neste dispositivo.';
    try {
      await clearSession();
      channel?.postMessage('changed');
    } catch {
      note = 'Não foi possível apagar a sessão salva. Limpe os dados do aplicativo ou site antes de compartilhar este dispositivo.';
    }
    if (android) {
      try { await signOutAndroid(); } catch { note += ' O seletor Google pode lembrar a última conta.'; }
    } else window.google?.accounts?.id?.disableAutoSelect?.();
    if (run !== generation) return;
    busy = false;
    render(note);
  }

  async function sync(silent=false,fresh=false) {
    if (!session || playing || deleting) return;
    if (busy && fresh)dirty=true;
    if (busy) return 'retry';
    const run = generation;
    busy = true;
    lastAttempt=Date.now();
    if(silent===true) {
      remove.disabled=refresh.disabled=true;
    } else {
      balance.textContent = '';
      render('Consultando a conta…');
    }
    try {
      const current=session;
      const operationId=pendingReward();
      const options={fresh:fresh || !android || dirty || releases.pending,operationId};
      dirty=false;
      let result = await (android && free ? syncQuota(session,options) : getStatus(session,options));
      if(run===generation && operationId && result.creditedDate)rememberReward(null);
      if(enabled && copyPlugin && run===generation){
        const valid=()=>run===generation && session===current && current.expires>Date.now();
        result=await reconcileCopies(result,current,copyPlugin,valid);
        if(run!==generation)return;
        if(!valid()){busy=false;return leave(true);}
        releases.track(!!result.pendingReleases);
      }
      if (run !== generation) return;
      lastSync = Date.now();
      observeStatus(result);
      showBalance(balance, result);
      busy = false;
      render();
      if(dirty && !document.hidden)void sync(true,true);
    } catch (error) {
      if (run !== generation) return;
      recoveryIssue?.([401,404].includes(error.status)?'login':'unavailable');
      if ([401, 404].includes(error.status)) return leave(true);
      busy = false;
      render((silent===true && balance.textContent?'Saldo exibido pode estar desatualizado. ':'') +
        explain(error,error.code==='UPDATE_API'?error.message:'Saldo indisponível. Toque em Atualizar.'));
      if (['OFFLINE','NETWORK_ERROR','TIMEOUT'].includes(error.code)) return 'retry';
    }
  }

  async function connect(token) {
    if (session || busy) return;
    const run = ++generation;
    busy = true;
    render('Entrando…');
    try {
      const credential = android ? (await signInAndroid()).idToken : token;
      if (run !== generation) return;
      const next = await exchange(credential);
      if (run !== generation) return;
      transient = false;
      try { await saveSession(next); channel?.postMessage('changed'); }
      catch { transient = true; }
      if (run !== generation) return;
      session = next;
      button.replaceChildren();
      busy = false;
      schedule();
      await sync();
    } catch (error) {
      if (run !== generation) return;
      busy = false;
      render(error.code === 'CANCELLED' ? 'Login cancelado.' : error.status === 401 ?
        'O Google não confirmou o login. Entre novamente.' : 'Não foi possível entrar. Confira a conexão e tente novamente.');
    }
  }

  async function restore() {
    invalidateStatus(session);
    releases.reset();dirty=false;
    const run = ++generation;
    clearTimeout(timer);
    session = null;
    accountId=null;
    transient = false;
    busy = true;
    render('Verificando sessão…');
    try {
      const saved = await readSession();
      if (run !== generation) return;
      session = saved;
      busy = false;
      if (!session || !(session.expires > Date.now())) recoveryIssue?.('login');
      if (!session) return render();
      if (!(session.expires > Date.now())) return leave(true);
      schedule();
      await sync();
    } catch {
      if (run !== generation) return;
      busy = false;
      recoveryIssue?.('login');
      render('Não foi possível recuperar a sessão salva.');
    }
  }

  login.onclick = async () => {
    if (android) return connect();
    const run = generation;
    busy = true;
    render('Carregando o botão do Google…');
    let note = '';
    try { await showGoogleButton(button, connect); }
    catch { note = 'Google indisponível. Confira sua conexão e tente novamente.'; }
    if (run !== generation) return;
    busy = false;
    render(note);
    if (!note) {
      button.hidden = false;
      login.textContent = 'Recarregar botão do Google';
      login.classList.add('account-retry');
    }
  };
  remove.onclick=async()=>{
    if(!session || busy || deleting || playing) return;
    const current=session, run=generation;
    function cancelled() {
      if (run!==generation || session!==current) return;
      busy=false;
      render();
      toast('Exclusão cancelada. Sua conta foi mantida.', 'info');
    }
    deleting=true;
    render('Aguardando confirmação…');
    try {
      const yes=await confirmDialog({
        title:'Excluir minha conta do PhotoKairos?',destructive:true,okLabel:'Excluir minha conta',
        text:current.email+'\n\nVocê perderá a licença vinculada, o saldo e o histórico de uso e recompensas '+
          (demo?'do ambiente de teste. A conta de produção será mantida.':'do ambiente de produção.')+
          '\n\nSua conta Google, fotos e arquivos ZIP serão preservados.',
        callouts:[{tone:'warning',title:'Exclusão permanente',text:'Não é possível desfazer. Se entrar novamente, será criada uma conta Free.'}]
      });
      if(session!==current || run!==generation) return;
      if(!yes) return cancelled();
      busy=true;
      const valid=()=>session===current && generation===run;
      const deleted=await runDeletion({android,session:current,ask:confirmDialog,valid,
        status:note=>{ if(valid()) render(note); }});
      if(!deleted) return cancelled();
      if(session!==current || run!==generation) return;
      if(enabled && accountId)rememberReward(null);
      if(enabled && copyPlugin && accountId){
        try {await copyPlugin.releases({account:accountId,deleted:true});} catch {}
      }
      try { await onAccountRemoved?.(accountId); } catch {}
      try { clearAccountUsage(accountId); } catch {}
      deleting=false;
      await leave(false);
      await confirmDialog({title:'Conta excluída',text:'Os dados desta conta foram excluídos do PhotoKairos. Sua conta Google e suas fotos foram preservadas.',
        informational:true,okLabel:'Entendi',tone:'success'});
    } catch(error) {
      if(run!==generation) return;
      busy=false;
      if(error.code==='CANCELLED') return cancelled();
      const note=deletionError(error);
      if(error.status===401) await leave(true);
      else render(note);
      await confirmDialog({title:'Exclusão não confirmada',text:note,
        informational:true,okLabel:'Entendi',tone:'error'});
    } finally {
      deleting=false;
      login.disabled=refresh.disabled=remove.disabled=busy || playing;
      logout.disabled=privacy.disabled=add.disabled=playing;
    }
  };
  logout.onclick = () => leave();
  refresh.onclick = ()=>{releases.reset();return sync(false,true);};
  if (channel) channel.onmessage = restore;
  installResume({win:window,doc:document,refresh:()=>{
    if(releases.pending){releases.reconnect();return;}
    if(recoveryWaiting?.())return;
    return sync(true,true);
  },
    android,available:()=>!!session && !deleting && !playing,lastAttempt:()=>lastAttempt});
  function resume() {
    if (!recoveryWaiting?.() && session && !releases.pending && !document.hidden && (Date.now() >= session.expires || Date.now() - lastSync > 60000)) sync();
  }
  if(android) document.addEventListener('visibilitychange',resume);
  new MutationObserver(() => {
    if (!el('homeSection').hidden && session && !releases.pending && (android || Date.now()-lastAttempt>=10000)) sync(true);
  }).observe(el('homeSection'), { attributes: true, attributeFilter: ['hidden'] });
  const ready = restore();
  return {
    sync, earn,
    afterCopies(cancelled){
      if(cancelled && enabled && copyPlugin){
        releases.track(true);
      }
      invalidateStatus(session);
      return sync(false,true);
    },
    async copyAccess(){
      await ready;
      if(!android || !session || !accountId || session.expires<=Date.now())return null;
      return {account:accountId,token:session.token};
    },
    get showsVideo() { return enabled && !!session && eligible; },
    get canEarn() { return enabled && !!session && eligible; },
    get playing() { return playing; },
    async preview(fresh=false) {
      await ready;
      const current = session;
      if (!current) return null;
      const result = await getStatus(current,{fresh:fresh || !android || releases.pending});
      if (current === session) observeStatus(result);
      return current === session ? result : null;
    },
    async authorizePro() {
      await ready;
      if (!session) throw new Error('Entre com sua conta Pro em Início → Minha conta.');
      const run = generation;
      const current = session;
      let status;
      try {
        status = await getStatus(current,{fresh:true});
      } catch (error) {
        if (error.status === 401 && run === generation && session === current) {
          await leave(true);
          throw new Error('Sessão expirada. Entre novamente em Minha conta.');
        }
        throw new Error(explain(error,'Não foi possível confirmar a licença Pro. Verifique a conexão e tente novamente.'));
      }
      if (run !== generation || session !== current || !(current.expires > Date.now())) {
        throw new Error('A sessão mudou. Confira Minha conta antes de exportar.');
      }
      showBalance(balance, status);
      if (status.edition !== 'pro' || status.unlimited !== true) {
        throw new Error('Esta ação exige uma conta Pro. Para exportar com créditos, use o APK Free.');
      }
    },
    async authorize() {
      await ready;
      if (!session) throw new Error('Entre com Google em Início → Minha conta para exportar.');
      const run = generation;
      const current = session;
      try {
        const status = await syncQuota(current,{fresh:true});
        if (run !== generation) throw new Error();
        observeStatus(status);
        return exportQuota(current, status, () => run === generation && session === current);
      } catch (error) {
        if (error.status === 401 && run === generation) {
          await leave(true);
          throw new Error('Sessão expirada. Entre novamente em Minha conta.');
        }
        throw new Error(explain(error,'Não foi possível consultar o saldo. Verifique a conexão e atualize Minha conta.'));
      }
    }
  };
}
