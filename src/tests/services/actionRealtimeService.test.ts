import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const wsListeners = new Set<(message: Record<string, unknown>) => void>();

vi.mock('@/lib/realtimeOrders', () => ({
  ordersSocket: {
    subscribe: vi.fn((cb: (message: Record<string, unknown>) => void) => {
      wsListeners.add(cb);
      return () => {
        wsListeners.delete(cb);
      };
    }),
  },
}));

vi.mock('@/services/actionEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/actionEngine')>();
  return {
    ...actual,
    scheduleOrderEvent: vi.fn(),
    cancelScheduledStageEvent: vi.fn(),
    cancelAllScheduledOrderEvents: vi.fn(),
  };
});

vi.mock('@/api/endpoints/orders', () => ({
  ordersApi: {
    getOrderByIdFresh: vi.fn(),
  },
}));

vi.mock('@/store/actionStore', () => ({
  useActionStore: {
    getState: () => ({
      syncFromServer: vi.fn(() => Promise.resolve()),
    }),
  },
}));

import { actionRealtimeService } from '@/services/actionRealtimeService';
import { ordersApi } from '@/api/endpoints/orders';
import {
  evaluateCondition,
  interpolateTemplate,
  scheduleOrderEvent,
  cancelScheduledStageEvent,
  cancelAllScheduledOrderEvents,
} from '@/services/actionEngine';
import { OrderStatus, type OrderWithItems } from '@/types';

const emitWs = (msg: Record<string, unknown>) => {
  wsListeners.forEach((cb) => cb(msg));
};

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

const fullOrder: OrderWithItems = {
  id: 99,
  numero: '0099',
  customer_name: 'Cliente Teste',
  cliente: 'Cliente Teste',
  address: 'São Paulo',
  total_value: 250,
  valor_total: 250,
  status: OrderStatus.Pendente,
  created_at: '2026-12-14T10:00:00Z',
  updated_at: '2026-12-14T10:00:00Z',
  items: [
    {
      id: 1,
      order_id: 99,
      item_name: 'Painel',
      quantity: 2,
      unit_price: 125,
      subtotal: 250,
      tipo_producao: 'painel',
      tecido: 'Tactel',
    },
  ],
};

describe('actionRealtimeService — suporte a order_slim no WebSocket', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    wsListeners.clear();
  });

  afterEach(() => {
    actionRealtimeService.stop();
  });

  it('hidrata pedido completo via API quando order_created chega com order_slim=true', async () => {
    vi.mocked(ordersApi.getOrderByIdFresh).mockResolvedValueOnce(fullOrder);

    actionRealtimeService.start();
    emitWs({
      type: 'order_created',
      order_id: 99,
      order_slim: true,
      order: { id: 99, numero: '0099', cliente: 'Cliente Teste', items_count: 1 },
    });
    await flushPromises();

    expect(ordersApi.getOrderByIdFresh).toHaveBeenCalledWith(99);
    expect(scheduleOrderEvent).toHaveBeenCalledWith({
      trigger: 'order_created',
      order: fullOrder,
    });
  });

  it('hidrata pedido completo quando batch-status envia order_status_updated só com order_id', async () => {
    vi.mocked(ordersApi.getOrderByIdFresh).mockResolvedValueOnce(fullOrder);

    actionRealtimeService.start();
    emitWs({
      type: 'order_status_updated',
      order_id: 99,
    });
    await flushPromises();

    expect(ordersApi.getOrderByIdFresh).toHaveBeenCalledWith(99);
    expect(scheduleOrderEvent).toHaveBeenCalledWith({
      trigger: 'status_changed',
      order: fullOrder,
    });
  });

  it('não faz chamada HTTP quando o evento já traz items e não é order_slim', async () => {
    actionRealtimeService.start();
    emitWs({
      type: 'order_status_updated',
      order_id: 99,
      changed_stages: ['financeiro'],
      unchecked_stages: ['conferencia'],
      order: fullOrder,
    });
    await flushPromises();

    expect(ordersApi.getOrderByIdFresh).not.toHaveBeenCalled();
    expect(cancelScheduledStageEvent).toHaveBeenCalledWith(99, 'conferencia');
    expect(scheduleOrderEvent).toHaveBeenCalledWith({
      trigger: 'stage_changed',
      order: fullOrder,
      changedStages: ['financeiro'],
    });
  });

  it('não chama getOrderByIdFresh em order_deleted', async () => {
    actionRealtimeService.start();
    emitWs({
      type: 'order_deleted',
      order_id: 99,
      order_slim: true,
      order: { id: 99, numero: '0099', cliente: 'Cliente Teste' },
    });
    await flushPromises();

    expect(ordersApi.getOrderByIdFresh).not.toHaveBeenCalled();
    expect(cancelAllScheduledOrderEvents).toHaveBeenCalledWith(99);
  });

  it('usa fallback do payload parcial se getOrderByIdFresh falhar em evento order_slim', async () => {
    vi.mocked(ordersApi.getOrderByIdFresh).mockRejectedValueOnce(new Error('timeout'));

    actionRealtimeService.start();
    emitWs({
      type: 'order_updated',
      order_id: 99,
      order_slim: true,
      order: {
        id: 99,
        numero: '0099',
        cliente: 'Cliente Parcial',
        status: 'pendente',
        items_count: 2,
      },
    });
    await flushPromises();

    expect(ordersApi.getOrderByIdFresh).toHaveBeenCalledWith(99);
    expect(scheduleOrderEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: 'order_updated',
        order: expect.objectContaining({ id: 99, cliente: 'Cliente Parcial' }),
      })
    );
  });

  it('pedido hidratado de order_slim satisfaz regras reais de tecido/tipo_producao e template {tecidos}', async () => {
    vi.mocked(ordersApi.getOrderByIdFresh).mockResolvedValueOnce(fullOrder);

    actionRealtimeService.start();
    emitWs({
      type: 'order_created',
      order_id: 99,
      order_slim: true,
      order: { id: 99, numero: '0099', cliente: 'Cliente Teste', items_count: 1 },
    });
    await flushPromises();

    const scheduledArg = vi.mocked(scheduleOrderEvent).mock.calls[0][0];
    expect(
      evaluateCondition({ field: 'tecido', operator: 'contains', value: 'tactel' }, scheduledArg.order)
    ).toBe(true);
    expect(
      evaluateCondition(
        { field: 'tipo_producao', operator: 'equals', value: 'painel' },
        scheduledArg.order
      )
    ).toBe(true);
    expect(interpolateTemplate('Tecidos: {tecidos}', scheduledArg.order)).toBe('Tecidos: Tactel');
  });

  it('cancela unchecked_stages imediatamente mesmo antes de getOrderByIdFresh resolver', async () => {
    let resolveFetch!: (order: OrderWithItems) => void;
    vi.mocked(ordersApi.getOrderByIdFresh).mockReturnValueOnce(
      new Promise<OrderWithItems>((resolve) => {
        resolveFetch = resolve;
      })
    );

    actionRealtimeService.start();
    emitWs({
      type: 'order_status_updated',
      order_id: 99,
      order_slim: true,
      unchecked_stages: ['financeiro'],
      changed_stages: ['conferencia'],
      order: { id: 99, numero: '0099', cliente: 'Cliente Teste' },
    });

    // Antes da resolução HTTP, o cancelamento já aconteceu
    expect(cancelScheduledStageEvent).toHaveBeenCalledWith(99, 'financeiro');
    expect(scheduleOrderEvent).not.toHaveBeenCalled();

    resolveFetch(fullOrder);
    await flushPromises();
    expect(scheduleOrderEvent).toHaveBeenCalledWith({
      trigger: 'stage_changed',
      order: fullOrder,
      changedStages: ['conferencia'],
    });
  });
});

