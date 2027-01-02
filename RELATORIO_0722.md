# PhotoKairos 0.7.22 · build 122

Primeira etapa da redução de consultas, com base no build 121. Não foi feita publicação. A reserva e a confirmação continuam individuais. Não há migração.

## Alterações e verificações locais

| Área | Arquivos | Verificação e resultado |
|---|---|---|
| Cache e licença | src/js/account/api.js, quota.js, panel.js, copyReleases.js e src/app.js | Aprovados os testes de validade de 15 s Free e 30 s Pro, compartilhamento de leituras, mudança de dia, logout, exclusão, operações de cota e autorização Pro com revogação. A autorização de exportação não usa o saldo em cache. |
| Liberações | src/js/account/releaseWatch.js, panel.js, android-copies/CopyService.java e CopyPlugin.java | Aprovados o teste do relógio simulado e o teste em Chromium com ponte Android simulada. O evento de liberação atualizou o saldo de 7 para 8. Intervalos de 5, 10, 20 e depois 60 s. Após 20 tentativas automáticas, Atualizar reinicia o ciclo. O foco só reinicia um ciclo esgotado após mais de 60 s. |
| Anúncios | src/js/account/rewardSequence.js, api.js, panel.js e worker/src/demo.js | Aprovados os testes de dois vídeos com uma leitura inicial e sem consulta redundante, resposta antiga com consulta adicional, confirmação pendente sem repetir anúncio, virada do dia e recibo idempotente no SQLite local. As seis tentativas começam sem espera, depois aguardam 1, 2, 3, 4 e 6 s, além da latência de rede. A operação pendente mais recente fica associada à conta por até 2 h para consulta posterior. |
| Diagnóstico | src/js/account/metrics.js, src/app.js, src/js/platform/backgroundCopies.js e android-copies/CopyIO.java, CopyService.java, CopyPlugin.java | Aprovados os testes de contagem, composição de contadores nativos, recuperação sem somar o mesmo lote duas vezes e exclusão de identificadores do resumo. |
| Versão e regressões | changelog.js, public/service-worker.js, package.json e scripts de teste | npm run check e npm run build aprovados. O Service Worker recebeu apenas o número dos caches. GPS, EXIF, fluxo do navegador e política de uso da Web preservados. |
| Fila Java | scripts/CopyJobTest.java e scripts/MeasureCopies.java | Aprovados os testes com falhas simuladas, autorização, reconexão, cancelamento, retomada e medição da fila local. |

Os APKs Free Demo e Pro de depuração compilaram localmente com versionCode 122 e versionName 0.7.22. A verificação de assinatura de depuração passou nos dois.

Os novos testes ficam em scripts/test-monitoring.mjs, scripts/measure-account.mjs e scripts/MeasureCopies.java. Os testes de conta, integração, manutenção e recompensas foram ajustados para leituras de conferência sem cache e para o novo recibo. A versão continua definida em changelog.js.

## Comparação reproduzível

O script scripts/measure-account.mjs executou a função exportCopies de cada versão com o mesmo roteiro de abertura, revisão, autorização, gravação, sincronização final e retorno ao painel. A pasta de destino e o transporte HTTP foram simulados. Execute o mesmo script em cada árvore com Node 22.13 ou posterior. A versão anterior não tinha contadores internos e foi medida no transporte simulado.

| Fotos | Total 0.7.21 | Total 0.7.22 | Status antes e depois | Reservas | Confirmações | Leituras de cache |
|---:|---:|---:|---:|---:|---:|---:|
| 32 | 69 | 67 | 5 → 3 | 32 | 32 | 2 |
| 50 | 105 | 103 | 5 → 3 | 50 | 50 | 2 |
| 100 | 205 | 203 | 5 → 3 | 100 | 100 | 2 |

O teste de 32 fotos reduziu 40% das leituras de status e cerca de 2,9% do total. Não houve anúncios, cancelamentos ou novas tentativas nessa medição. Na fila nativa, MeasureCopies executou CopyJob de ambas as versões com um provedor simulado. Os totais exclusivos de reserva e confirmação continuaram em 64, 100 e 200. Esses números não devem ser somados aos do cenário JavaScript. Não foi medido tempo de rede real.

## Diagnóstico no aparelho

Em Exportar diagnóstico, procure accountNetwork. O resumo acumula as chamadas observadas desde a abertura ou Nova sessão, incluindo consultas de painel e anúncios. Uma fila recuperada também pode trazer a contagem salva durante a preparação. Uma parada abrupta pode perder as últimas medições ainda não gravadas.

- calls contém status, reserve, commit, cancel, intent e claim. As tentativas de confirmação pelo cliente entram em status. O callback ssv aparece como null, pois é enviado pelo Google ao Worker e não passa pelo APK.
- totalCalls soma as solicitações monitoradas, incluindo novas tentativas. Não inclui login, tráfego do SDK de anúncios ou chamadas internas ao D1.
- requestMs soma as durações das solicitações, sem os intervalos entre tentativas. Não representa o tempo total do processamento de imagens. backgroundCopies.elapsedMs mede o tempo ativo da fila nativa.
- cacheHits e shared mostram reutilização de respostas e compartilhamento de requisições em curso.

## Validação externa pendente

- No aparelho Android, repetir os lotes de 32, 50 e 100 em pastas vazias, conferir os diagnósticos, a tela bloqueada, o cancelamento offline e a reabertura. Conferir no Pro a licença antes da gravação e a continuidade offline do lote autorizado.
- No Worker de demonstração, publicar apenas com wrangler.demo.toml para ativar o recibo ampliado. O APK aceita o formato antigo com consulta adicional. Manter os arquivos locais de configuração. Não publicar o Worker de produção.
- No D1 remoto, comparar saldo, somatório de consumos e reservas após cancelamento. Não foram consultados bancos reais.
- AdMob real, latência de SSV, login Google no aparelho e APKs assinados para distribuição dependem das contas e das chaves do projeto.
