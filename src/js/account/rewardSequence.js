// Um lote usa o saldo efetivo do servidor. Sem lote, o Início oferece um único vídeo.
export function adsNeeded(count, available, bonus) {
  return Math.ceil(Math.max(0, count - available) / bonus);
}

export const expiryMessage = 'Os créditos não utilizados expiram à meia-noite (horário de Brasília) e não são cumulativos de um dia para o outro.';

export async function rewardSequence({ begin,  count = 0, pending = false, bonus, status, valid, ask, watch, claim, notify }) {
  let completed = 0, confirmed=null;
  const photos = count === 1 ? '1 foto' : count + ' fotos';
  const target = photos + (pending ? (count === 1 ? ' pendente' : ' pendentes') : ' no lote');
  const credits = n => n === 1 ? '1 crédito' : n + ' créditos';
  while (valid()) {
    const current = confirmed ?? await status();
    confirmed=null;
    if (!valid() || current.unlimited) return false;
    const balance = current.remainingPhotos;
    const left = adsNeeded(count, balance, bonus);
    if (count && !left) {
      const process = await ask({
        title: 'Créditos suficientes!', tone:'success',
        text: (completed ? 'Recompensa recebida.\n\n' : '') +
          'Você tem ' + credits(balance) + ' para ' + target + '.\nSaldo previsto após salvar tudo: ' + credits(balance - count) + '.',
        okLabel: pending ? 'Processar fotos pendentes' : 'Processar lote',
        cancelLabel: 'Voltar'
      });
      return process && valid();
    }
    const amount = left === 1 ? '1 anúncio' : left + ' anúncios';
    const warning = current.rewardCount >= (current.rewardWarningAt ?? current.rewardDailyCap);
    const summary = count ? '\n\n' + target + ' · Saldo de ' + credits(balance) +
      '. Para concluir o lote, ' + (left === 1 ? 'falta ' : 'faltam ') + amount + '.' : '';
    const receiptText = completed ? 'Anúncio ' + completed + ' de ' + (completed + left) + '.\n\n' : '';
    const prompt = {
      title: warning ? 'Seus créditos expiram hoje' : completed ? 'Recompensa recebida!' : 'Ganhar mais 10 fotos hoje',
      tone: warning ? 'warning' : completed ? 'success' : 'info',
      text: receiptText + (warning ? 'Deseja assistir a mais um vídeo para ganhar +' + bonus + ' fotos hoje?' :
        'Assista a um vídeo curto até o final para liberar +' + bonus + ' fotos no seu saldo de hoje.') + summary,
      callouts:[{tone:'warning',title:'Validade dos créditos',text:expiryMessage}],
      okLabel: completed ? 'Próximo anúncio' : 'Assistir ao anúncio', cancelLabel: 'Agora não'
    };
    if (!await ask(prompt) || !valid()) return false;
    const id = begin ? await begin() : crypto.randomUUID();
    if (!valid()) return false;
    if (!valid()) return false;
    const result = await watch(begin ? id : undefined);
    if (!valid()) return false;
    if (!result.rewarded) {
      notify(result.diagnostic?.stage === 'reward-validation' ? 'Vídeo encerrado antes do fim. Nenhuma recompensa foi creditada.' :
        'Anúncio indisponível. Verifique a conexão e tente novamente.', 'warn');
      return false;
    }
    const receipt = await claim(id, current.quotaDate, current);
    if (receipt?.creditedDate && receipt.creditedDate !== receipt.quotaDate) {
      notify('O vídeo foi creditado no dia anterior e os créditos já expiraram.', 'warn');
      return false;
    }
    if (!valid()) return false;
    if(Number.isSafeInteger(receipt?.remainingPhotos) && Number.isSafeInteger(receipt?.rewardCount)
      && receipt.quotaDate && receipt.unlimited===false)confirmed=receipt;
    completed++;
    if (!count) {
      if(!confirmed)await status();
      if (valid()) notify(credits(bonus) + (begin ? ' confirmados pelo servidor.' : ' adicionados ao saldo de teste.'), 'success', 2600);
      return false;
    }
  }
  return false;
}
