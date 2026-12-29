# PhotoKairos API (Cloudflare Workers + D1)

Backend para identidade Google, sessão própria e consulta/consumo de créditos diários.

## Atualização a partir do build 114

[Guia de implantação, limpeza e gestão de licenças](./OPERACAO.md). Leia antes de atualizar. Preserve os segredos e as associações dos dois ambientes. Os arquivos de exemplo não substituem configurações locais.

## Recursos nesta etapa

- `POST /api/auth/google`: valida a assinatura RS256 do ID token do Google usando as chaves públicas oficiais, confere emissor, expiração, e-mail verificado e `aud` autorizado; cria/recupera a conta por `google_sub`.
- `GET /api/status`: retorna edição e saldo da data corrente de `America/Sao_Paulo`.
- `POST /api/consume`: registra consumo com `operationId` idempotente e atualização condicional do saldo no D1.
- `GET /api/health`: verificação simples do serviço.
- `POST /api/reward/intent` exige sessão Free e cria uma intenção válida por duas horas.
- `GET /api/reward/ssv` valida a assinatura do Google e grava a recompensa. A rota antiga de crédito direto foi removida.
- `GET /api/status?operationId=UUID` informa a data de crédito de uma intenção da própria conta.

O D1 é a fonte da licença. PRO_ADMIN_EMAILS não promove contas. Não aceite `edition`, `userId` ou quantidade de bônus enviados pelo cliente como autoridade.

## Preparação Cloudflare

1. Crie o Worker `photokairos-api` e o banco D1 `photokairos-db`.
2. Copie `wrangler.toml.example` para `wrangler.toml` e preencha o `database_id` real.
3. Configure `GOOGLE_CLIENT_ID_FREE`, `GOOGLE_CLIENT_ID_PRO`, `GOOGLE_CLIENT_ID_WEB` e `CORS_ORIGINS` como variáveis de texto. Use `https://fors4k3r-br.github.io,https://localhost` para permitir o PWA publicado e o WebView Android do Capacitor. Os três Client IDs são públicos; não os cadastre como secrets.
4. Cadastre o segredo `SESSION_SECRET` com pelo menos 32 caracteres aleatórios usando `wrangler secret put SESSION_SECRET`.
5. Confira o histórico com `npx wrangler d1 migrations list photokairos-db --remote` e aplique apenas as pendentes com `npx wrangler d1 migrations apply photokairos-db --remote`. A migração `0002` acrescenta os campos Google e as tabelas de eventos ao esquema-base legado.
6. Publique com `npx wrangler deploy`.

Não commite `wrangler.toml` com segredos. Mantenha `wrangler.toml.example` como modelo.

## Contratos

### `POST /api/auth/google`

Body: `{ "idToken": "<Google ID token>" }`.

Retorna `sessionToken`, `expiresIn` e `user` (`id`, `email`, `name`, `edition`). O token de sessão deve ser enviado nas demais rotas como `Authorization: Bearer <sessionToken>`.

### `GET /api/status`

Além da licença, data e contadores, retorna `accountId` e `reservedPhotos`. O saldo exclui reservas ativas. A virada do dia segue America/Sao_Paulo.

### Reserva e confirmação por foto

As rotas POST autenticadas abaixo recebem JSON com `operationId`, um UUID novo para cada tentativa de gravação. Repita o mesmo ID ao reenviar uma requisição sem resposta.

- `/api/reserve` verifica a licença. Para Pro, devolve unlimited sem evento. Para Free, reserva uma foto por até 15 minutos. O lote transacional D1 impede que duas solicitações obtenham o último crédito.
- `/api/commit` confirma uma reserva após a gravação validada, na data da reserva. Reenvios não repetem o débito.
- `/api/cancel` encerra a reserva sem débito após erro ou cancelamento. Eventos vencidos deixam de contar automaticamente, mesmo se o registro continuar pending.
- `/api/consume` continua aceitando operationId e photoCount para consumo direto, respeitando as reservas.

Se faltar rede após a gravação, o app interrompe o lote e guarda a ação e o UUID por conta para sincronização. Reservas vencidas não são debitadas retroativamente. Uma interrupção entre a gravação e o registro local da confirmação pode deixar uma foto sem débito. O servidor não consegue verificar diretamente gravações locais em clientes modificados. Uma nova exportação deliberada cria outro evento.

## Observações de segurança e escopo

- Não confiar em `X-User-Id`; a identidade vem da sessão assinada pelo Worker.
- A sessão é assinada com `SESSION_SECRET`; rotacione-a com planejamento, pois a troca invalida sessões existentes.
- A cota base é zero. Cada vídeo confirmado libera 10 fotos. Bônus serão sempre registrados pelo servidor e associados à data de São Paulo.
- Configure regras de rate limiting no Cloudflare antes de disponibilizar publicamente.

## Ativação do SSV em produção

Preserve o wrangler.toml local e o SESSION_SECRET. Em uma configuração nova substitua SEU_DATABASE_ID pelo ID do D1 de produção. Após backup, confira as migrações com `npx wrangler d1 migrations list photokairos-db --remote`. Se 0001 e 0002 já estiverem aplicadas, aplique as pendentes 0003, 0004 e 0005 com `npx wrangler d1 migrations apply photokairos-db --remote`. Não reaplique manualmente as anteriores.

Defina ADMOB_REWARDED_UNIT_ID_FREE em [vars] com a mesma unidade real completa ca-app-pub-…/… do GitHub. Configure também ADMOB_APP_ID_FREE no GitHub. O Worker não habilita intenções com a unidade de exemplo do Google. Verifique os bindings e o segredo de sessão antes de implantar. Configure a verificação do servidor na unidade recompensada com a URL HTTPS do Worker seguida de /api/reward/ssv, sem query adicional. O campo custom_data é o UUID gerado por anúncio. O valor do bônus é fixo no Worker. REWARD_WARNING_AT é o ponto de aviso ao cliente. Não há teto de vídeos. O saldo não passa para o dia seguinte. Após a 0003 ainda é necessária a 0004 para índices e histórico de licença e a 0005 para a transição de créditos. Não use a chave da sessão como dado do anúncio.

Confira reward_intents e reward_transactions por operation_id. As duas colunas quota_date distinguem criação e conclusão. A data de recebimento não determina a cota. O callback idêntico recebe 200 sem novo crédito. A chave pública do Google é mantida por até uma hora. A rota demo permanece isolada. O simulador do AdMob sem intenção válida não concede créditos.

O utilitário configurar-demo.mjs agora lê o ID real de wrangler.toml ou PHOTOKAIROS_PRODUCTION_D1_ID para impedir o uso do banco de produção na demo. O exemplo com placeholder não permite essa verificação sozinho.
