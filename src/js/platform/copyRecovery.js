// O aviso usa apenas o sinal booleano do armazenamento local. A identificação da
// conta, a leitura do lote e o início do serviço continuam no fluxo autenticado.
export function recoveryDialog(doc) {
  const dialog=doc.querySelector('#confirmDialog').cloneNode(true);
  dialog.id='copyRecoveryDialog';
  for(const el of dialog.querySelectorAll('[id]'))el.removeAttribute('id');
  dialog.dataset.tone='warning';
  dialog.querySelector('h3').textContent='Processamento interrompido';
  dialog.querySelector('[value="cancel"]').remove();
  const button=dialog.querySelector('button');
  button.className='btn primary';
  button.textContent='Voltar ao início';
  const body=dialog.querySelector('.message-body');
  const description=doc.createElement('p'),status=doc.createElement('p');
  description.textContent='Existe um lote de fotos aguardando recuperação.';
  status.setAttribute('role','status');
  body.replaceChildren(description,status);
  doc.body.append(dialog);
  return {
    show(message){
      status.textContent=message;
      if(!dialog.open && !doc.querySelector('dialog[open]'))dialog.showModal();
      return dialog.open;
    },
    close(){if(dialog.open)dialog.close();},
    onDismiss(fn){dialog.addEventListener('close',fn);}
  };
}

export function monitorRecovery({plugin,win,view,canShow,retry,now=Date.now,openedAt=Math.round(performance.timeOrigin)}) {
  const events=[];
  let pending=false, validated=false, dismissed=false, shown=false, disposed=false;
  let issue='',offline=win.navigator.onLine===false, requestedAt=0;
  const startedOffline=offline;
  const delays=[250,1000,2500,5000,10000,20000];
  let timer=null,step=0,inFlight=false;
  const waiting=()=>!!retry&&pending&&!disposed&&!validated&&issue!=='login';
  function stopTimer(){
    if(timer!==null)win.clearTimeout(timer);
    timer=null;
  }
  function schedule(){
    if(!waiting()||offline||inFlight||timer!==null||step>=delays.length)return;
    timer=win.setTimeout(async()=>{
      timer=null;
      if(!waiting()||offline||win.document?.hidden)return;
      inFlight=true;
      step++;
      mark('validationRetry');
      try{await retry();}catch{issue='unavailable';}
      finally{
        inFlight=false;
        if(waiting()){
          if(step===delays.length){issue='unavailable';mark('validationDeferred');}
          schedule();
          render();
        }
      }
    },delays[step]);
  }
  function wake(){
    if(!waiting()||win.document?.hidden)return;
    if(offline!==(win.navigator.onLine===false))change();
    else schedule();
  }
  function mark(event,at=now()){
    if(events.length>=48)events.splice(1,1);
    events.push({event,at,offsetMs:Math.max(0,at-openedAt)});
  }
  mark('opened',openedAt);
  mark(offline?'offline':'online');
  function render(){
    if(!pending||validated||dismissed||disposed||!canShow())return;
    if(!offline&&!issue&&!shown)return;
    const message=issue==='login'?'Entre com a conta que iniciou o lote para continuar.':
      offline?'Aguardando conexão com a internet. O processamento será retomado automaticamente após a validação da conta.':
      issue==='unavailable'&&retry&&step<delays.length?'Validando a conta. Uma nova tentativa será feita automaticamente.':
      issue==='unavailable'?'A validação ainda não foi concluída. Confira a internet e toque em Atualizar em Minha conta.':
      'Aguardando validação da conta…';
    if(view.show(message)&&!shown){shown=true;mark('noticeShown');}
  }
  function change(){
    stopTimer();
    step=0;
    offline=win.navigator.onLine===false;
    schedule();
    if(issue!=='login')issue='';
    mark(offline?'offline':'online');
    render();
  }
  function detach(){
    stopTimer();
    win.removeEventListener('focus',wake);
    win.document?.removeEventListener('visibilitychange',wake);
    win.removeEventListener('online',change);
    win.removeEventListener('offline',change);
    view.close();
  }
  function reset(){disposed=true;pending=false;detach();}
  view.onDismiss(()=>{
    if(!validated&&!disposed&&!dismissed){dismissed=true;mark('noticeDismissed');}
  });
  win.addEventListener('focus',wake);
  win.document?.addEventListener('visibilitychange',wake);
  win.addEventListener('online',change);
  win.addEventListener('offline',change);
  async function probe(){
    try {
      const result=await plugin.hasPending();
      if(disposed||validated)return;
      if(result?.pending!==true){reset();return;}
      pending=true;
      mark('detected');
      schedule();
      render();
    }catch{reset();}
  }
  void probe();
  return {
    reset,
    get waiting(){return waiting()&&step<delays.length;},
    issue(reason){
      if(disposed||validated)return;
      issue=reason;
      if(reason==='login')stopTimer();
      else schedule();
      mark(reason==='login'?'loginRequired':'accountUnavailable');
      render();
    },
    ready(){
      if(disposed||validated)return;
      validated=true;
      mark('accountValidated');
      detach();
    },
    starting(){
      if(disposed||requestedAt)return;
      pending=true;
      requestedAt=now();
      mark('resumeRequested',requestedAt);
    },
    result(job){
      if(!pending||!requestedAt||disposed)return;
      const running=job.events?.find(e=>e.state==='running'&&e.at>=requestedAt);
      if(running)mark('resumed',running.at);
      else mark('resumeUnconfirmed');
      requestedAt=0;
      return {openedAt,events:events.slice(),noticeShown:shown,startedOffline,
        recoveryMs:running?running.at-openedAt:null};
    }
  };
}
