import type { OrderWithItems } from '@/types';

export interface ParsedReplacementNote {
  isReplacement: boolean;
  isCourtesy: boolean;
  originOrderNumber?: string;
  motivo?: string;
}

const REPLACEMENT_TAG_RE = /\[REPOSI(?:Ç|C)(?:Ã|A)O(?:\s+CORTESIA)?\]/i;
const COURTESY_TAG_RE = /\[REPOSI(?:Ç|C)(?:Ã|A)O\s+CORTESIA\]/i;
const ORIGIN_ORDER_RE = /Baseado no pedido\s+#([^\s|]+)/i;
const MOTIVO_RE = /Motivo:\s*([^|\n]+)/i;

export function parseReplacementObservacao(observacao?: string | null): ParsedReplacementNote {
  if (!observacao) {
    return { isReplacement: false, isCourtesy: false };
  }
  const isReplacement = REPLACEMENT_TAG_RE.test(observacao);
  if (!isReplacement) {
    return { isReplacement: false, isCourtesy: false };
  }
  const isCourtesy = COURTESY_TAG_RE.test(observacao);
  const originMatch = observacao.match(ORIGIN_ORDER_RE);
  const motivoMatch = observacao.match(MOTIVO_RE);
  return {
    isReplacement: true,
    isCourtesy,
    originOrderNumber: originMatch?.[1]?.trim(),
    motivo: motivoMatch?.[1]?.trim(),
  };
}

export function isReplacementOrder(order?: Pick<OrderWithItems, 'observacao'> | null): boolean {
  return parseReplacementObservacao(order?.observacao).isReplacement;
}

