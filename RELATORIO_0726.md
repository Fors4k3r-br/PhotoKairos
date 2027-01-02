# PhotoKairos 0.7.26 · build 126

Base 0.7.25 · build 125. Alterações de recuperação específicas dos APKs Android Free e Pro.

## Recuperação da pasta de destino

Em android-copies/CopyIO.java a fila verifica o SHA-256 da foto preparada e compara o conteúdo existente com o esperado. Um arquivo idêntico pode ser reconhecido sem nova escrita se outra linha do lote não usar a mesma URI. Um arquivo vazio ou um prefixo exato, com tamanho confirmado, só é regravado quando a URI salva corresponde ao arquivo no destino. O aplicativo confere novamente o SHA-256 após escrever.

Se a parada ocorrer entre a criação do documento e o registro da URI, a fila preserva o arquivo vazio e usa um nome livre, por exemplo 16_2.jpg. O mesmo vale para conteúdo divergente. O arquivo preservado pode aparecer como item extra na pasta. O resultado indica o nome da cópia efetiva. Perda de acesso à pasta, falha de escrita ou falha de verificação ainda podem interromper o lote. Não há exclusão automática de arquivos desconhecidos.

## Conta e diagnóstico

src/js/platform/copyRecovery.js, src/js/account/panel.js e src/app.js coordenam a revalidação de um lote detectado localmente. Após reconectar, o monitor usa até seis intervalos sucessivos de 250 ms, 1 s, 2,5 s, 5 s, 10 s e 20 s enquanto a tela do aplicativo estiver visível. Fechar o aviso mantém a recuperação disponível. Login necessário suspende as tentativas. Após o limite, permanece a opção Atualizar em Minha conta. A conta original e a autorização do serviço continuam obrigatórias.

android-copies/CopyService.java e CopyIO.java registram em backgroundCopies.recoveryEvents até 256 ocorrências do lote com horário, código e, quando aplicável, posição da foto. retry_start indica nova execução, hash_match indica reutilização, repair_empty e repair_prefix indicam decisão de reconstruir, empty_unowned e alternate_name identificam o conflito da foto vazia sem URI. A confirmação final depende do resultado da gravação. backgroundCopies.recovery mantém a sequência de validação e retomadas da abertura atual, limitada a 48 eventos. Uma parada antes de persistir um evento pode impedir seu registro.

A versão vem de changelog.js. Em public/service-worker.js foram atualizados apenas os identificadores de cache. Fluxos de PWA, Desktop, GPS, cotas, reservas, licença e recompensas preservados. Nenhum servidor alterado ou publicado.

## Verificações aprovadas

- npm run check e npm run build. scripts/test-copy-recovery.mjs cobre reconexão, limite, suspensão, login, saída e mais de uma tentativa.
- Com JDK 21 no PATH e org.json disponível, executar `python scripts/test-recovery-files.py caminho/para/json.jar`. O teste compila o trecho de escrita de CopyIO e a fila CopyJob com um provedor local simulado. Foram 14 casos, 7 por edição, cada um com 50 fotos e interrupção na foto 16. Sem URI, os testes cobrem arquivo vazio, prefixo e cópia completa. Com URI, cobrem arquivo vazio, prefixo, conteúdo alterado e cópia completa.
- Nos 7 casos Free, 50 créditos utilizados e nenhuma reserva restante na simulação. A reserva parcial é encerrada com 5 fotos verificadas e as 35 restantes seguem em blocos de 10, 10, 10 e 5. No Pro, nenhuma reserva.
- Suítes Java de fila, reserva, rede e reconexão, incluindo 126 falhas simuladas na fila e 106 interrupções nos blocos.
- Chromium com ponte Android e conta simuladas nas duas edições. Aviso aberto, aviso dispensado, outra conta e ausência de lote.
- Compilação local assembleDebug Free e Pro, verificação das assinaturas de depuração com apksigner e versão 0.7.26 / 126 com aapt. O ZIP contém o projeto sem binários de instalação.

## Validação pendente no aparelho

Sem execução em Android físico, provedor SAF real, login Google real, Worker publicado ou D1 real. Sem assinatura de distribuição. Para conferir, use uma pasta nova com 50 cópias, force a parada durante a escrita, abra sem rede e reconecte. Verifique o resultado, os arquivos que abrem, o diagnóstico e, no Free, a variação do saldo. Não é necessário acertar manualmente o instante da criação do documento vazio para executar o teste automatizado.
