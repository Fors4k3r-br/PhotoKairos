import { deleteAccount, explain } from './api.js';
import { signInAndroid, showGoogleButton } from './google.js';

// A prova Google adicional só existe em memória durante esta solicitação.
export async function removeWithProof({session, valid, send=deleteAccount, proof, confirm, progress}) {
  try {
    await send(session);
  } catch (error) {
    if (error.code !== 'RECENT_LOGIN' || !valid()) throw error;
    const token = await proof();
    if (!token || !valid() || !await confirm() || !valid()) return false;
    progress();
    await send(session,token);
  }
  return true;
}

export async function runDeletion({android,session,valid,ask,status}) {
  const dialog=document.getElementById('accountOperation');
  const close=dialog.querySelector('[data-close]');
  const google=document.getElementById('operationGoogle');
  function display(title,text,cancellable=false) {
    status(title);
    document.getElementById('operationTitle').textContent=title;
    document.getElementById('operationText').textContent=text;
    close.hidden=!cancellable;
    google.replaceChildren();
    if (!dialog.open) dialog.showModal();
  }
  dialog.oncancel=e=>{ if (close.hidden) e.preventDefault(); };
  close.onclick=()=>dialog.close();
  const progress=()=>display('Excluindo sua conta…','Aguarde a confirmação do servidor.');
  const proof=async()=>{
    display('Confirmando sua identidade…','Escolha '+session.email+' no Google para continuar.',!android);
    if (android) return (await signInAndroid()).idToken;
    return new Promise((resolve,reject)=>{
      let active=true;
      dialog.onclose=()=>{active=false;resolve(null);};
      showGoogleButton(google,token=>{
        if (active && dialog.open) { active=false; resolve(token); }
      }).catch(reject);
    });
  };
  const confirm=()=>{
    dialog.close();
    status('Aguardando confirmação…');
    return ask({title:'Confirmar exclusão definitiva?',text:'Excluir a conta '+session.email+' e seus dados do PhotoKairos? Esta ação não pode ser desfeita.',
      destructive:true,okLabel:'Excluir minha conta'});
  };
  try {
    display('Verificando solicitação…','Aguarde a resposta do servidor.');
    return await removeWithProof({session,valid,proof,confirm,progress});
  } finally {
    dialog.onclose=null;
    if (dialog.open) dialog.close();
    google.replaceChildren();
  }
}

export function deletionError(error) {
  if (error.status===401) return 'Sua sessão expirou. Entre novamente e confira a conta.';
  return explain(error,'Não foi possível confirmar a exclusão. Confira o status da conta antes de tentar novamente.');
}
