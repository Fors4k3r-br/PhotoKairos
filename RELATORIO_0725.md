# PhotoKairos 0.7.25 · build 125

Projeto-fonte baseado na v0.7.24, build 124. Use os fluxos habituais de compilação e assinatura dos APKs. Nenhum Worker, banco ou segredo precisa de atualização.

## Recuperação nos APKs Free e Pro

Ao abrir o aplicativo, CopyPlugin.hasPending consulta o registro local. A resposta contém apenas o indicador pending. A consulta não altera a fila e não solicita dados ao servidor. Os estados ready, running e interrupted podem gerar o aviso quando não há serviço em execução. Lotes concluídos, cancelados ou pendentes de créditos não são classificados como interrompidos.

O aviso informa que existe um lote aguardando recuperação. Voltar ao início fecha o aviso e mantém a fila. Com o app na tela inicial, a retomada automática continua dependendo da conta original, da validação online e das verificações do serviço. Se a sessão expirou, entre novamente com a conta original. Se o app estiver em segundo plano, a atualização da conta pode aguardar o retorno à tela do app. Uma parada forçada exige reabrir o aplicativo.

## Diagnóstico

Após a retomada, exporte o diagnóstico na tela de resultado. Em backgroundCopies.recovery, openedAt é o início da navegação da WebView, startedOffline é o estado inicial observado e noticeShown indica se o aviso apareceu. recoveryMs mede os milissegundos da abertura ao novo evento running da fila. Inclui o tempo aguardando conexão e eventual intervenção do usuário. Se não houver confirmação do reinício, o valor fica nulo.

A lista events registra horários at e deslocamentos offsetMs. Os eventos podem incluir detected, noticeShown, noticeDismissed, online, accountValidated, resumeRequested e resumed. O evento online da WebView não garante internet validada. Consulte accountNetwork.connectivity para acompanhar a validação de rede no serviço. Os eventos de abertura ficam em memória até o resultado. Se o processo for encerrado novamente, a próxima abertura cria outra linha do tempo.

## Arquivos

- android-copies/CopyPlugin.java expõe o indicador local.
- src/js/platform/copyRecovery.js, src/app.js e src/js/account/panel.js integram o aviso, o estado da conta e a medição.
- scripts/test-copy-recovery.mjs e package.json incluem o teste no comando check.
- changelog.js define a versão e public/service-worker.js atualiza somente os identificadores dos caches.

## Verificações

- npm run check e npm run build aprovados. Cobertura de aviso offline, fechamento, sessão expirada, ausência de lote, falha do plugin, resposta tardia, privacidade, horários e regressões de PWA e GPS.
- Chromium com ponte Capacitor, fila e conta simuladas nas edições Free e Pro. Aviso antes da autenticação, retorno da rede, fechamento sem descarte, bloqueio de conta diferente, ausência de aviso sem lote e leitura da seção de recuperação no relatório passaram.
- Testes Java CopyJobTest, BlockJobTest e CopyLinkTest aprovados. Incluem 126 e 106 pontos de interrupção simulados, reservas em blocos, perda de conexão e repetição de confirmação.
- Compilações Android Debug Free Demo e Pro e verificação com apksigner aprovadas. Os APKs de teste não estão incluídos no pacote.

## Teste no aparelho

Inicie um lote em uma pasta vazia, force a parada durante a gravação e confira quantas fotos já existem. Ative o modo avião e reabra o app. Verifique se o aviso aparece sem revelar nomes de arquivos ou da conta. Restabeleça a internet com o app aberto. Confira o resultado, a pasta e o diagnóstico. Repita usando Voltar ao início antes de restabelecer a rede. No Free, confira o saldo final e se há reservas pendentes.

Não foram testados aparelho físico, assinatura de distribuição, autenticação Google real, AdMob real, Worker publicado ou D1 remoto.
