import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { actionsApi, CreateActionRuleInput } from '@/api/endpoints/actions';
import { useAuthStore } from '@/store/authStore';
import {
  ActionExecutionLog,
  AutomationRule,
} from '@/types/actions';
import { logger } from '@/utils/logger';

const MAX_LOGS = 100;

export const DEFAULT_AUTOMATION_RULES: AutomationRule[] = [
  {
    id: 'rule-stock-check-on-create',
    name: 'Verificar Estoque ao Criar Pedido',
    description:
      'Quando um novo pedido é criado, calcula a metragem de tecido/material consumida pelos itens e alerta se o estoque disponível estiver abaixo do limite mínimo.',
    enabled: true,
    trigger: 'order_created',
    delaySeconds: 6,
    targetSetores: [],
    conditions: [],
    effects: [
      {
        id: 'eff-stock-check-1',
        type: 'check_stock',
        stockMinThreshold: 20,
        notifyOnlyOnLowStock: true,
        targetMaterialName: '',
        notificationTitle: '📦 Verificação de Estoque — Pedido #{numero}',
        notificationMessage:
          'Pedido #{numero} ({cliente}) verificado no estoque de materiais.',
      },
    ],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    executionCount: 0,
    lastExecutedAt: null,
  },
  {
    id: 'rule-expedicao-retirada',
    name: 'Pedido Pronto (Retirada) → Alertar Balcão/Expedição',
    description:
      'Quando a etapa "Pronto" é marcada em um pedido cuja forma de envio contém "RETIRADA", envia uma notificação imediata no sino e na tela.',
    enabled: true,
    trigger: 'stage_changed',
    triggerStage: 'pronto',
    delaySeconds: 6,
    targetSetores: ['expedicao', 'vendas', 'admin'],
    conditions: [
      {
        id: 'cond-retirada-1',
        field: 'forma_envio',
        operator: 'contains',
        value: 'RETIRADA',
      },
    ],
    effects: [
      {
        id: 'eff-notify-retirada-1',
        type: 'notify_bell',
        notificationTitle: '🏪 Pronto para Retirada: #{numero}',
        notificationMessage:
          'O pedido #{numero} do cliente {cliente} está PRONTO aguardando retirada no balcão!',
      },
    ],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    executionCount: 0,
    lastExecutedAt: null,
  },
  {
    id: 'rule-same-day-urgent',
    name: 'Entrega no Mesmo Dia → Prioridade ALTA Automática',
    description:
      'Se um pedido for criado com data de entrega igual à data de entrada (mesmo dia), altera automaticamente a prioridade para ALTA e emite alerta de urgência.',
    enabled: false,
    trigger: 'order_created',
    delaySeconds: 6,
    targetSetores: [],
    conditions: [
      {
        id: 'cond-sameday-1',
        field: 'entrega_mesmo_dia',
        operator: 'equals',
        value: 'true',
      },
    ],
    effects: [
      {
        id: 'eff-priority-high-1',
        type: 'set_priority_high',
      },
      {
        id: 'eff-notify-urgent-1',
        type: 'notify_bell',
        notificationTitle: '🚨 URGENTE (Entrega Hoje): Pedido #{numero}',
        notificationMessage:
          'Pedido #{numero} ({cliente}) tem entrega para HOJE! Prioridade ajustada para ALTA.',
      },
    ],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    executionCount: 0,
    lastExecutedAt: null,
  },
  {
    id: 'rule-financeiro-print-ficha',
    name: 'Financeiro Liberado → Sugerir Impressão da Ficha',
    description:
      'Quando o Financeiro libera um pedido, exibe um alerta com atalho rápido (ou abre a pré-visualização automaticamente) para imprimir a Ficha de Produção.',
    enabled: true,
    trigger: 'stage_changed',
    triggerStage: 'financeiro',
    delaySeconds: 6,
    targetSetores: ['impressao', 'conferencia', 'admin'],
    conditions: [],
    effects: [
      {
        id: 'eff-print-ficha-1',
        type: 'prompt_print_ficha',
        autoOpenPrintModal: false,
        notificationTitle: '🖨️ Ficha Liberada para Impressão — Pedido #{numero}',
        notificationMessage:
          'O Financeiro liberou o pedido #{numero} ({cliente}). Clique em "Imprimir Ficha" para visualizar o PDF.',
      },
    ],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    executionCount: 0,
    lastExecutedAt: null,
  },
  {
    id: 'rule-high-value-financeiro',
    name: 'Pedido Acima de R$ 1.000 → Notificar Conferência/Gestão',
    description:
      'Quando um pedido de alto valor (acima de R$ 1.000,00) é criado, dispara um aviso especial destacando o valor e a forma de envio.',
    enabled: false,
    trigger: 'order_created',
    delaySeconds: 6,
    targetSetores: ['conferencia', 'financeiro', 'admin'],
    conditions: [
      {
        id: 'cond-high-val-1',
        field: 'valor_total',
        operator: 'gt',
        value: '1000',
      },
    ],
    effects: [
      {
        id: 'eff-notify-high-val-1',
        type: 'notify_bell',
        notificationTitle: '💎 Pedido de Alto Valor #{numero}',
        notificationMessage:
          'Cliente {cliente} — Valor: R$ {valor_total} | Envio: {forma_envio}. Priorizar conferência!',
      },
    ],
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    executionCount: 0,
    lastExecutedAt: null,
  },
];

interface ActionState {
  rules: AutomationRule[];
  logs: ActionExecutionLog[];
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncFromServer: () => Promise<void>;
  addRule: (rule: CreateActionRuleInput) => AutomationRule;
  updateRule: (id: string, updates: Partial<AutomationRule>) => void;
  deleteRule: (id: string) => void;
  toggleRule: (id: string) => void;
  recordExecution: (log: Omit<ActionExecutionLog, 'id' | 'executedAt'>) => void;
  clearLogs: () => void;
  resetDefaultRules: () => void;
}

const hasActiveSession = (): boolean => {
  const { isAuthenticated, sessionToken } = useAuthStore.getState();
  return Boolean(isAuthenticated && sessionToken);
};

const canManageActions = (): boolean => {
  const { isAdmin, canUseActions } = useAuthStore.getState();
  return Boolean(isAdmin || canUseActions);
};

export const useActionStore = create<ActionState>()(
  persist(
    (set) => ({
      rules: DEFAULT_AUTOMATION_RULES,
      logs: [],
      isSyncing: false,
      lastSyncedAt: null,

      syncFromServer: async () => {
        if (!hasActiveSession()) return;
        set({ isSyncing: true });
        try {
          const rules = await actionsApi.getRules();
          let logs: ActionExecutionLog[] | undefined;
          if (canManageActions()) {
            try {
              logs = await actionsApi.getLogs(MAX_LOGS);
            } catch {
              // Usuário sem permissão de logs ou endpoint indisponível
            }
          }
          set((state) => ({
            rules,
            logs: logs !== undefined ? logs : state.logs,
            lastSyncedAt: new Date().toISOString(),
            isSyncing: false,
          }));
        } catch (err) {
          logger.debug('[actionStore] Falha ao sincronizar Actions com servidor (mantendo cache local):', err);
          set({ isSyncing: false });
        }
      },

      addRule: (ruleData) => {
        const now = new Date().toISOString();
        const tempId = `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const newRule: AutomationRule = {
          ...ruleData,
          targetSetores: ruleData.targetSetores ?? [],
          id: tempId,
          createdAt: now,
          updatedAt: now,
          executionCount: 0,
          lastExecutedAt: null,
        };
        set((state) => ({
          rules: [newRule, ...state.rules],
        }));

        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .createRule(ruleData)
            .then((saved) => {
              set((state) => ({
                rules: state.rules.map((r) => (r.id === tempId ? saved : r)),
              }));
            })
            .catch((err) => logger.warn('[actionStore] Erro ao salvar regra no servidor:', err));
        }

        return newRule;
      },

      updateRule: (id, updates) => {
        set((state) => ({
          rules: state.rules.map((rule) =>
            rule.id === id
              ? { ...rule, ...updates, updatedAt: new Date().toISOString() }
              : rule
          ),
        }));

        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .updateRule(id, updates)
            .then((saved) => {
              set((state) => ({
                rules: state.rules.map((r) => (r.id === id ? saved : r)),
              }));
            })
            .catch((err) => logger.warn('[actionStore] Erro ao atualizar regra no servidor:', err));
        }
      },

      deleteRule: (id) => {
        set((state) => ({
          rules: state.rules.filter((rule) => rule.id !== id),
        }));

        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .deleteRule(id)
            .catch((err) => logger.warn('[actionStore] Erro ao remover regra no servidor:', err));
        }
      },

      toggleRule: (id) => {
        set((state) => ({
          rules: state.rules.map((rule) =>
            rule.id === id
              ? {
                  ...rule,
                  enabled: !rule.enabled,
                  updatedAt: new Date().toISOString(),
                }
              : rule
          ),
        }));

        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .toggleRule(id)
            .then((saved) => {
              set((state) => ({
                rules: state.rules.map((r) => (r.id === id ? saved : r)),
              }));
            })
            .catch((err) => logger.warn('[actionStore] Erro ao alternar regra no servidor:', err));
        }
      },

      recordExecution: (logData) => {
        const now = new Date().toISOString();
        const newLog: ActionExecutionLog = {
          ...logData,
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          executedAt: now,
        };
        set((state) => ({
          logs: [newLog, ...state.logs].slice(0, MAX_LOGS),
          rules: state.rules.map((rule) =>
            rule.id === logData.ruleId
              ? {
                  ...rule,
                  executionCount: rule.executionCount + 1,
                  lastExecutedAt: now,
                }
              : rule
          ),
        }));

        if (!logData.simulated && hasActiveSession()) {
          void actionsApi.createLog(logData);
        }
      },

      clearLogs: () => {
        set({ logs: [] });
        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .clearLogs()
            .catch((err) => logger.warn('[actionStore] Erro ao limpar logs no servidor:', err));
        }
      },

      resetDefaultRules: () => {
        set({
          rules: DEFAULT_AUTOMATION_RULES,
        });
        if (hasActiveSession() && canManageActions()) {
          void actionsApi
            .resetDefaults()
            .then((rules) => set({ rules }))
            .catch((err) => logger.warn('[actionStore] Erro ao restaurar regras padrão no servidor:', err));
        }
      },
    }),
    {
      name: 'sgp-actions-storage-v3',
      partialize: (state) => ({
        rules: state.rules,
        logs: state.logs,
        lastSyncedAt: state.lastSyncedAt,
      }),
    }
  )
);
