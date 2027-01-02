# PhotoKairos 0.7.24 · build 124

Base 0.7.23. Entrega do código-fonte. Atualize os APKs pelo fluxo de assinatura habitual. Nenhuma publicação de Worker ou alteração no banco é necessária.

## Funcionamento da fila de cópias Android

- CopyNetwork.java observa a rede padrão enquanto o serviço está ativo. O instalador inclui ACCESS_NETWORK_STATE. Em Android 7 ou superior a fila usa o evento de validação. Se a notificação não chegar, reavalia o estado local após até 10 s de espera. Sem registro do callback, usa reavaliação local de até 2 s durante a espera por rede. Se o estado for desconhecido, mantém as tentativas progressivas.
- CopyLink.java, CopyRetry.java, CopyIO.java e CopyService.java mantêm uma única fila. O evento acorda a espera. A gravação local de um bloco autorizado continua. Se a rede cair durante uma requisição, o serviço tenta desconectar o transporte antigo. A nova tentativa utiliza a mesma operação após a anterior retornar. O Android pode demorar a encerrar uma conexão em curso.
- Com rede validada e falha temporária no servidor, os intervalos continuam em 1, 2, 4, 8 e 10 segundos. O limite de espera é de 10 minutos por operação, sujeito ao término de uma requisição em andamento. Não há sondagem de disponibilidade do Worker. O painel, os anúncios e o login não fazem parte deste monitor.
- CopyJob.java, reservas, liberações, licença, GPS, SAF, fluxo Web e servidores foram preservados. Apenas os números dos caches do Service Worker mudaram. A versão vem de changelog.js.

## Como ler o diagnóstico

Em accountNetwork.connectivity, consulte events da fila nativa mais recente. São mantidos até 96 eventos. A lista não contém SSID, IP, token, dados da conta ou nome dos arquivos. Os contadores de accountNetwork continuam abrangendo a sessão.

- at indica a hora do aparelho em milissegundos desde a época Unix. offsetMs é o tempo monotônico desde monitorStarted. Uma retomada do serviço inicia uma nova referência.
- offline indica ausência de rede. unvalidated indica uma rede ainda sem validação de internet. validated registra a validação observada pelo serviço. transport distingue wifi, mobile, vpn, other e unknown.
- waiting e waitEnded delimitam o período de espera até a resposta ou saída. waitMs soma esses intervalos. offlineMs soma períodos sem rede validada, inclusive durante trabalho local. Esses tempos podem se sobrepor.
- attempt registra a tentativa. Na primeira tentativa após a volta da rede, sinceValidationMs indica o intervalo desde a validação. Se ainda havia trabalho local, inclui o tempo até a próxima operação que exige rede. success, busy, failure e rejected registram o resultado e durationMs. retry indica uma repetição. timeout indica esgotamento do prazo.
- A linha do tempo é consolidada no registro da fila após as operações e ao finalizar. Uma parada forçada pode perder eventos posteriores ao último registro.

## Verificação local

- npm run check e npm run build aprovados. scripts/test-monitoring.mjs verifica a inclusão e limpeza do diagnóstico. scripts/test-background-copies.mjs verifica o instalador e os dois sabores Android.
- scripts/CopyLinkTest.java aprovado com relógio e transporte simulados. Abrange ausência de rede por 50,321 s, rede ainda sem validação, notificação à fila em espera, perda de recibo, interrupção da conexão antiga, cancelamento, limite de espera, indisponibilidade do servidor e histórico limitado. O teste verifica que não há espera programada adicional após o sinal simulado. Não mede a latência do dispositivo.
- CopyJobTest e BlockJobTest aprovados, incluindo 126 e 106 pontos de interrupção simulados. Para 32 fotos foram mantidas quatro reservas e quatro confirmações. Os testes Java usam JDK 21, org.json e asserções habilitadas com -ea.
- Compilações Debug Free Demo e Pro e verificação local com apksigner concluídas. Versão 0.7.24, código 124 em ambas. Os APKs de teste não estão incluídos no ZIP.

## Validação externa pendente

No Free, repetir o teste com 25 fotos e saldo suficiente, ativar modo avião durante o primeiro bloco, minimizar e religar a rede após 30 s. Conferir a retomada sem abrir o aplicativo, as cópias, o débito e o diagnóstico. No Pro, testar a perda de internet antes da validação de licença e depois da autorização. Conferir também troca de Wi-Fi para dados móveis e tela bloqueada.

Não foram executados testes em aparelho físico, APK de distribuição, Worker publicado, D1 remoto, login Google ou AdMob reais.
