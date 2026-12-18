import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  enqueueOp,
  flushQueue,
  isNetworkError,
  loadQueue,
  EXPEDICAO_QUEUE_KEY,
} from './expedicaoQueue';

const makeApi = () => ({
  batchUpdateStatus: vi.fn().mockResolvedValue({ count: 1 }),
  batchUndoExpedition: vi.fn().mockResolvedValue({ count: 1 }),
});

describe('expedicaoQueue', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('guarda ações em ordem e persiste no localStorage', () => {
    enqueueOp('expedir', [1, 2]);
    enqueueOp('desfazer', [1]);
    const queue = loadQueue();
    expect(queue.map((o) => [o.type, o.orderIds])).toEqual([
      ['expedir', [1, 2]],
      ['desfazer', [1]],
    ]);
    expect(localStorage.getItem(EXPEDICAO_QUEUE_KEY)).toBeTruthy();
  });

  it('ignora conteúdo corrompido do localStorage', () => {
    localStorage.setItem(EXPEDICAO_QUEUE_KEY, '{nao-e-json');
    expect(loadQueue()).toEqual([]);
    localStorage.setItem(EXPEDICAO_QUEUE_KEY, JSON.stringify([{ type: 'x' }, { type: 'expedir', orderIds: [3] }]));
    expect(loadQueue()).toHaveLength(1);
  });

  it('flush envia na ordem e esvazia a fila', async () => {
    enqueueOp('expedir', [1, 2]);
    enqueueOp('desfazer', [2]);
    const api = makeApi();
    const calls: string[] = [];
    api.batchUpdateStatus.mockImplementation(async () => void calls.push('expedir'));
    api.batchUndoExpedition.mockImplementation(async () => void calls.push('desfazer'));

    const result = await flushQueue(api as never, 'concluido');
    expect(result).toEqual({ sent: 2, dropped: 0, remaining: 0 });
    expect(calls).toEqual(['expedir', 'desfazer']);
    expect(api.batchUpdateStatus).toHaveBeenCalledWith([1, 2], 'concluido', { expedicao: true });
    expect(localStorage.getItem(EXPEDICAO_QUEUE_KEY)).toBeNull();
  });

  it('para na falha de rede e mantém o restante na fila', async () => {
    enqueueOp('expedir', [1]);
    enqueueOp('expedir', [2]);
    const api = makeApi();
    api.batchUpdateStatus.mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error('Network Error'));

    const result = await flushQueue(api as never, 'concluido');
    expect(result).toEqual({ sent: 1, dropped: 0, remaining: 1 });
    expect(loadQueue()[0].orderIds).toEqual([2]);
  });

  it('descarta o que o servidor recusa (resposta HTTP) e segue adiante', async () => {
    enqueueOp('expedir', [1]);
    enqueueOp('expedir', [2]);
    const api = makeApi();
    api.batchUpdateStatus
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({ count: 1 });

    const result = await flushQueue(api as never, 'concluido');
    expect(result).toEqual({ sent: 1, dropped: 1, remaining: 0 });
  });

  it('chamadas simultâneas de flush não enviam em duplicidade', async () => {
    enqueueOp('expedir', [1]);
    const api = makeApi();
    await Promise.all([flushQueue(api as never, 'concluido'), flushQueue(api as never, 'concluido')]);
    expect(api.batchUpdateStatus).toHaveBeenCalledTimes(1);
  });

  it('isNetworkError distingue ausência de resposta de erro HTTP', () => {
    expect(isNetworkError(new Error('Network Error'))).toBe(true);
    expect(isNetworkError({ response: { status: 500 } })).toBe(false);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(isNetworkError({ response: { status: 500 } })).toBe(true);
  });
});
