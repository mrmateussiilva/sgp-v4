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

vi.mock('@/services/actionEngine', () => ({
  scheduleOrderEvent: vi.fn(),
  cancelScheduledStageEvent: vi.fn(),
  cancelAllScheduledOrderEvents: vi.fn(),
}));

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
});

