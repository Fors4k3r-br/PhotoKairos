// Agrupa foco + visibilidade. Se a aba voltar antes dos 10 s, atualizar ao fim
// do intervalo também evita perder uma recompensa confirmada muito rapidamente.
export function installResume({win,doc,refresh,lastAttempt,available,now=Date.now}) {
  let timer;
  const queue = event => {
    win.clearTimeout(timer);
    if(doc.hidden || !available()) return;
    const delay = event.type==='online' ? 300 : Math.max(300,10000-(now()-lastAttempt()));
    timer=win.setTimeout(()=>{
      if(!doc.hidden && available()) refresh();
    },delay);
  };
  doc.addEventListener('visibilitychange',queue);
  win.addEventListener('focus',queue);
  win.addEventListener('online',queue);
}
