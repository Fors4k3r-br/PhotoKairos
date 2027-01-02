export const pendingText='Sincronização pendente. Toque em Atualizar.';
export function releaseWatch({available,poll,notify,now=Date.now,set=setTimeout,clear=clearTimeout}){
  let active=false, attempts=0, ended=null, timer=null, running=false, epoch=0;
  function reset(){
    clear(timer);
    timer=null;attempts=0;ended=null;running=false;active=false;epoch++;
  }
  function schedule(immediate=false){
    if(timer!==null || running || !active || ended!==null || !available())return;
    const cycle=epoch;
    timer=set(async()=>{
      timer=null;
      if(!available() || cycle!==epoch)return;
      running=true;
      try {await poll();}
      finally {
        if(epoch===cycle){
          running=false;
          if(++attempts>=20){ended=now();notify(pendingText);}
          else schedule();
        }
      }
    },immediate?0:[5000,10000,20000][attempts]??60000);
  }
  return {
    reset,
    get pending(){return active;},
    get exhausted(){return ended!==null;},
    track(pending){
      if(!pending){reset();return;}
      active=true;schedule();
    },
    focus(){
      if(!active)return;
      if(ended!==null && now()-ended>60000){reset();active=true;}
      schedule();
    },
    reconnect(){
      if(!active || ended!==null)return;
      clear(timer);timer=null;schedule(true);
    }
  };
}
