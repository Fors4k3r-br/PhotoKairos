import { registerPlugin } from '@capacitor/core';
import { classifyResults } from '../exportResults.js';

const native = registerPlugin('PhotoKairosCopies');

export function summary(rows, cancelled, incomplete, elapsed) {
  const groups = classifyResults(rows);
  const saved = groups.saved.length;
  const pending = groups.pending.length;
  const errors = groups.error.length;
  const interrupted = incomplete || groups.interrupted.length > 0;
  const title = cancelled ? 'Processamento cancelado' : interrupted ? 'Processamento interrompido' :
    errors ? 'Processamento com erros' : pending ? 'Processamento parcial' : 'Processamento concluído';
  const text = [saved === 1 ? '1 foto salva' : saved + ' fotos salvas'];
  if (pending) text.push(pending === 1 ? '1 pendente por falta de créditos' : pending + ' pendentes por falta de créditos');
  if (errors) text.push(errors === 1 ? '1 erro' : errors + ' erros');
  if (interrupted) text.push('Abra o aplicativo para conferir o resultado');
  text.push('Tempo total: ' + elapsed);
  return {title, text:text.join(' · ')};
}

// A atividade conserva as fotos e o motor EXIF. O serviço autoriza um item por vez.
// Não transmitir URIs, credenciais, bytes ou metadados para a notificação.
export async function beginCopies({cancel, warn, plugin=native}) {
  const id = crypto.randomUUID();
  let listener, active = true;
  try {
    listener = await plugin.addListener('cancel', event => {
      if (active && event.id === id) cancel();
    });
    const {visible} = await plugin.start({id});
    if (!visible) warn('Notificações desativadas. Acompanhe o progresso no aplicativo.');
  } catch {
    active = false;
    await listener?.remove().catch(()=>{});
    warn('Segundo plano indisponível. Mantenha o PhotoKairos aberto até concluir.');
    return null;
  }
  let last = -Infinity;
  return {
    async advance(index,total) {
      try {
        const {allowed} = await plugin.advance({id,index,total});
        return allowed;
      } catch { return false; }
    },
    paint(snapshot) {
      const now = performance.now();
      if (!active || (now-last < 300 && snapshot.percent !== 100)) return;
      last = now;
      void plugin.progress({id,...snapshot}).catch(()=>{});
    },
    async finish(result) {
      if (!active) return;
      active = false;
      try { await plugin.finish({id,...result}); }
      catch { warn('Confira o resultado no aplicativo. A notificação pode estar desatualizada.'); }
      finally { await listener.remove().catch(()=>{}); }
    }
  };
}
