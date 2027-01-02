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

export function monitorRecovery({plugin,win,view,canShow,now=Date.now,openedAt=Math.round(performance.timeOrigin)}) {
  const events=[];
  let pending=false, validated=false, dismissed=false, shown=false, disposed=false;
  let issue='',offline=win.navigator.onLine===false, requestedAt=0;
  const startedOffline=offline;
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
      issue==='unavailable'?'A validação ainda não foi concluída. Confira a internet e toque em Atualizar em Minha conta.':
      'Aguardando validação da conta…';
    if(view.show(message)&&!shown){shown=true;mark('noticeShown');}
  }
  function change(){
    offline=win.navigator.onLine===false;
    if(issue!=='login')issue='';
    mark(offline?'offline':'online');
    render();
  }
  function detach(){
    win.removeEventListener('online',change);
    win.removeEventListener('offline',change);
    view.close();
  }
  function reset(){disposed=true;pending=false;detach();}
  view.onDismiss(()=>{
    if(!validated&&!disposed&&!dismissed){dismissed=true;mark('noticeDismissed');}
  });
  win.addEventListener('online',change);
  win.addEventListener('offline',change);
  async function probe(){
    try {
      const result=await plugin.hasPending();
      if(disposed||validated)return;
      if(result?.pending!==true){reset();return;}
      pending=true;
      mark('detected');
      render();
    }catch{reset();}
  }
  void probe();
  return {
    reset,
    issue(reason){
      if(disposed||validated)return;
      issue=reason;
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
      disposed=true;
      return {openedAt,events,noticeShown:shown,startedOffline,
        recoveryMs:running?running.at-openedAt:null};
    }
  };
}
