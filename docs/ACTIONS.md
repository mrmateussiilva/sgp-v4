# Sistema de Actions (Frontend — `sgp-v4`)

Documentação das melhorias aplicadas no módulo **Actions (Beta)** na branch `chore/simplificacao`.

---

## 1. Controle de Acesso

- O usuário possui o atributo `canUseActions` (`can_use_actions` vindo do backend no login), armazenado em [`src/store/authStore.ts`](../src/store/authStore.ts).
- **Quem pode acessar e gerenciar Actions**: administradores (`isAdmin`) ou usuários com `canUseActions === true`.
- **Onde conceder a permissão**: apenas administradores, em **Admin → Gestão de Usuários** ([`src/pages/admin/GestaoUsuarios.tsx`](../src/pages/admin/GestaoUsuarios.tsx)) marcando *"Permitir acesso e gestão de Actions (Beta)"*.
- A sidebar ([`src/pages/Dashboard.tsx`](../src/pages/Dashboard.tsx)) mantém o rótulo `Actions (Beta)` e só exibe o item para quem tem permissão; as rotas `/dashboard/actions` são protegidas por `<ProtectedRoute requireActionsPermission>`.
- Usuários sem permissão de gerenciar Actions continuam recebendo normalmente os alertas visuais direcionados ao seu **setor**.

---

## 2. Sincronização Multi-PC e Filtro por Setor

- [`src/api/endpoints/actions.ts`](../src/api/endpoints/actions.ts) + [`src/store/actionStore.ts`](../src/store/actionStore.ts): regras e logs são persistidos no backend (`api-sgp`) com fallback local se offline. Regras padrão excluídas não voltam mais ao recarregar.
- [`src/services/actionRealtimeService.ts`](../src/services/actionRealtimeService.ts): iniciado no `Dashboard.tsx`, escuta o WebSocket (`ordersSocket`) para:
  - Recarregar regras automaticamente ao receber `actions_rules_updated`.
  - Disparar regras para `order_created`, `order_updated`, `stage_changed` (`changed_stages`), `status_changed` e `order_deleted` originados em **qualquer PC**.
  - Cancelar timers pendentes se uma etapa for desmarcada em outro PC (`unchecked_stages`).
- [`src/services/actionEngine.ts`](../src/services/actionEngine.ts):
  - **Filtro `targetSetores`**: efeitos visuais (`notify_bell`, `prompt_print_ficha`, `check_stock`) só disparam se o setor do usuário logado estiver na lista (vazio = todos os setores).
  - **Delay individual por regra**: cada regra aguarda seu próprio `delaySeconds` em paralelo.
  - **Separação client vs server**: efeitos de dados/externos (`set_priority_high`, `deduct_stock`, `webhook`) rodam 1x no backend em eventos reais, evitando duplicidade e CORS (no modo **Simulador** continuam simulando normalmente).

---

## 3. Modularização da UI

[`src/pages/ActionsPage.tsx`](../src/pages/ActionsPage.tsx) foi reduzida de 1.439 para ~215 linhas e dividida em:
- `src/components/actions/constants.ts`: labels, variáveis de template e setores.
- `src/components/actions/RuleCard.tsx`: card da regra com badges de gatilho, condições, efeitos e setores destino.
- `src/components/actions/RuleEditorDialog.tsx`: modal de criação/edição com seletor multi-setor de destinatários.
- `src/components/actions/ActionSimulatorTab.tsx`: simulador interativo sem impacto em produção.
- `src/components/actions/ActionLogsTab.tsx`: histórico compartilhado de execuções.

---

## 4. CI Automatizado (GitHub Actions)

O workflow [`.github/workflows/frontend-ci.yml`](../.github/workflows/frontend-ci.yml) foi atualizado para rodar automaticamente em `push` (`main`, `chore/**`, `feat/**`, `fix/**`), `pull_request` e `workflow_dispatch`:
1. `pnpm install --frozen-lockfile`
2. `pnpm test --run` (suíte Vitest completa, incluindo `src/tests/services/actionEngine.test.ts`)
3. `pnpm run build` (`tsc && vite build`)

