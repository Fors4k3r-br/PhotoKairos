/** Remove valores potencialmente identificáveis de localização GPS do relatório. */
const SENSITIVE_LOCATION_KEY = /^(?:(?:gps)?(?:latitude|longitude|coordinates?|altitude)(?:ref)?|gps(?:lat|lon|coord|alt|position).*|lat|lon)$/i;

export function sanitizeDiagnosticData(value) {
  if (Array.isArray(value)) return value.map(sanitizeDiagnosticData);
  if (!value || typeof value !== 'object') return value;
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
    if (SENSITIVE_LOCATION_KEY.test(normalizedKey)) continue;
    clean[key] = sanitizeDiagnosticData(entry);
  }
  return clean;
}

export function makeDiagnosticPhotoPath(filename, itemId = '') {
  const base = String(filename || 'foto').split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  const suffix = String(itemId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 12);
  return `fotos_originais/${suffix ? `${suffix}_` : ''}${base || 'foto'}`;
}

/** Agrupa todas as ocorrências de erro/aviso por foto, para anexar cada foto distinta apenas uma vez. */
export function buildDiagnosticAttachmentRequests(records = [], classifySeverity = () => 'info') {
  const byItem = new Map();
  records.forEach((record, index) => {
    const itemId = record?.itemId || record?.id || null;
    if (!itemId || !['error', 'attention'].includes(classifySeverity(record))) return;
    if (!byItem.has(itemId)) byItem.set(itemId, { itemId, occurrences: [] });
    byItem.get(itemId).occurrences.push({
      occurrence: index + 1,
      severity: classifySeverity(record),
      module: record.module || null,
      stage: record.stage || null
    });
  });
  return [...byItem.values()];
}

export function authorizedPhotos(choice, requests) {
  return choice === 'attach' ? [...new Map(requests.map(r=>[r.itemId,r])).values()] : [];
}

export function consentPrompt(records,requests) {
  const events = requests.flatMap(r=>r.occurrences.map(o=>records[o.occurrence-1]));
  const gps = events.some(r=> /gps|location|redact/i.test([r.module,r.stage,r.reason,r.code].join(' ')) ||
    [r.gpsStatus,r.originalGpsStatus,r.status].some(s=>['redacted','incomplete','not_read'].includes(s)) ||
    ['error','failed'].includes(r.gpsStatus));
  const count=(n,one,many)=>n+' '+(n===1?one:many);
  const summary='Encontramos '+count(events.length,'ocorrência','ocorrências')+' em '+count(requests.length,'foto','fotos')+'.';
  const callouts=[{tone:'privacy',title:'Atenção à privacidade',
    text:'As fotos originais podem conter localização GPS, data e horário. Elas serão incluídas sem alterações. Só envie o ZIP se concordar em compartilhar esses dados.'}];
  if(gps) callouts.push({tone:'info',title:'Problema de localização',
    text:'Para investigar este problema, precisamos da foto original com os dados de localização disponíveis.'});
  return {
    title:'Incluir as fotos no diagnóstico?',tone:'info',
    text:summary+'\n\nO diagnóstico fica no seu aparelho. Você decide se quer compartilhá-lo.'+
      '\n\nIncluir as fotos no ZIP pode ajudar na investigação. Cada foto será anexada apenas uma vez.',
    callouts, cancelLabel:'Não incluir fotos',okLabel:'Concordo e anexar fotos'
  };
}
