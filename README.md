# PhotoKairos

A versão e o build ficam em `changelog.js`. Os comandos `npm run check` e `npm run build` atualizam os caches do Service Worker a partir de APP_BUILD.

## Sessões Pro e vídeos Free

Preserve wrangler.toml. Veja worker/README.md antes de implantar o Worker e configurar os vídeos de produção. O APK Free só oferece a recompensa com uma unidade real correspondente no servidor e no aplicativo ou em modo de demonstração isolado. O retorno do SDK não libera créditos em produção.

A partir do décimo vídeo concluído, a próxima oferta ressalta que os créditos expiram à meia-noite de Brasília. Cada novo vídeo confirmado continua valendo dez fotos. Atualize também o Worker para remover o teto anterior.

Na edição Pro com licença ativa, use Salvar sessão antes de exportar. O ZIP contém sessao.json e as fotos originais recebidas, organizadas por grupo. Pode conter localização, data e hora. Guarde-o em local privado. O ZIP não é criptografado. A licença é verificada pela internet, sem enviar o ZIP ao servidor.

Em Fotos, escolha Carregar sessão e abra o ZIP gerado pelo app sem editar ou recomprimir. A fila, os grupos, as datas e a nomeação voltam sem selecionar os arquivos novamente. Escolha novamente o destino para salvar cópias. Permissões, histórico de créditos e resultados não fazem parte da sessão. O JSON avulso anterior não abre neste fluxo.

Limites do formato por sessão: 10.000 fotos, até 256 MiB por foto, manifesto até 16 MiB e ZIP inferior a 4 GiB. Em aparelhos com pouca memória, use lotes menores.

A retomada vale para o lote aberto. Nova sessão descarta a fila. Mantenha o app aberto e a permissão da pasta até concluir. O botão Processar fotos pendentes considera apenas os itens sem créditos. Para erros, cancelamentos ou mudanças de configuração, use Alterar configurações. A numeração dos nomes é calculada sobre o lote original. O saldo na Revisão é uma consulta. O servidor autoriza novamente ao salvar.

### Roteiro de verificação

1. No APK Free com conta Free, confira o saldo inicial zero. Assista a um vídeo, confira 10 créditos e salve duas fotos. Selecione mais fotos do que o saldo, por exemplo 10 com 8 disponíveis. Use uma pasta vazia. Confira a previsão na Revisão.
2. Aceite salvar 8. Confira 8 salvas, 2 pendentes e 0 erros. Exporte CSV e diagnóstico. Procure a coluna Situação e a seção exportResults do JSON. Os contadores nessa seção representam o lote, separados dos avisos técnicos.
3. Toque em Processar fotos pendentes sem saldo. Se houver vídeo disponível, confira a oferta. Após a confirmação de créditos de teste, retome na mesma sessão. Verifique 10 arquivos distintos, incluindo os dois últimos com datas e nomes previstos, e apenas dois consumos adicionais.
4. Em outro lote parcial, use Alterar configurações e avance à Revisão. Confira a quantidade pendente no botão e na lista. Confirme que a Web continua ilimitada e que o APK Pro exige uma licença Pro ativa.

## Etapa 3 · Licença e consumo

No APK Free, é possível escolher e preparar fotos sem entrar. Para exportar, entre com Google e mantenha acesso à internet, inclusive com uma conta Pro. Para cópias, escolha uma pasta em Salvar. O aplicativo verifica a gravação antes de confirmar o consumo. A Web continua ilimitada durante os testes. O APK Pro exige login e confirmação online da licença Pro em cada exportação, inclusive ao retomar um lote. Contas Free podem preparar fotos e devem usar o APK Free para exportar com créditos.

O saldo Free começa em zero no cadastro, no recadastro e a cada meia-noite de Brasília. Cada vídeo confirmado libera dez fotos durante o dia. A cota anterior do aparelho não é importada. A conta Pro dispensa a cota mesmo no APK Free. Instalar o APK Pro não promove a conta. A ativação dos vídeos de produção exige a configuração SSV documentada em worker/README.md.

O app envia ao Worker a credencial Google durante o login. A sessão do PhotoKairos e os dados de exibição são cifrados no IndexedDB. Proteja todos os sites na mesma origem contra scripts não confiáveis. Sair remove a sessão local. Os eventos de cota não levam imagens, nomes ou coordenadas. Nunca inclua SESSION_SECRET, senhas ou keystores no repositório.

### Atualização a partir da Etapa 2

1. Copie o conteúdo de PhotoKairos-main para a raiz do projeto, incluindo .github. Preserve worker/wrangler.toml local e os segredos já configurados. Não há migração nova.
2. Na raiz, com Node 22.13 ou superior, execute `npm ci`, `npm run check`, `npm run test:account` e `npm run build`. O teste de integração usa SQLite em memória e credenciais simuladas.
3. Publique primeiro a nova API. Em PowerShell, a partir da raiz do projeto, faça a verificação e o envio da versão sem mudar o tráfego.

```powershell
Set-Location .\worker
npx.cmd wrangler deploy --dry-run
npx.cmd wrangler versions upload --message "PhotoKairos Etapa 3 - cotas"
npx.cmd wrangler versions list
```

Confira com `npx.cmd wrangler versions view ID_DA_VERSAO` a presença de SESSION_SECRET, DB, CORS_ORIGINS e dos três clientes Google. Substitua ID_DA_VERSAO pelo identificador recebido. Em seguida use `npx.cmd wrangler versions deploy`, selecione a versão enviada e destine 100% do tráfego. Confirme com `npx.cmd wrangler deployments status`. Não recrie o segredo. Sem a API atualizada, o novo APK Free bloqueia a exportação.
4. Atualize o GitHub Pages e gere os APKs nos dois workflows. No Free assinado com IDs AdMob de teste, use a opção permitir_ids_teste_apk_assinado somente para teste interno. Preserve as chaves de assinatura atuais.
5. Não distribua APKs antigos como clientes da cota compartilhada. Eles ainda usam a regra local.

### Teste com fotos descartáveis

- APK Free desconectado da conta ou sem internet deve impedir a exportação. Entre, escolha uma pasta vazia e salve duas cópias com uma conta Free de saldo 10. Atualize o painel no Desktop e confira 8 disponíveis. Atualizar de novo não muda o valor.
- Cancele antes de gravar ou negue a permissão e confirme que o consumo não sobe. Teste um lote maior que o saldo e aceite apenas as fotos disponíveis. Ao repetir, os sucessos anteriores ficam fora da tentativa.
- Promova a conta de teste para Pro no D1 e clique em Atualizar. No APK Free, confirme exportação sem débito. Volte para Free e confira a retomada do saldo anterior. Web e APK Pro não debitam.
- Em caso de queda após salvar, reconecte e toque em Atualizar no mesmo APK Free. Não repita a gravação já concluída. Veja os limites de recuperação em worker/README.md.

```sql
SELECT quota_date, used_photos, bonus_photos, reward_count
FROM daily_quotas ORDER BY quota_date DESC LIMIT 10;
```

## Identidade visual

- `branding/pwa/free/`: ícones PWA da edição Free.
- `branding/pwa/pro/`: ícones PWA da edição Pro.
- `branding/android/free/` e `branding/android/pro/`: camadas foreground/background para ícones adaptativos Android e XML.
- `branding/logo/`: logotipo principal e favicon usados na tela Início e no navegador.
- `public/icons/`: conjunto Free de fallback. O build Vite seleciona a edição pelo valor `VITE_APP_EDITION` e substitui os ícones/manifesto no `dist`.
- A tela Início usa o logotipo principal `photokairos-logo-512.png`; o nome da edição aparece junto à versão.

## Builds

- PWA Free: `VITE_APP_EDITION=free npm run build`
- PWA Pro: `VITE_APP_EDITION=pro npm run build`
- APK Free/Pro: workflows `android_free.yml` e `android.yml`; cada workflow seleciona os assets nativos correspondentes.

## Integridade GPS no Android PWA

Ao salvar cópias importadas de ZIP pelo File System Access API, a validação continua byte a byte. A exceção é deliberadamente restrita à anomalia documentada do Android PWA em que **somente** os dois bytes dos valores `GPSLatitudeRef` e `GPSLongitudeRef` são lidos como `0x00` no readback, enquanto:

- o JPEG de origem tem referências válidas `N/S` e `E/W`;
- coordenadas, versão GPS e altitude permanecem idênticas;
- os offsets das duas referências continuam os mesmos;
- o tamanho do arquivo permanece igual;
- todos os demais bytes são idênticos.

A exceção vale apenas para Android PWA + fotos JPEG importadas de ZIP. A ocorrência é registrada como atenção no diagnóstico. Qualquer outra divergência continua bloqueando a validação e preservando a cópia não validada para investigação, conforme a política anterior. Desktop PWA e APK/SAF não usam essa exceção.

## Verificações

`npm run check` executa verificações de sintaxe e testes automatizados, incluindo um caso sintético para a anomalia GPS e outro que garante a rejeição de qualquer divergência adicional.


## v0.6.86

Correção da validação de leitura GPS no Android PWA para JPEGs importados de ZIP: a exceção aceita somente os dois bytes de referência GPS que retornam como `0x00`, após confirmar que todos os demais bytes e o tamanho permanecem idênticos. A mesma classificação é aplicada à leitura pelo handle original e pelo handle reaberto. APK/SAF e Desktop PWA permanecem fora da exceção.

## Cópias em segundo plano nos APKs Free e Pro

Ao salvar, aguarde **Lote preparado** antes de minimizar, bloquear a tela ou retirar o aplicativo dos recentes. Durante a preparação, o motor EXIF existente ajusta e valida as datas e envia as fotos em blocos para o armazenamento privado do APK. Reserve espaço temporário para o lote inteiro, inclusive as pendências, além da pasta de destino. Se a preparação for interrompida antes da confirmação, o lote ainda não estará disponível para retomada.

Depois da preparação, o serviço Android controla a fila, a autorização da conta, as reservas, a gravação SAF e a conferência dos arquivos. A notificação é silenciosa e pode exibir o nome do arquivo. O relógio da notificação mede a execução do serviço. A tela passa a exibir as medições nativas quando a fila é entregue ao Android. No Android 13 ou superior, permita notificações para acompanhar o progresso fora do aplicativo.

### Conexão durante a gravação de cópias

- No Pro, espere a confirmação de que o lote está preparado. A licença é validada a cada início do serviço, inclusive após parada forçada. As cópias locais já autorizadas continuam sem rede enquanto o serviço estiver ativo. Uma pasta na nuvem pode exigir conexão.
- No Free, falhas temporárias fazem o serviço repetir a mesma solicitação após 1, 2, 4, 8 e depois 10 segundos por tentativa. A espera automática dura até dez minutos por operação, além de eventual requisição em andamento. O tempo de espera fica fora das métricas. Se o prazo acabar, use **Retomar lote** após a reconexão.
- Cancelar impede novas gravações. Se a última foto já foi gravada, o serviço ainda tenta confirmar o débito. No APK Free, se faltar a resposta de uma reserva e a foto não tiver sido gravada, o serviço guarda o identificador da operação antes de encerrar o lote. A notificação informa que a liberação está pendente. Ao reconectar, o serviço solicita o cancelamento ao servidor com o mesmo identificador. Enquanto finaliza essa solicitação, aguarde antes de iniciar outra exportação.
- A lista de liberações fica separada do lote e vinculada à conta e ao ambiente. Ela não contém fotos nem tokens. Se o Android encerrar o serviço, a próxima sincronização com a mesma conta retoma a liberação, inclusive após **Nova sessão**. O saldo é consultado novamente no servidor. A validade das reservas continua sendo de 15 minutos. A lista local descarta entradas antigas após 20 minutos.
- O painel distingue **Aguardando liberação** de **Em processamento**. Como a API informa apenas o total reservado, a classificação usa as pendências locais até o limite do total informado. Em vários dispositivos essa divisão pode ser aproximada. O saldo disponível é sempre o valor retornado pela API.

### Recuperação

- Retirar o aplicativo dos recentes mantém o serviço independente da Activity. Se o sistema encerrar o processo, o aparelho reiniciar ou o usuário forçar a parada, reabra o APK com a mesma conta e conexão. A restauração automática ocorre na abertura após a validação da conta. O aplicativo não inicia sozinho no boot.
- Um lote interrompido pelo sistema conserva seu andamento. Se a conexão, o acesso à pasta ou a validação do servidor falharem, confira o motivo e use **Retomar lote**. O botão **Cancelar** encerra a fila em um ponto seguro. A foto já em gravação pode ser concluída.
- O serviço guarda o identificador da operação antes de reservar o crédito. Uma resposta perdida é consultada novamente com esse identificador. Uma rejeição explícita por expiração exige renovar a reserva. Uma cópia já verificada não é regravada para confirmar o débito.
- Na recuperação, o serviço confere o conteúdo e a identificação do arquivo. Uma cópia parcial só é regravada se corresponder a um prefixo do arquivo preparado. Se o Android encerrar a tarefa entre a criação e o registro do identificador, um nome já ocupado bloqueia a retomada automática para evitar duplicação. Confira a pasta antes de descartar o lote.
- O APK mantém uma fila local por instalação, associada à conta. O diretório privado fica fora do backup Android. Os arquivos temporários são removidos ao concluir cada operação ou descartar o lote. O histórico do lote atual, relatório CSV e diagnóstico permanecem disponíveis na reabertura até **Nova sessão**. O token da conta não é gravado no diário. O modo de substituir originais continua na interface.

### Verificação no aparelho

1. Free Demo, 30 fotos, pasta vazia e saldo suficiente. Após a preparação, minimize, depois bloqueie por cinco minutos. Confira o número de arquivos, o resultado e a diferença de saldo antes e depois.
2. Repita retirando o aplicativo dos recentes. Abra a notificação durante o lote e depois da conclusão. Verifique a barra única nas duas apresentações, os tempos, a velocidade, a etapa e o arquivo.
3. No Free, desligue a internet durante a gravação, aguarde 30 segundos e reconecte sem reabrir o APK. Confirme a retomada e repita cancelando durante a espera. No Pro, corte a rede depois de iniciar a gravação e confira se o lote local termina com a tela bloqueada. Confira o CSV, o diagnóstico, os nomes e a inexistência de débitos e cópias duplicados no ambiente de teste.
4. Teste saldo parcial e anúncio, cancelamento pela notificação, recusa de notificações, reinício do aparelho e uma pasta cuja permissão tenha expirado. No Pro, inclua uma sessão restaurada de ZIP. Confira também as datas e o GPS.

### Teste da fila Java

O teste usa JDK 21 e org.json 20250517 no classpath. Execute em uma pasta temporária de classes. O teste simula o servidor e a gravação. Não requer conta Google ou D1.

```sh
javac -cp json-20250517.jar -d classes android-copies/CopyJob.java android-copies/CopyRetry.java scripts/CopyJobTest.java
java -ea -cp json-20250517.jar:classes br.com.photokairos.copies.CopyJobTest
```

No Windows use ponto e vírgula entre as entradas do classpath e coloque o valor entre aspas.
