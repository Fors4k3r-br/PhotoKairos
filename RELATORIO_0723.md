# PhotoKairos 0.7.23 · build 123

Base 0.7.22, build 122. O pacote inclui o projeto-fonte. Não houve publicação nem migração de dados.

## Ativação

Mantenha as configurações locais do Wrangler, segredos e chaves de assinatura. No PowerShell, após atualizar os fontes, publique apenas a demonstração.

```powershell
Set-Location "$HOME\PhotoKairos\worker"
npx.cmd wrangler deploy --config .\wrangler.demo.toml
```

Confirme a versão 0.7.23 e o build 123 em /api/health do Demo. Gere o APK Free com recompensas Demo. A resposta autenticada de /api/status anuncia blockSize 10. Sem o anúncio de suporte, o APK conserva o protocolo individual. O Pro mantém a validação de licença antes da exportação.

## Mudanças e testes locais
 
Compilações Android Debug Free Demo e Pro aprovadas com versionCode 123 e versionName 0.7.23. Assinaturas locais verificadas com apksigner. Os APKs de teste não fazem parte do ZIP.

| Área | Arquivos | Verificação |
|---|---|---|
| Servidor Demo | worker/src/index.js, demo.js, demoBlocks.js | scripts/test-account-integration.mjs e test-demo-blocks.mjs aprovados com SQLite em memória, autenticação simulada, capacidade exclusiva Demo, saldo 10, 4 e 0, validação, concorrência, reserva repetida, confirmação parcial, repetição, cancelamento e expiração. |
| Cópias Android | android-copies/CopyJob.java, CopyIO.java, CopyPlugin.java e CopyReleases.java | scripts/BlockJobTest.java aprovado em 106 pontos de interrupção simulados com porta de gravação e rede simuladas, inclusive após confirmação no servidor. CopyJobTest.java passou em 126 pontos do fluxo individual e nos casos Pro e reconexão. |
| Exportação e retomada | src/app.js, src/js/account/api.js, quota.js, copyReleases.js | scripts/test-block-export.mjs aprovado nos dois laços reais com transporte e arquivos simulados. Saldo 15 para 32, cancelamento após 13, falha na terceira reserva, zero salvas, erro de gravação, resposta perdida, reabertura, expiração e leitura de painel durante a operação. |
| Diagnóstico | src/js/account/metrics.js e CopyIO.java | scripts/test-monitoring.mjs e measure-account.mjs aprovados. accountNetwork.byTypeMs soma milissegundos por tipo, incluindo tentativas. requestMs soma os tempos das chamadas, sem esperas. O APK não observa o callback SSV. |
| Versão e regressões | changelog.js, public/service-worker.js, package.json e scripts/test-pwa-import-priority-unlimited.mjs | npm run check e npm run build aprovados. Apenas os identificadores de cache mudaram no Service Worker. Versão somente no changelog. O teste de exclusividade Android verifica os novos argumentos de reserva e confirmação. |

O código compartilhado de roteamento só direciona o protocolo em blocos quando o ponto de entrada Demo o habilita. SSV, login, administração, migrações, GPS, leitura nativa da galeria, espera pelo navegador e regras de uso da Web foram preservados.

## Medição

O script scripts/measure-account.mjs executa a mesma exportação de cópias com três chamadas de status, sem anúncios, cancelamentos ou falhas. A simulação individual reproduziu os valores do relatório 0.7.22. A fila Java foi medida separadamente, sem somar seus números aos do JavaScript.

| Fotos | Total individual | Total em blocos | Reservas em blocos | Confirmações em blocos |
|---:|---:|---:|---:|---:|
| 32 | 67 | 11 | 4 | 4 |
| 50 | 103 | 13 | 5 | 5 |
| 100 | 203 | 23 | 10 | 10 |

Para 32 fotos a fila Java solicitou 10, 10, 10 e 2. As operações de reserva e confirmação caíram de 64 para 8. Mantendo as 9 consultas de status e 4 recompensas do diagnóstico real anterior, a projeção é de 21 em vez de 77 chamadas. Não há medição de tempo ou volume real na nova versão.

## Recuperação e limites

- Cada bloco tem um identificador único. O servidor confirma uma única vez o total salvo e libera a diferença na mesma transação. Sem fotos salvas, o cancelamento libera a reserva. O campo photo_count do evento concluído registra a quantidade debitada. Para auditar fotos, some photo_count dos eventos completed, em vez de contar eventos.
- O processamento nativo registra as etapas em arquivo atômico. Uma confirmação sem resposta é repetida com o mesmo identificador. A retomada pode encerrar antecipadamente um bloco parcial e solicitar outro para o restante. Uma cópia ambígua continua sujeita à conferência do destino.
- O fluxo JavaScript registra em localStorage o total confirmado localmente, para sincronização após interrupção. Não há transação única entre o sistema de arquivos e o armazenamento local. Uma parada no instante entre a escrita e o registro requer conferência da pasta.
- O prazo de 15 minutos da reserva continua válido. Uma recusa definitiva por expiração não autoriza débito automático em outro dia. Confira as cópias e o saldo antes de retomar. Se o servidor estiver inacessível, a liberação depende da reconexão ou expiração.

## Validação externa pendente

- Android físico e APK assinado para distribuição. Conferir 32 arquivos em pasta vazia, datas, GPS, saldo, bloqueio de tela, retirada dos recentes, parada forçada e retomada sem duplicações.
- Cancelar depois de 13 de 32 e conferir o total efetivamente salvo. Interromper a rede durante reserva e confirmação. Conferir saldo parcial, prazo da reserva e virada do dia de Brasília. Repetir no modo de substituição com arquivos descartáveis.
- Worker Demo publicado e D1 remoto. Conferir o saldo e a soma das fotos confirmadas por conta e data. Testar login Google e anúncios em aparelho. O servidor de produção não precisa ser publicado.
