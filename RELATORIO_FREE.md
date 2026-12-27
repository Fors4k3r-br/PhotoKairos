> Histórico da entrega anterior, build 111. Para as regras atuais de sessões e vídeos, consulte README.md.

# PhotoKairos Free · Relatório de entrega

A versão e o build são lidos de `changelog.js`. Os caminhos a seguir partem da raiz do projeto. Nenhum deploy, publicação ou alteração no banco remoto foi realizado.

## 1. Recompensa confirmada pelo servidor

Arquivos: `worker/src/index.js`, `worker/src/ssv.js`, `worker/migrations/0003_reward_intents.sql`, `src/js/account/api.js`, `src/js/account/panel.js`, `src/js/account/rewardSequence.js`, `src/js/platform/admobFree.js`, `src/app.js`, `src/css/style.css`, `scripts/test-ssv.mjs`, `scripts/test-account-integration.mjs`, `scripts/test-account-worker-static.mjs`, `scripts/test-reward-sequence.mjs`.

O identificador da intenção é opaco. A conta vem da sessão autenticada. A consulta opcional de recibo em /api/status evita atribuir a este anúncio uma alteração de saldo feita em outro dispositivo. Um recibo do dia anterior não aumenta o saldo do dia atual. O crédito é fixo em dez fotos, com teto de dez vídeos. Reenvio idêntico recebe HTTP 200 sem duplicação. Outra transação para a mesma intenção é recusada.

Referência consultada: [Google AdMob para Android, SSV](https://developers.google.com/admob/android/ssv). Verificação ECDSA P-256/SHA-256 da query original antes de &signature=, seguida de key_id. O servidor aceita tempo em milissegundos ou microssegundos conforme a descrição e o exemplo do Google.

**Aprovado localmente.** SQLite em memória com as três migrações e chaves ECDSA geradas para teste. Cobertura de autenticação, assinatura, chave desconhecida, alteração de codificação, unidade errada, intenção inexistente, vencimento, repetição, reversão após falha forçada, teto, virada do dia, entrega tardia e recibo. A suíte anterior de demonstração passou. O arquivo worker/src/demo.js foi mantido. Em Chromium com SDK e API simulados, houve passagem de customData, espera pelo recibo, aviso de expiração e desabilitação do botão no décimo vídeo. A suíte também exercitou esgotamento das tentativas e fechamento do vídeo.

**Pendente.** Conta AdMob, assinatura real do Google, callbacks de rede, D1 remoto, consentimento UMP e exibição física. Não há credenciais de publicação ou dispositivo neste ambiente. Veja worker/README.md para ativação.

## 2. Diálogo do anúncio

Arquivos: `src/js/account/rewardSequence.js`, `scripts/test-reward-sequence.mjs`.

**Aprovado.** Título, limite vindo do servidor, cancelamento, estimativa por lote, sequência de anúncios e saldo suficiente. O texto aprovado é acompanhado de um resumo quando há um lote. O SDK foi simulado. Falta validar a apresentação no Android físico com anúncio real.

## 3. Consentimento do diagnóstico

Arquivos: `src/app.js`, `src/js/diagnostics/diagnosticExport.js`, `src/css/style.css`, `scripts/test-diagnostic-export.mjs`, `scripts/test-pwa-diagnostic.mjs`.

**Aprovado.** ZIP com anexo autorizado, ZIP sem anexo por recusa ou cancelamento, deduplicação por foto e aviso de localização baseado nos registros técnicos. Chromium em perfis Desktop e Android confirmou foco inicial na recusa e ZIP com apenas JSON após Esc. Se a criação do ZIP falhar, permanece a alternativa de salvar JSON sem fotos.

**Pendente.** Voltar físico e gravação SAF em aparelho. O diagnóstico é local. O app não transmite o arquivo por e-mail.

## 4. Sessões

Arquivos: `src/js/photoSession.js`, `src/app.js`, `index.html`, `src/css/style.css`, `scripts/test-photo-session.mjs`, `README.md`.

**Aprovado.** Round-trip de fila, grupos, datas, modelo, numeração, extensão, organização de pastas e política de conflito. Testes de ausência, divergência de tamanho e data, versão desconhecida e varredura de privacidade. Chromium com a edição Free exportou uma sessão pela Revisão e recuperou uma foto de duas com o mesmo modelo e data. Importação de ZIP com 32 imagens passou nos dois perfis. O nome, o tamanho e a data de modificação não distinguem arquivos diferentes com a mesma tripla. Nessa situação a ordem de seleção desempata. Pastas físicas precisam ser escolhidas novamente.

**Pendente.** Exportação de JSON via seletor nativo ACTION_CREATE_DOCUMENT e reabertura com provedores de arquivos reais. O teste local utilizou o fluxo de download Web.

## 5. Manutenção

Arquivos: `worker/wrangler.toml.example`, `worker/configurar-demo.mjs`, `worker/README.md`, `.github/workflows/android_free.yml`, `scripts/check-free-release.mjs`, `scripts/test-free-release.mjs`, `scripts/test-account-integration.mjs`, `src/js/account/environment.js`, `package.json`, `changelog.js`, `public/service-worker.js`.

**Aprovado.** npm run check e npm run build em Node 24.24.0. Build Free com VITE_APP_EDITION=free, guarda de publicação e isolamento do endereço demo, bloqueio de D1 de produção no configurador demo. Builds locais Vite Android Free em modo demo e produção com IDs fictícios, geração do projeto Capacitor e sincronização dos plugins App e AdMob. O filtro de avisos se restringe à importação de node:sqlite. A versão local do Node não emitiu o aviso experimental. Nenhum campo de versão foi adicionado aos manifestos npm.

Na primeira execução, o teste antigo ainda exigia window.confirm e o bundle continha a URL demo. Ambos foram corrigidos e os testes repetidos. Uma execução de interface sem VITE_APP_EDITION não mostrou as ações Free. O teste passou com VITE_APP_EDITION=free, como configurado nos workflows. Use essa variável também para testes locais da interface Free.

**Pendente.** Execução no GitHub Actions com Node 22, Gradle, APK/AAB assinados, instalação em Android e implantação pelo Wrangler. Não foram usados segredos reais.
