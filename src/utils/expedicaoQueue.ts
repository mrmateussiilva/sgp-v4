// Fila local de ações de expedição feitas sem conexão. As operações são idempotentes no servidor
// (expedir pedido já expedido e desfazer pedido não expedido são ignorados), então reenviar é seguro.
export type QueuedOpType = 'expedir' | 'desfazer';

export interface QueuedOp {
  id: string;
  type: QueuedOpType;
  orderIds: number[];
  createdAt: number;
}

export interface QueueApi {
  batchUpdateStatus: (
    ids: number[],
    status: never,
    options?: { expedicao?: boolean }
  ) => Promise<unknown>;
  batchUndoExpedition: (ids: number[]) => Promise<unknown>;
}

export const EXPEDICAO_QUEUE_KEY = 'sgp_expedicao_queue_v1';

// Erro sem resposta do servidor = rede/servidor inacessível (qualquer resposta HTTP, mesmo 4xx/5xx, não é)
export const isNetworkError = (err: unknown): boolean => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err || typeof err !== 'object') return false;
  return !('response' in err && (err as { response?: unknown }).response);
};

export const loadQueue = (): QueuedOp[] => {
  try {
    const raw = localStorage.getItem(EXPEDICAO_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((op) => op && (op.type === 'expedir' || op.type === 'desfazer') && Array.isArray(op.orderIds))
      : [];
  } catch {
    return [];
  }
};

const saveQueue = (queue: QueuedOp[]): void => {
  try {
    if (queue.length === 0) localStorage.removeItem(EXPEDICAO_QUEUE_KEY);
    else localStorage.setItem(EXPEDICAO_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // armazenamento cheio/indisponível: a fila segue só em memória no chamador
  }
};

export const enqueueOp = (type: QueuedOpType, orderIds: number[]): QueuedOp[] => {
  const queue = loadQueue();
  queue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    orderIds: [...orderIds],
    createdAt: Date.now(),
  });
  saveQueue(queue);
  return queue;
};

export interface FlushResult {
  sent: number; // operações enviadas com sucesso
  dropped: number; // operações recusadas pelo servidor (não adianta reenviar)
  remaining: number; // operações que continuam na fila
}

let flushing: Promise<FlushResult> | null = null;

// Envia a fila em ordem. Para na primeira falha de rede (mantém o resto); descarta o que o servidor recusar.
export const flushQueue = (
  api: QueueApi,
  concluidoStatus: unknown
): Promise<FlushResult> => {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    let dropped = 0;
    let queue = loadQueue();

    while (queue.length > 0) {
      const op = queue[0];
      try {
        if (op.type === 'expedir') {
          await api.batchUpdateStatus(op.orderIds, concluidoStatus as never, { expedicao: true });
        } else {
          await api.batchUndoExpedition(op.orderIds);
        }
        sent++;
      } catch (err) {
        if (isNetworkError(err)) break;
        dropped++; // resposta do servidor (ex.: 404/422): reenviar não resolve
      }
      queue = queue.slice(1);
      saveQueue(queue);
    }
    return { sent, dropped, remaining: queue.length };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
};
