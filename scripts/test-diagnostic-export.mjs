import assert from 'node:assert/strict';
import { makeDiagnosticPhotoPath, sanitizeDiagnosticData, buildDiagnosticAttachmentRequests } from '../src/js/diagnostics/diagnosticExport.js';
import { classifyDiagnosticSeverity } from '../src/js/diagnostics/diagnosticCore.js';

const input = {
  stage: 'gps-read-complete',
  gpsStatus: 'redacted',
  hasLatitude: true,
  GPSLatitude: [22, 43, 0],
  GPSLatitudeRef: 'S',
  gpsLongitude: [45, 34, 0],
  altitude: 1600,
  nested: { latitude: 22.7, longitude: -45.5, safe: 'preserved' }
};
const safe = sanitizeDiagnosticData(input);
assert.equal(safe.gpsStatus, 'redacted');
assert.equal(safe.hasLatitude, true);
assert.equal('GPSLatitude' in safe, false);
assert.equal('GPSLatitudeRef' in safe, false);
assert.equal('gpsLongitude' in safe, false);
assert.equal('altitude' in safe, false);
assert.deepEqual(safe.nested, { safe: 'preserved' });
assert.equal(makeDiagnosticPhotoPath('../../foto original.jpg', 'abc-123'), 'fotos_originais/abc-123_foto original.jpg');
assert.equal(makeDiagnosticPhotoPath('C:\\private\\foto.jpg', 'x/y'), 'fotos_originais/xy_foto.jpg');
const repeatedPhotoRequests = buildDiagnosticAttachmentRequests([
  { itemId: 'foto-1', severity: 'error', module: 'file-access', stage: 'staging-failure' },
  { itemId: 'foto-1', severity: 'attention', module: 'metadata.gps', stage: 'gps-incomplete' },
  { itemId: 'foto-2', severity: 'info', module: 'file-access' }
], classifyDiagnosticSeverity);
assert.equal(repeatedPhotoRequests.length, 1, 'deve gerar apenas uma solicitação por foto distinta');
assert.equal(repeatedPhotoRequests[0].itemId, 'foto-1');
assert.equal(repeatedPhotoRequests[0].occurrences.length, 2, 'todas as ocorrências devem permanecer relacionadas à foto');
assert.deepEqual(repeatedPhotoRequests[0].occurrences.map(entry => entry.occurrence), [1, 2]);
console.log('OK: sanitização GPS, caminhos seguros e um único anexo por foto, preservando todas as ocorrências no manifesto.');

const { createZipBlob } = await import('../src/js/zip.js');
const archive = await createZipBlob([
  { path: 'PhotoKairos_diagnostico.json', file: new Blob(['{}'], { type: 'application/json' }) },
  { path: makeDiagnosticPhotoPath('teste.jpg', 'id-123'), file: new Blob(['JPEG'], { type: 'image/jpeg' }) }
]);
const archiveBytes = new Uint8Array(await archive.arrayBuffer());
assert.deepEqual([...archiveBytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'A exportação ZIP deve começar com um cabeçalho ZIP válido.');
const archiveText = new TextDecoder().decode(archiveBytes);
assert.match(archiveText, /PhotoKairos_diagnostico\.json/);
assert.match(archiveText, /fotos_originais\/id-123_teste\.jpg/);
console.log('OK: geração de ZIP com JSON e arquivo original, preservando o conteúdo binário.');

const {consentPrompt,authorizedPhotos}=await import('../src/js/diagnostics/diagnosticExport.js');
const events=[{itemId:'x',stage:'write-failed'},{itemId:'x',gpsStatus:'redacted'}];
const requests=buildDiagnosticAttachmentRequests(events,classifyDiagnosticSeverity);
for(const choice of ['attach','no-photos','cancel',null]) {
  const selected=authorizedPhotos(choice,requests);
  const zip=await createZipBlob([{path:'diagnostico.json',file:new Blob(['{}'])},
    ...selected.map(r=>({path:makeDiagnosticPhotoPath('foto.jpg',r.itemId),file:new Blob(['original intacto'])}))]);
  const bytes=await zip.text();
  assert.match(bytes,/diagnostico.json/);
  assert.equal(bytes.split('original intacto').length-1,choice==='attach'?1:0);
}
const prompt=consentPrompt(events,requests);
assert.match(prompt.text,/2 ocorrências em 1 foto\./);
assert.deepEqual(prompt.callouts.map(c=>c.tone),['privacy','info']);
const one=consentPrompt(events,buildDiagnosticAttachmentRequests(events.slice(0,1),classifyDiagnosticSeverity));
assert.match(one.text,/1 ocorrência em 1 foto\./);
assert.deepEqual(one.callouts.map(c=>c.tone),['privacy']);
assert.match(consentPrompt([events[0],{stage:'gps-read-error'}],requests).callouts[1].title,/localização/);
import {fitsButtons} from '../src/js/messages.js';
assert.equal(fitsButtons(300,[75,145],10),true);
assert.equal(fitsButtons(299,[75,145],10),false);
assert.equal(fitsButtons(300,[100,110,85],10),false);
assert.equal(fitsButtons(300,[350],10),true);
console.log('OK diálogo de diagnóstico, aviso de GPS e disposição dos botões');
