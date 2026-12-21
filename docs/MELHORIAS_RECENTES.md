# Documentação das Melhorias Recentes (`sgp-v4`)

Resumo das telas, fluxos e correções implementadas no frontend desktop/web em conjunto com a `api-sgp`.

---

## 1. Controle de Materiais & Análise de Consumo
- **Gestão de Materiais (`Admin → Materiais`, `src/pages/admin/GestaoMateriais.tsx`)**:
  - Campo **`Estoque mínimo (m)`** no cadastro/edição e coluna dedicada na listagem.
  - Badges de alerta (**`Zerado`** e **`Estoque baixo`**) e filtros rápidos (`Todos`, `Abaixo do mínimo`, `Zerados`).
  - Botão e modal **Ajustar Estoque** (`src/api/endpoints/resources.ts` → `adjustMaterialStock`) para entrada/saída rápida (`+/- metros`) ou definição exata de saldo com motivo opcional.
- **Card real no Admin (`src/pages/Admin.tsx`)**: consulta `/materiais/resumo-estoque` e destaca alertas de materiais zerados ou abaixo do mínimo.
- **Integração com SGE (`GestaoMateriais.tsx`, `OrderViewModal.tsx`)**: campo **ID do Produto no SGE** no cadastro de material e banner na Ficha de Pedido exibindo confirmação da baixa ou alerta com botão **Reenviar ao SGE**.
- **Fuso horário local (BRT) (`src/pages/MaterialAnalysis.tsx`, `src/store/pageCacheStore.ts`)**: presets (`Hoje`, `7 dias`, `30 dias`, `Este mês`, `Mês passado`) e estado inicial corrigidos para `getLocalDateString`, evitando avanço indevido de dia após as 21h BRT.

---

## 2. Ficha de Pedido & Histórico Real
- **Histórico real (`src/components/OrderDetails.tsx`, `src/api/endpoints/orders.ts`)**: conectado ao endpoint `GET /pedidos/{id}/historico` (removido o stub vazio de `services/api.ts`), exibindo autor, data/hora e campos traduzidos (`Antes → Depois`).
- **Vínculos bidirecionais de Reposição (`src/components/OrderViewModal.tsx`)**:
  - Banner quando a ficha **é uma reposição** (origem, cortesia, motivo, status e botão para abrir o pedido original).
  - Banner quando o pedido **possui reposições vinculadas** (`REP-X`, status e botão para abrir a ficha).
- **PDF de Produção (`src/pdf/groupOrders.ts`, `src/components/pdf/FichaProducaoPDF.tsx`)**: marca automaticamente `is_reposicao` e destaca fichas de reposição na impressão.

---

## 3. Reposições
- **Modal de criação (`src/components/modals/OrderReplacementModal.tsx`)**: motivo obrigatório com presets, campo opcional de **nova previsão de entrega** e **seleção parcial de itens** (evita clonar todos os itens quando apenas parte deu defeito).
- **Painel de Reposições (`Admin → Reposições`, `src/pages/admin/GestaoReposicoes.tsx`)**: contadores reais (`Abertas`, `Atrasadas`, `Concluídas`, `Total`), filtro por status, transição rápida de status e abertura direta da ficha original ou de reposição.

---

## 4. Expedição (`src/pages/Expedicao.tsx`)
- **Correção `HTTP 422`**: `fetchOrdersPaginated` limita `limit` ao teto de `1000` da API (`src/api/endpoints/orders.ts`).
- **Fila offline (`src/utils/expedicaoQueue.ts`, `src/hooks/useExpedicaoQueue.ts`)**: expedições e reversões feitas sem rede ficam salvas no `localStorage` e são reenviadas automaticamente ao reconectar, focar a janela ou a cada 30s.
- **Estado sincronizado com servidor**: lote usa `batchUpdateStatus(..., { expedicao: true })` e desfazer grupo usa `batchUndoExpedition` (`/pedidos/batch-desfazer-expedicao`); `Expedidos Hoje` usa `data_expedicao` convertida ao fuso local (`utcToLocalDateString`) com virada automática à meia-noite (`useToday`).
- **Operação na fila**: seleção múltipla, confirmação quando há itens não prontos na produção, exclusão de cancelados e destaque para fichas de `Reposição`.

---

## 5. Administração, Auditoria, Backups, Login & Realtime
- **Trilha de Auditoria (`Admin → Trilha de Auditoria`, `src/pages/admin/GestaoAuditoria.tsx`)**: consulta `/admin/audit` com filtros por resultado, ação e usuário, paginação incremental e card com contagem de alertas no Admin.
- **Gestão de Backups (`Admin → Backups do Banco`, `src/pages/admin/GestaoBackups.tsx`)** + **`AdminStatusBanner`**: criação manual, verificação de integridade, download, botão **Testar Restauração** e alertas de backup desatualizado/falho.
- **Login (`src/pages/Login.tsx`)**: proteção `noUppercase` no campo de senha ao revelar o texto e atalho **`Servidor: ... (trocar)`** no rodapé.
- **WebSocket (`src/hooks/useOrderEvents.ts`)**: reconciliação incremental via `updated_since` ao reconectar após queda de conexão.

---

## 6. Tela Unificada de Materiais & Integração SGE
- **Menu e abas (`src/pages/Dashboard.tsx`, `src/pages/MaterialAnalysis.tsx`)**: o item lateral **Análise Materiais** passou a se chamar **Materiais** (`/dashboard/materiais`), unificando **Análise de Consumo** e **Gestão e Estoque** (para administradores).
- **Gestão e Estoque (`src/pages/admin/GestaoMateriais.tsx`)**:
  - Card de status da integração SGE com checkbox **Descontar automaticamente ao criar/confirmar cada pedido** (quando desmarcado, opera em **Modo Fechamento Diário**).
  - Botão **Descontar gastos do dia** com prévia consolidada por data e envio em lote único ao SGE.
  - Botões **Importar do SGE** (modal seletivo pré-marcando apenas materiais de produção e ocultando `TINTA`/`AVIAMENTO`/`OUTROS` por padrão), **Sincronizar saldos** e **Histórico SGE** (com botão **Reenviar pendentes** em lote e selo **Estorno pendente**).
  - Vínculo rápido por linha (**Vincular SGE**) com lista pesquisável e multi-seleção de fornecedores SGE (`SGE #ID (+N)`), permitindo escolher o fornecedor na hora do **Fechamento Diário**.
  - Coluna **Regra de Baixa** e seção **Regra de Abatimento do Estoque** (`m²`, `Metro linear (bobina)`, `Por unidade`, margem de perda `%` e **Simulador** em tempo real).
  - Filtro por tipo, paginação (15 itens/página + cabeçalho fixo) e seleção múltipla com checkboxes para **Excluir selecionados** em lote.
- **Ficha de Pedido (`src/components/OrderViewModal.tsx`)**: banner com o status da integração SGE, alerta **Estorno pendente no SGE** para pedidos cancelados após a baixa e botão **Reenviar ao SGE** em caso de erro.

---

## 7. Nota Fiscal via Omie (NF-e de Produto)
- **Dados Fiscais em Clientes (`src/pages/Clientes.tsx`)**: adicionados campos opcionais `CPF/CNPJ`, `E-mail (NF-e)`, `Endereço`, `Número`, `Bairro` e `Inscrição Estadual` (com preenchimento automático de endereço/bairro via ViaCEP).
- **Ficha de Pedido (`src/components/OrderViewModal.tsx`)**: card **Nota Fiscal (Omie)** com botões **Emitir NF no Omie**, **Atualizar NF** e **Abrir DANFE**, além de exibição do número da NF-e e chave de acesso.

