// Somente nós de texto, inclusive para nomes vindos de arquivos ou de grupos.
const quantities=/(\b\d+(?:[.,]\d+)?(?: de \d+)? (?:fotos?|arquivos?|originais|original|grupos?|ocorrências?|erros?|avisos?|créditos?|vídeos?|anúncios?|cópias?|MB|GB)\b|meia-noite)/gi;
export function emphasize(node,text) {
  node.replaceChildren();
  String(text).split(quantities).forEach((part,index)=>{
    if(index%2===0) node.append(part);
    else {
      const strong=document.createElement('strong');
      strong.textContent=part;
      node.append(strong);
    }
  });
}
export function messageBody(node,text,callouts=[]) {
  node.replaceChildren();
  for(const part of text.split(/\n+/).filter(Boolean)){
    const p=document.createElement('p');
    emphasize(p,part);
    node.append(p);
  }
  for(const {tone,title,text:detail} of callouts){
    const section=document.createElement('aside');
    section.className='message-note';
    section.dataset.tone=tone;
    const label=document.createElement('strong');
    label.textContent=title;
    const p=document.createElement('p');
    emphasize(p,detail);
    section.append(label,p);
    node.append(section);
  }
}

export function fitsButtons(available,widths,gap) {
  return widths.length<2 || Math.max(...widths)*widths.length+gap*(widths.length-1)<=available;
}
export function layoutActions(row) {
  if(!row || !row.clientWidth) return;
  const buttons=[...row.children].filter(b=>!b.hidden && b.matches('button'));
  if(!buttons.length) return;
  // Mede o rótulo e o preenchimento na fonte efetiva, mesmo quando já há quebra.
  row.classList.add('measure-buttons');
  const widths=buttons.map(b=>Math.ceil(b.offsetWidth));
  const gap=parseFloat(getComputedStyle(row).columnGap)||0;
  row.classList.remove('measure-buttons');
  row.style.setProperty('--action-count',fitsButtons(row.clientWidth,widths,gap)?buttons.length:1);
}
export function installMessageLayout(mobile) {
  document.documentElement.classList.toggle('mobile-messages',mobile);
  const resize=new ResizeObserver(entries=>entries.forEach(e=>layoutActions(e.target)));
  for(const dialog of document.querySelectorAll('dialog.dialog')){
    const form=dialog.querySelector('form');
    const footer=form.lastElementChild;
    const heading=form.querySelector('h3');
    dialog.setAttribute('aria-labelledby',heading.id ||= dialog.id+'Heading');
    const body=document.createElement('div');
    body.className='dialog-body';
    for(const child of [...form.children]) if(child!==heading && child!==footer) body.append(child);
    form.insertBefore(body,footer);
    footer.classList.add('dialog-actions');
    new MutationObserver(()=>{
      if(dialog.open){body.scrollTop=0;layoutActions(footer);}
    }).observe(dialog,{attributes:true,attributeFilter:['open']});
    if(mobile) resize.observe(footer);
  }
  if(mobile) {
    const refresh=()=>document.querySelectorAll('dialog[open] .dialog-actions').forEach(layoutActions);
    document.fonts?.addEventListener('loadingdone',refresh);
    window.addEventListener('resize',refresh);
  }
}
