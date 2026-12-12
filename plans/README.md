# Planos de implementação — Notificações Android

Ordem recomendada para Chatwoot Mobile 4.11.6, auditado no commit `dd57dc32`. Leia o plano inteiro antes de executar; este índice é a fonte de status.

| Plano | Prioridade | Esforço | Depende de | Status |
| --- | --- | --- | --- | --- |
| [001 — Confiabilidade do push Android](001-confiabilidade-push-android.md) | P1 | Médio | — | BLOCKED — código integrado; entrega FCM real pendente |
| [002 — Sincronização de leitura da caixa](002-sincronizar-leitura-da-caixa.md) | P1 | Médio | — | BLOCKED — código integrado; aceite de ponta a ponta pendente |
| [003 — Recuperação de mensagens após reconexão](003-recuperar-mensagens-apos-reconexao.md) | P1 | Médio | — | BLOCKED — código integrado; queda isolada do WebSocket no aparelho pendente |
| [004 — Cartões Android por conversa](004-cartoes-android-por-conversa.md) | P1 | Médio | 001–003, código integrado | BLOCKED — entrega Firebase/Hub e aceite em homologação pendentes |
| [005 — Modo chat compacto (estilo WhatsApp)](005-modo-chat-compacto.md) | P2 | Médio | — | DONE — revisado; branch `advisor/005-modo-chat-compacto` (`b2b916d7`, worktree `/tmp/cw-005`) aguardando merge e aceite visual no Android |
| [006 — Inbox: limpar lidas e toasts falsos](006-inbox-limpar-lidas.md) | P1 | Pequeno | — | DONE — revisado (1 rodada: recarrega a paginação após a limpeza); branch `advisor/006-inbox-limpar-lidas` (`5ef8ded7`, worktree `/tmp/cw-006`) aguardando merge e aceite no Android |
| [007 — Store do chat e tempo real](007-chat-store-realtime.md) | P1 | Grande | — | DONE — revisado; 9 achados (PERF-13 só investigado) |
| [008 — Janela de mensagens e recuperação](008-chat-message-window.md) | P1 | Médio | 007 | DONE — revisado; CHAT-18 só investigado |
| [009 — Compositor, anexos e participantes](009-chat-composer.md) | P1 | Médio | — | DONE — revisado; nota privada não vira pública ao reabrir a janela |
| [010 — Renderização, áudio e mídia](010-chat-media-render.md) | P2 | Médio | — | DONE — revisado; PERF-12 e PERF-14 só investigados |
| [011 — Robustez do Inbox](011-inbox-robustez.md) | P1 | Médio | 006 | DONE — revisado; INBOX-10 só investigado; página do servidor confirmada em 15 |
| [012 — Listas, contato e busca](012-listas-contato-busca.md) | P2 | Médio | — | DONE — revisado; PERF-15 só investigado |
| [013 — Sessão, troca de conta e push](013-sessao-conta-push.md) | P1 | Grande | — | DONE — revisado (1 rodada: falha na troca de conta volta para a conta confirmada); ordem nativa de logout e VoIP iOS só com mocks |
| [014 — Módulo nativo de chamadas Android](014-modulo-chamadas-android.md) | P3 | Médio | — | DONE — revisado; Kotlin não compilado, exige build no aparelho; APP-20 só investigado |

Os planos 001–004 estão integrados em `develop` a partir de `334de3a6` e publicados no [PR mobile #1304](https://github.com/chatwoot/chatwoot-mobile-app/pull/1304). A parte opt-in do servidor está no [PR Chatwoot #16968](https://github.com/chatwoot/chatwoot/pull/16968), commit `0c9630466b`; nenhum dos PRs entrou no upstream. No recorte dos PRs: 98 testes Jest em 16 suítes, ESLint, compilação isolada do renderer Kotlin e contrato Ruby/FCM passaram; RSpec no Rails e envio real não foram validados. O APK piloto sem Firebase foi testado no M35 e não valida o transporte FCM; para os limites e o roteiro do piloto, veja o [runbook XLinx](../scripts/xlinx/README.md).

Status: `TODO`, `IN PROGRESS`, `DONE`, `BLOCKED` ou `REJECTED`. Nas duas últimas situações, inclua o motivo na linha do plano.

## Decisões de escopo

- Não trocar Firebase, instalar outro SDK nem recriar o canal `default`: o trabalho identificado está no registro, na navegação e no log. Recriar um canal pode alterar a relação com as preferências que o usuário já definiu no Android.
- Paginação da caixa e diagnóstico de permissão são independentes. Alertas em primeiro plano e chamadas nativas exigem validação separada.
- Com mensagens ainda travando, execute 003 primeiro. Os planos 001 e 003 compartilham `Tabs.tsx`; os planos 002 e 003 compartilham `actionCable.ts`. Evite aplicar esses trechos em paralelo e aproveite o mesmo sinal de reconexão para a caixa.

## Rodada de correções de 2026-12-10

Base: branch `advisor/integracao` (`43eb5f90` = develop + 005 + 006; 116 suítes / 852 testes). Os planos 007–014 cobrem todos os achados de bug e desempenho da auditoria, exceto INBOX-01, INBOX-08 e PERF-05, já resolvidos no 006. Cada plano roda em `/tmp/cw-NNN` na branch `advisor/NNN-*`; o 008 depende do 007 porque edita o mesmo store. Ficaram fora desta rodada os achados de segurança, dívida técnica, dependências, testes e DX.

Resultado: `develop` em `e092e390` (fast-forward de `advisor/integracao`) com 005–014 e a variante Chatwoot XLinx (`xlinx/build`: watcher local, marca, build sem FCM e `scripts/xlinx/build-apk.sh`). Jest: 146 suítes e 1016 testes aprovados. ESLint sem erro nos arquivos alterados e nenhum diagnóstico novo de TypeScript em código de produção. Falta o aceite no Android.
