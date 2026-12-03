import {
  ActionConditionField,
  ActionConditionOperator,
  ActionEffectType,
  ActionTriggerType,
  ProductionStageKey,
} from '@/types/actions';

export const TRIGGER_LABELS: Record<ActionTriggerType, string> = {
  order_created: 'Pedido Criado',
  stage_changed: 'Etapa de Produção Marcada',
  status_changed: 'Status do Pedido Alterado',
  order_updated: 'Pedido Editado',
  order_deleted: 'Pedido Excluído',
};

export const STAGE_LABELS: Record<ProductionStageKey | 'any', string> = {
  any: 'Qualquer Etapa',
  financeiro: 'Financeiro Liberado',
  conferencia: 'Conferência Concluída',
  sublimacao: 'Sublimação Concluída',
  costura: 'Costura Concluída',
  expedicao: 'Expedição Concluída',
  pronto: 'Pronto (Finalizado)',
};

export const FIELD_LABELS: Record<ActionConditionField, string> = {
  forma_envio: 'Forma de Envio',
  prioridade: 'Prioridade',
  tipo_producao: 'Tipo de Produção',
  tecido: 'Tecido / Material',
  valor_total: 'Valor Total (R$)',
  cliente: 'Nome do Cliente',
  entrega_mesmo_dia: 'Entrega no Mesmo Dia',
  status: 'Status do Pedido',
};

export const OPERATOR_LABELS: Record<ActionConditionOperator, string> = {
  equals: 'é igual a',
  not_equals: 'é diferente de',
  contains: 'contém',
  gt: 'maior que (>)',
  lt: 'menor que (<)',
};

export const EFFECT_LABELS: Record<ActionEffectType, string> = {
  notify_bell: 'Notificação Interna (Sino + Toast)',
  check_stock: 'Verificar Estoque de Material',
  deduct_stock: 'Verificar e Abater do Estoque (Servidor)',
  set_priority_high: 'Mudar Prioridade para ALTA (Servidor)',
  prompt_print_ficha: 'Sugerir / Abrir Impressão da Ficha (PDF)',
  webhook: 'Disparar Webhook HTTP POST (Servidor)',
};

export const TEMPLATE_VARIABLES = [
  '{numero}',
  '{cliente}',
  '{forma_envio}',
  '{valor_total}',
  '{prioridade}',
  '{tecidos}',
  '{cidade}',
  '{data_entrega}',
] as const;

export const ACTION_SETORES = [
  { value: 'admin', label: 'Administração' },
  { value: 'financeiro', label: 'Financeiro' },
  { value: 'conferencia', label: 'Conferência' },
  { value: 'impressao', label: 'Impressão' },
  { value: 'costura', label: 'Costura' },
  { value: 'expedicao', label: 'Expedição' },
  { value: 'designer', label: 'Designer' },
  { value: 'vendas', label: 'Vendas' },
  { value: 'geral', label: 'Geral' },
] as const;

export function getSetorLabel(value: string): string {
  const found = ACTION_SETORES.find((s) => s.value === value);
  return found ? found.label : value;
}

