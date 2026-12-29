# PhotoKairos — operação da API

## Transição para o saldo por vídeo

Aplique a migração 0005_video_only.sql antes do Worker, sem exportações em andamento. Use somente a demonstração nesta etapa. A coluna legacy_used registra até dez fotos já usadas da franquia anterior no dia da mudança. Não transfere créditos gratuitos restantes. Por exemplo, 12 fotos usadas e 10 de bônus deixam 8 disponíveis. Cadastros novos e dias seguintes começam zerados. O saldo livre é o máximo entre zero e bonus_photos − used_photos + legacy_used − reservas ativas.

Em wrangler.demo.toml, mantenha CLEANUP_MODE = "dry-run" na seção [vars] e crons = ["0 4 * * SUN"] na seção [triggers]. Os exemplos não substituem suas configurações locais.

Antes de considerar a troca em produção, valide a unidade real, a confirmação SSV e a disponibilidade de anúncios. Sem recompensa confirmada e sem créditos, a edição Free no Android não exporta. A conta Pro e a exportação web ilimitada de testes continuam independentes.

## Atualização com segurança

A entrega não publica alterações. Antes de atualizar, confirme o e-mail de suporte, a rotina de atendimento de exclusão, a declaração de Segurança dos dados do Play e as condições de tratamento e transferência de dados dos provedores. A política é um aviso. O app mantém as permissões e as escolhas de diagnóstico e anúncios nos respectivos fluxos.

Execute os comandos na pasta `worker` com PowerShell. Use as configurações locais existentes. Compare com os dois exemplos e copie somente as novas opções. Preserve os IDs, as origens, o segredo de sessão e as unidades de anúncios. O Worker importa a versão de `../changelog.js`. Execute o empacotamento mantendo a estrutura do projeto. Nunca aponte a demonstração para o D1 de produção.

1. Comece pela demonstração. Faça backup em local privado e confira a lista de migrações do banco identificado antes de aplicar. O comando de exportação pode suspender consultas temporariamente. Mantenha esta execução restrita à demonstração.

   ```powershell
   $cfg = '.\wrangler.demo.toml'
   $db = 'photokairos-demo-db'
   $backup = Join-Path $HOME "$db-$(Get-Date -Format yyyyMMdd-HHmmss).sql"
   npx.cmd wrangler d1 export $db --config $cfg --remote --output $backup
   npx.cmd wrangler d1 migrations list $db --config $cfg --remote
   ```

2. Após confirmar o backup, aplique as pendentes. Com 0001 a 0004 aplicadas, espere apenas 0005_video_only.sql. Nenhum usuário é removido. Não execute os scripts antigos à mão.

   ```powershell
   npx.cmd wrangler d1 migrations apply $db --config $cfg --remote
   npx.cmd wrangler deploy --config $cfg --dry-run
   ```

3. Após conferir os bindings, publique na janela planejada com `npx.cmd wrangler deploy --config $cfg`. Se usar versões, confira os segredos antes de enviar tráfego e sincronize também os triggers. Em cada ambiente, faça GET em `/api/health` e confira service, environment, version e build. Valide login e saldo com uma conta de teste. Use apenas uma conta descartável para testar exclusão. Para reverter o código, volte à versão anterior do Worker. Reverter código não recupera dados excluídos.
4. Atualize o site e os APKs após a API. Confira os links públicos do GitHub Pages antes de cadastrá-los no Play Console.
   - https://fors4k3r-br.github.io/PhotoKairos/privacy.html
   - https://fors4k3r-br.github.io/PhotoKairos/delete-account.html

## Limpeza semanal

Em Workers e Pages, selecione o Worker correto, abra Configurações → Gatilhos → Cron Triggers e adicione `0 4 * * SUN` se o deploy ainda não tiver criado o agendamento. Domingo às 04h UTC corresponde a 1h em Brasília (UTC−3). Mantenha o mesmo valor em `[triggers]`. Configure `CLEANUP_MODE = "dry-run"` em `[vars]` e confira o evento `retention` nos logs. Só o valor exato `apply` exclui dados. Antes de ativá-lo confira os contadores, o ambiente e o backup. Para pausar, volte a `dry-run` ou remova o agendamento. Cada Worker usa exclusivamente sua própria associação.

A simulação conta o primeiro lote de até 500 itens por regra. A execução efetiva processa até 20 lotes de 500 para uso e um lote por regra para as demais tabelas. Os números podem diferir se houver acúmulo. Monitore lotes cheios em semanas consecutivas e ajuste a frequência conforme volume e limites do plano. As janelas são de 60 dias para cotas e uso, 90 dias para eventos de recompensa, 30 dias após expiração para intenções pendentes e 180 dias para o par intenção creditada e transação. Nesse último caso ambos os marcos, expiração e recebimento, devem ter passado do corte. A remoção da intenção remove a transação por chave estrangeira. Não se limpam usuários, histórico de licença nem operações em processamento. A deduplicação de eventos se limita ao histórico disponível.

Use logs estruturados com `invocation_logs = false`, conforme os exemplos. Não grave parâmetros de callbacks, credenciais, corpos ou URLs em ferramentas externas. Ajuste a retenção dos logs na Cloudflare. Em produção o histórico de licença registra as transições, sem a chave utilizada. Como o acesso é por segredo compartilhado, o registro não identifica o operador.

## Alterar licença no Worker de produção

No painel Cloudflare, abra Workers e Pages → photokairos-api → Configurações → Variáveis e segredos → Adicionar. Escolha **Segredo**, nome `ADMIN_SECRET`, valor aleatório exclusivo de pelo menos 32 caracteres (recomendados 32 bytes aleatórios em hexadecimal). Guarde em gerenciador de senhas. Salve e implante. Não use SESSION_SECRET. Não inclua no APK, no site, em [vars] nem no Git. Sem esse segredo a rota responde 404. A demo não expõe a rota. Copie também o bloco [[ratelimits]] de produção com um namespace livre. O binding ADMIN_LIMIT limita as tentativas por IP no ponto de presença. Para maior proteção, restrinja a origem de rede com regras da Cloudflare. Requisições com cabeçalho Origin não são aceitas nesta rota administrativa.

A conta precisa já ter entrado com Google. Novos cadastros começam como Free. Os planos existentes são mantidos e PRO_ADMIN_EMAILS deixa de alterar o plano ao entrar. O exemplo usa PowerShell 7 e curl.exe. Informe o segredo apenas no prompt. Ele é lido pelo curl via entrada padrão. Use a conta desejada e escolha pro ou free.

```powershell
$email = Read-Host 'E-mail da conta'
$edition = Read-Host 'Plano (pro ou free)'
if ($edition -cnotin @('pro','free')) { throw 'Plano inválido' }
$body = @{email=$email; edition=$edition} | ConvertTo-Json -Compress
$key = Read-Host 'ADMIN_SECRET' -MaskInput
try {
  "Authorization: Bearer $key" | curl.exe --fail-with-body --silent --show-error -X POST `
    'https://photokairos-api.appsbyfors4k3r.workers.dev/api/admin/set-edition' `
    --header '@-' --header 'Content-Type: application/json' --data-raw $body
} finally { Remove-Variable key }
```

Confira email e edition retornados. 400 indica dados inválidos, 401 credencial rejeitada, 404 conta ausente ou rota desativada e 429 excesso de tentativas. Um usuário já autenticado pode atualizar o painel para ver a mudança.

## Exclusão e suporte

A exclusão exige confirmação explícita. Se a credencial tiver mais de dez minutos, o app pede nova identificação Google e confirmação final. O Worker compara o identificador Google com o da conta autenticada. A rota POST /api/account/delete usa a conta da sessão e exige {"confirm":"DELETE"}, com idToken adicional quando a credencial anterior estiver vencida para exclusão. Nenhuma conta é excluída ao abrir o link público. O banco ativo remove o cadastro e dependências, inclusive licença e recompensas. Um novo login cria outro cadastro Free com saldo zero e sem restauração da licença anterior. Não há revogação da conta Google.

A página externa abre o e-mail de suporte. O responsável deve verificar titularidade e ambiente antes de atender, esclarecer perda da licença, identificar o cadastro correto e tratar também eventuais anexos enviados. Nunca peça senha ou token. Verifique o resultado e responda ao titular. Não restaure um backup antigo sem reconciliar exclusões posteriores.
