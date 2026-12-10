# Plano 001 — Tornar confiáveis o registro e a abertura do push no Android

**Prioridade:** P1 · **Esforço:** M · **Risco:** médio · **Categoria:** correção · **Dependências:** nenhuma.  
**Base:** Chatwoot Mobile 4.11.6, commit `dd57dc32`, 2026-12-04. **Status:** ver [índice](./README.md).

Execute em worktree isolado. Antes de editar, rode o comando de drift abaixo e compare os trechos deste plano com o código atual. Não faça commit, push ou publicação sem autorização. A execução não exige contexto de conversa anterior.

## Resultado esperado

O Android registra o token FCM da sessão atual, recupera uma falha transitória e substitui o token quando o Firebase o rotaciona. Tocar num push válido abre a conversa da conta correta, com o app fechado ou em segundo plano. Um payload inválido não dispara navegação nem derruba o app. O handler de segundo plano não registra payload, título, corpo, credenciais ou token.

## Estado atual e contratos

- `src/navigation/tabs/Tabs.tsx:59–88`: a montagem chama `askForPermissions(inboxesLoaded)`; depois da permissão e de `runCallReadiness()`, esse callback chama `dispatch(settingsActions.saveDeviceDetails())`. Não existe listener de `onTokenRefresh`. A permissão do Android controla a exibição, não deve impedir o registro FCM: chamadas nativas compartilham o transporte.
- `src/store/settings/settingsActions.ts:91–132`: `saveDeviceDetails` coleta metadados, espera 1 s, lê o token via `getToken(getMessaging())`, envia `subscription_type: 'fcm'` com o `device_id` atual e retorna `{ fcmToken }`. `settingsSlice.ts:95–102` grava esse valor no sucesso e limpa no erro. Não use a presença do valor persistido como prova de registro na sessão corrente: `src/store/index.ts:53–57` preserva `settings` no logout.
- `src/store/settings/settingsService.ts:38–52` e `src/services/APIService.ts:15–20,87–100`: POST/DELETE em `api/v1/notification_subscriptions`, escopo de usuário/instalação, não da conta ativa. O builder do servidor faz upsert de FCM por `device_id` tanto [na versão mínima suportada](https://github.com/chatwoot/chatwoot/blob/v3.13.0/app/builders/notification_subscription_builder.rb) quanto [no upstream atual](https://github.com/chatwoot/chatwoot/blob/develop/app/builders/notification_subscription_builder.rb). Preserve a forma do corpo atual e o identificador; rotação não exige DELETE do token antigo.
- `src/screens/settings/SettingsScreen.tsx:266–275`: logout manual remove o token selecionado no render e o token VoIP antes de executar `logout()`. `APIService.ts:131–133` também dispara logout em caso de 401. O fluxo de registro deve parar em ambos os casos, sem tentar registrar token sob outra sessão.
- `src/navigation/index.tsx:36–40,118–189`: `getInitialURL()` prioriza `Linking.getInitialURL()` e SSO antes de consultar `getInitialNotification`. `subscribe()` recebe links do sistema e toques de `onNotificationOpenedApp`. Os dois ramos FCM repetem parse, normalização e montagem da rota. O handler de segundo plano hoje faz `console.log('Message handled in the background!', remoteMessage)` para pushes comuns.
- `src/utils/pushUtils.ts:25–81`: o parser aceita FCM HTTP v1 (`data.payload` com `data.notification` interno) e legado (`data.notification` direto). `transformNotification` converte chaves, não valida estrutura. O roteamento lê `primaryActor.id` para `Conversation` e `primaryActor.conversationId` para `Message`. Só a ausência de `accountId` permite fallback para a conta ativa, necessário para servidores antigos.
- `src/utils/accountUtils.ts:39–79`: `resolveAccountSwitch` retorna `null` tanto para a conta atual quanto para uma conta sem acesso. `switchAccount` retorna `false` se uma chamada impedir a troca. Não altere essas funções: valide a conta do push antes de entregar o link e preserve o caminho de troca existente.
- Padrões do repo: handlers Firebase modulares com cleanup, como em `src/screens/call/hooks/useRingingSync.ts:72–105`; estado/efeitos via Redux Toolkit; specs Jest colocados no diretório `specs` mais próximo. Não importe a implementação de chamadas para executar o registro de mensagens.

## Escopo

**Editar somente:**

- `src/hooks/useAndroidPushRegistration.ts` e `src/hooks/specs/useAndroidPushRegistration.spec.tsx` (novos).
- `src/navigation/tabs/Tabs.tsx`, `src/navigation/index.tsx` e `src/navigation/specs/pushNavigation.spec.tsx` (spec novo).
- `src/store/settings/settingsActions.ts`, `src/store/settings/settingsService.ts`, `src/store/settings/settingsSlice.ts`, `src/store/settings/specs/settingsActions.spec.ts`.
- `src/services/APIService.ts` e spec do interceptor, caso necessário para cercar o POST FCM Android sem alterar as demais rotas.
- `src/screens/settings/SettingsScreen.tsx`, `src/utils/pushUtils.ts`, `src/utils/specs/pushUtils.spec.ts` e `plans/README.md` (status ao finalizar).

**Fora do escopo:** telas de permissões ou preferências, caixa interna, distintivos, alertas em primeiro plano, canais, manifest, código nativo de chamadas, APNs/VoIP, servidor, dependências e atualização de SDK. Preserve o registro iOS, inclua-o apenas na regressão da rota compartilhada e não mude o comportamento de links externos ou SSO.

## Comandos

Rode na raiz do checkout. `pnpm` deve respeitar a versão declarada em `package.json`. Em worktree descartável, use `pnpm install --frozen-lockfile` se faltarem dependências; o lockfile deve permanecer intacto.

```sh
git diff --stat dd57dc32..HEAD -- src/hooks/useAndroidPushRegistration.ts src/hooks/specs/useAndroidPushRegistration.spec.tsx src/navigation/tabs/Tabs.tsx src/navigation/index.tsx src/navigation/specs/pushNavigation.spec.tsx src/store/settings/settingsActions.ts src/store/settings/settingsService.ts src/store/settings/settingsSlice.ts src/store/settings/specs/settingsActions.spec.ts src/screens/settings/SettingsScreen.tsx src/services/APIService.ts src/services/specs src/utils/pushUtils.ts src/utils/specs/pushUtils.spec.ts plans/README.md
pnpm test --runInBand --runTestsByPath src/hooks/specs/useAndroidPushRegistration.spec.tsx src/store/settings/specs/settingsActions.spec.ts src/utils/specs/pushUtils.spec.ts src/navigation/specs/pushNavigation.spec.tsx src/utils/specs/switchAccountDuringCall.spec.ts src/services/specs/APIService.spec.ts
pnpm exec eslint src/hooks/useAndroidPushRegistration.ts src/hooks/specs/useAndroidPushRegistration.spec.tsx src/navigation/tabs/Tabs.tsx src/navigation/index.tsx src/navigation/specs/pushNavigation.spec.tsx src/store/settings/settingsActions.ts src/store/settings/settingsService.ts src/store/settings/settingsSlice.ts src/store/settings/specs/settingsActions.spec.ts src/screens/settings/SettingsScreen.tsx src/utils/pushUtils.ts src/utils/specs/pushUtils.spec.ts src/services/APIService.ts src/services/specs/APIService.spec.ts
```

O drift não deve mostrar mudanças relevantes nos contratos. As seis suítes Jest devem passar, incluindo vinculação da sessão e 401 tardio; ESLint deve sair com código 0.

## 1. Sincronizar o registro Android com a sessão

1. Ligue `useAndroidPushRegistration` em `Tabs`. Quando houver sessão autenticada e instalação definida, assine `onTokenRefresh(getMessaging(), ...)` antes da leitura inicial. Mantenha o `saveDeviceDetails()` atual em `askForPermissions` apenas no iOS; preserve `checkNotifications`, `requestNotifications` e `runCallReadiness` nas duas plataformas.
2. Extraia em `settingsActions.ts` a operação que coleta metadados e salva um token conhecido. Use-a a partir de um thunk Android que receba o token por closure, sem colocá-lo em `meta.arg` de uma action. Preserve a leitura, a espera e o contrato iOS do thunk existente. Após falha Android, não apague o último token **confirmado para a sessão corrente**; não confunda um valor persistido com confirmação da sessão atual. Aplique timeout de 10 s só ao POST Android pelo `SettingsService`. Capture apenas uma classificação de erro sem corpo da requisição, token ou headers.
3. Identifique a sessão pela instalação e sessão autenticada, não pelo ID da conta ativa. Um novo login do mesmo usuário é outra sessão. Confira a sessão antes do POST e antes de publicar o resultado. No `APIService`, aceite uma guarda opcional, passada só no POST Android: valide-a antes de ler credenciais/URL e antes de tratar a resposta, inclusive 401. Use `CanceledError` se a guarda falhar; não exponha credenciais em configuração, ações novas ou diagnóstico. Permita um POST por vez, inclusive na transição entre sessões. Se chegar outro token, guarde apenas o mais novo. Descarte a leitura inicial atrasada após `onTokenRefresh`. Ignore repetição do último token confirmado na mesma sessão.
4. Após falha transitória (rede, 408, 429 ou 5xx), deixe o token pendente e tente novamente na próxima transição de segundo plano para ativo, ou em novo evento de token. Se a falha foi na leitura inicial do Firebase, refaça a leitura nesse retorno. Não use polling nem timers de retry. Não reenvie uma falha HTTP permanente em cada retorno; um token novo ou sessão nova inicia nova tentativa.
5. No logout manual, encerre a entrada de trabalho antes do DELETE. Aguarde o POST já iniciado e remova o último token confirmado **daquela sessão**; preserve o DELETE VoIP. Se o POST falhar, use o token confirmado anterior, se houver; não faça DELETE com token vazio. Em qualquer saída de sessão, solte os listeners e impeça conclusões atrasadas de sobrescrever o Redux ou de agendar outro POST. Não considere cancelamento do cliente prova de que o servidor não aplicou um POST: valide a ordem final no servidor de teste.

**Verificação:** `pnpm test --runInBand --runTestsByPath src/hooks/specs/useAndroidPushRegistration.spec.tsx src/store/settings/specs/settingsActions.spec.ts` deve aprovar: token inicial, rotação durante leitura e POST, repetição, recuperação no próximo retorno, falha permanente, troca de conta sem POST, troca de sessão, ordem POST/DELETE no logout e limpeza dos listeners. Use promessas controladas, mocks de `AppState`/Firebase e as convenções de mocks do spec de settings. Asserte o token realmente enviado e o estado final, não só a presença de listeners. Inclua o caso iOS sem inscrição Android duplicada.

## 2. Unificar a abertura do push e remover o log de conteúdo

1. Em `pushUtils.ts`, ofereça uma única entrada para converter uma mensagem FCM em link de conversa. Reuse o parser e a lista de tipos atual; trate o resultado do parse como não confiável. Após normalizar as chaves, valide `primaryActor`, o discriminador `Conversation`/`Message` e os IDs de conta, de conversa e do ator antes de interpolá-los. Aceite inteiros positivos seguros e strings decimais que representem esses inteiros; rejeite IDs inválidos. Para o ator `Message`, nunca confunda o ID da mensagem com o da conversa. Se a conta estiver ausente, use a conta ativa; se for explícita e inválida, descarte o push.
2. Use o mesmo resolvedor em `getInitialURL` e `onNotificationOpenedApp`. Passe a instalação, a conta ativa e a lista de contas da sessão **atuais no instante do evento**. Não produza um link quando não houver sessão autenticada, conta utilizável ou acesso à conta explícita. Deixe `getStateFromPath` fazer a troca existente, inclusive a recusa durante chamada, e preserve a precedência de links/SSO. Ignore pushes de chamada no resolvedor de conversa.
3. Remova o log de `remoteMessage`. Preserve o registro do handler de segundo plano: ele conclui sem efeitos para pushes comuns que não exigem trabalho JS, e o código nativo continua responsável por chamadas. Não passe a gerar notificação local. Isso evitará duplicar a exibição feita pelo FCM e mudar o contrato nativo nesta entrega.

**Verificação:** `pnpm test --runInBand --runTestsByPath src/utils/specs/pushUtils.spec.ts src/navigation/specs/pushNavigation.spec.tsx src/utils/specs/switchAccountDuringCall.spec.ts` deve aprovar casos HTTP v1 e legado, payload incompleto mesmo com JSON válido, ID inválido, `Message` versus `Conversation`, fallback de conta legada, conta explícita permitida ou inacessível, ausência de sessão, troca bloqueada por chamada, link/SSO prioritário e equivalência de rota nos dois estados de abertura. No spec de navegação, capture as opções reais de `linking` com um mock do container e alimente os dois callbacks Firebase; não passe valores privados. `rg -n 'Message handled in the background!|console\..*remoteMessage' src/navigation/index.tsx` deve sair com código 1, sem saída.

## 3. Validar num Android de teste

Use build de desenvolvimento ligada ao Firebase e ao servidor de homologação, com dois usuários de teste, sendo um membro de duas contas. No worktree, com a configuração de teste disponível, `pnpm run:android` deve abrir a seleção de aparelho e instalar a build; `adb devices -l` deve mostrar o aparelho conectado. Não use credenciais ou pedidos de push de produção. Use mensagens geradas pelo Chatwoot, não uma notificação local fabricada.

| Cenário | Evidência de aceite |
| --- | --- |
| Login, token rotacionado e logout | A assinatura FCM mantém o mesmo identificador de aparelho, fica com o token novo e é removida no logout. Nenhum valor de token aparece no relatório. Com rede interrompida durante registro e retomada antes de voltar ao app, o retorno conclui o registro. A rotação pode ser induzida via instrumentação de teste do SDK fora do diff. |
| Segundo plano e app retirado dos recentes, sem `force-stop` | Uma mensagem gera um aviso. O toque abre a conversa esperada em ambos os estados, inclusive para outra conta acessível. |
| App aberto | O evento da mensagem chega ao fluxo existente da caixa interna, sem novo banner local nem duplicata introduzida por esta mudança. |
| Android 13+, permissão negada e reativada | Enquanto bloqueado, não aparece aviso do sistema. Após reativar, a próxima mensagem chega sem novo login. |
| Chamada e mensagem no mesmo aparelho | A chamada toca no canal nativo; encerrar ou cancelar a chamada não remove o aviso comum. |

Registre resultado, versão do Android, versão do servidor e logs redigidos. Se faltar Firebase, servidor ou aparelho, separe os gates automatizados entregues da validação de dispositivo pendente; não reivindique entrega real verificada.

## Aceite e condições de parada

- [ ] As seis suítes e o ESLint do bloco **Comandos** passam após a última mudança.
- [ ] O teste de ausência de log de conteúdo passa, e nenhum diagnóstico novo registra payload, token ou credencial.
- [ ] Os cenários Android acima têm evidência observada; divergências deixam o plano bloqueado, não concluído.
- [ ] `git status --short` mostra apenas os arquivos em escopo; atualizar o status em `plans/README.md`.

Pare e reporte se houver drift de contrato, se o servidor de destino não fizer upsert FCM por `device_id`, se o background do SDK se comportar de forma diferente ao preservar o handler, ou se a correção exigir alteração em chamadas nativas/backend. Pare se um gate falhar duas vezes após uma correção plausível; anote o comando e o erro exato.

**Para revisão futura:** o endpoint é de usuário/instalação, mas a rota de conversa é de conta. Não use a conta ativa para deduplicar registro nem para redirecionar push explicitamente endereçado a outra conta. A descoberta de entrega no Android não substitui os testes de ciclo de sessão e ordenação do token.
