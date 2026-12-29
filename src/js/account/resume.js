// Só a leitura de saldo pode ser repetida após falha de rede.
export function installResume({win,doc,refresh,lastAttempt,available,now=Date.now,android=false}) {
  let timer, generation=0, restoring=false;
  const queue = event => {
    if (event.type==='offline') {
      generation++;
      win.clearTimeout(timer);
      restoring=false;
      return;
    }
    if (event.type==='online') restoring=true;
    if (android && !restoring) return;
    win.clearTimeout(timer);
    const run=++generation;
    if (doc.hidden || !available()) return;
    const delays=[500,1200,2500];
    async function update() {
      if (run!==generation || doc.hidden || !available()) return;
      const result=await refresh();
      if (run!==generation) return;
      if (restoring && result==='retry' && delays.length) timer=win.setTimeout(update,delays.shift());
      else restoring=false;
    }
    timer=win.setTimeout(update,restoring ? 100 : Math.max(300,10000-(now()-lastAttempt())));
  };
  doc.addEventListener('visibilitychange',queue);
  win.addEventListener('focus',queue);
  win.addEventListener('online',queue);
  win.addEventListener('offline',queue);
}
