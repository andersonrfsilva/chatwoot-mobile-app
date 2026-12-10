# Planos de implementação — Notificações Android

Ordem recomendada para Chatwoot Mobile 4.11.6, auditado no commit `dd57dc32`. Leia o plano inteiro antes de executar; este índice é a fonte de status.

| Plano | Prioridade | Esforço | Depende de | Status |
| --- | --- | --- | --- | --- |
| [001 — Confiabilidade do push Android](001-confiabilidade-push-android.md) | P1 | Médio | — | BLOCKED — aguardando Android compatível e Firebase de teste |
| [002 — Sincronização de leitura da caixa](002-sincronizar-leitura-da-caixa.md) | P1 | Médio | — | BLOCKED — aguardando Android compatível e servidor de teste |
| [003 — Recuperação de mensagens após reconexão](003-recuperar-mensagens-apos-reconexao.md) | P1 | Médio | — | BLOCKED — aguardando Android compatível e servidor de teste |
| [004 — Cartões Android por conversa](004-cartoes-android-por-conversa.md) | P1 | Médio | 001–003, código integrado | BLOCKED — APK, Firebase/Hub e aceite Android em homologação pendentes |

Plano 004 implementado sobre os três anteriores em `/tmp/chatwoot-grouped.CYIWyn/mobile`. O patch opt-in fica em `scripts/chatwoot-server/` nesse checkout. Verificação: 98 testes Jest em 16 suítes (incluindo push recebido durante a leitura); ESLint em 12 arquivos; TypeScript sem diagnóstico novo; compilação isolada do renderer Kotlin contra SDK 36 e contrato Ruby com serialização do FCM aprovados. Nenhum APK completo foi gerado e nenhum servidor foi alterado.

Status: `TODO`, `IN PROGRESS`, `DONE`, `BLOCKED` ou `REJECTED`. Nas duas últimas situações, inclua o motivo na linha do plano.

Os três planos foram implementados e integrados no checkout isolado `/tmp/chatwoot-notifications.XcYb4D/integrado`, sem commit ou merge. Jest: 16 suítes, 93 testes aprovados. ESLint: 41 arquivos aprovados. TypeScript: nenhum diagnóstico novo nos 27 arquivos de produção alterados; seis diagnósticos já existiam na base. O aparelho conectado tem API 19; o app requer API 24 ou superior. O aceite em dispositivo e homologação continua pendente.

## Decisões de escopo

- Não trocar Firebase, instalar outro SDK nem recriar o canal `default`: o trabalho identificado está no registro, na navegação e no log. Recriar um canal pode alterar a relação com as preferências que o usuário já definiu no Android.
- Paginação da caixa e diagnóstico de permissão são independentes. Alertas em primeiro plano e chamadas nativas exigem validação separada.
- Com mensagens ainda travando, execute 003 primeiro. Os planos 001 e 003 compartilham `Tabs.tsx`; os planos 002 e 003 compartilham `actionCable.ts`. Evite aplicar esses trechos em paralelo e aproveite o mesmo sinal de reconexão para a caixa.
