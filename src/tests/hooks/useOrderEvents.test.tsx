import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '../test-utils';
import { useOrderAutoSync } from '@/hooks/useOrderEvents';
import { OrderStatus, type OrderWithItems } from '@/types';
import type { OrdersSocketStatus } from '@/lib/realtimeOrders';

const statusListeners = new Set<(status: OrdersSocketStatus) => void>();
let currentSocketStatus: OrdersSocketStatus = {
  isConnected: false,
  reconnectAttempts: 0,
  lastEventAt: null,
};

const emitSocketStatus = (partial: Partial<OrdersSocketStatus>) => {
  currentSocketStatus = { ...currentSocketStatus, ...partial };
  statusListeners.forEach((listener) => listener(currentSocketStatus));
};

vi.mock('@/lib/realtimeOrders', () => ({
  ordersSocket: {
    subscribe: vi.fn(() => () => {}),
    onStatus: vi.fn((listener: (status: OrdersSocketStatus) => void) => {
      statusListeners.add(listener);
      listener(currentSocketStatus);
      return () => {
        statusListeners.delete(listener);
      };
    }),
    getCurrentStatus: () => currentSocketStatus,
  },
}));

const getOrdersUpdatedSinceMock = vi.fn();
const getOrderByIdFreshMock = vi.fn();

vi.mock('@/services/api', () => ({
  api: {
    getOrdersUpdatedSince: (...args: unknown[]) => getOrdersUpdatedSinceMock(...args),
    getOrderByIdFresh: (...args: unknown[]) => getOrderByIdFreshMock(...args),
    getOrderById: (...args: unknown[]) => getOrderByIdFreshMock(...args),
  },
}));

const makeOrder = (overrides: Partial<OrderWithItems> = {}): OrderWithItems => ({
  id: 1,
  numero: '000101',
  customer_name: 'Cliente Base',
  cliente: 'Cliente Base',
  address: '',
  status: OrderStatus.EmProcessamento,
  priority: 'NORMAL' as OrderWithItems['priority'],
  total_value: 100,
  created_at: '2026-12-15T10:00:00Z',
  updated_at: '2026-12-15T10:00:00Z',
  data_entrada: '2026-12-15',
  observacao: 'Original',
  pronto: false,
  financeiro: false,
  conferencia: false,
  sublimacao: false,
  costura: false,
  expedicao: false,
  items: [],
  ...overrides,
});

function Harness({
  initialOrders,
  updateOrder,
  removeOrder,
  loadOrders,
}: {
  initialOrders: OrderWithItems[];
  updateOrder: (order: OrderWithItems) => void;
  removeOrder: (id: number) => void;
  loadOrders: (force?: boolean) => Promise<void>;
}) {
  const [orders, setOrders] = useState<OrderWithItems[]>(initialOrders);
  useOrderAutoSync({ orders, setOrders, removeOrder, updateOrder, loadOrders });
  return (
    <div>
      {orders.map((o) => (
        <div key={o.id} data-testid={`order-${o.id}`}>
          {o.observacao}|{o.status}|{String(Boolean(o.pronto))}
        </div>
      ))}
    </div>
  );
}

describe('useOrderAutoSync - reconciliação incremental updated_since ao reconectar WS', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    statusListeners.clear();
    currentSocketStatus = {
      isConnected: false,
      reconnectAttempts: 0,
      lastEventAt: null,
    };
  });

  it('não dispara busca incremental na primeira conexão e não recarrega lista quando delta vem vazio', async () => {
    const updateOrder = vi.fn();
    const loadOrders = vi.fn().mockResolvedValue(undefined);
    getOrdersUpdatedSinceMock.mockResolvedValueOnce([]);

    render(
      <Harness
        initialOrders={[makeOrder({ id: 10 })]}
        updateOrder={updateOrder}
        removeOrder={vi.fn()}
        loadOrders={loadOrders}
      />
    );

    // Primeira conexão: sem busca incremental
    act(() => {
      emitSocketStatus({ isConnected: true });
    });
    expect(getOrdersUpdatedSinceMock).not.toHaveBeenCalled();

    // Queda + reconexão sem alterações no período
    act(() => {
      emitSocketStatus({ isConnected: false });
    });
    act(() => {
      emitSocketStatus({ isConnected: true });
    });

    await waitFor(() => {
      expect(getOrdersUpdatedSinceMock).toHaveBeenCalledTimes(1);
    });
    const [sinceArg, limitArg] = getOrdersUpdatedSinceMock.mock.calls[0];
    expect(typeof sinceArg).toBe('string');
    expect(Number.isNaN(Date.parse(sinceArg))).toBe(false);
    expect(limitArg).toBe(200);
    expect(loadOrders).not.toHaveBeenCalled();
    expect(updateOrder).not.toHaveBeenCalled();
  });

  it('atualiza pedido existente in-place sem reload completo quando status/pronto não mudaram', async () => {
    const updateOrder = vi.fn();
    const loadOrders = vi.fn().mockResolvedValue(undefined);
    const initial = makeOrder({ id: 10, observacao: 'Antes', status: OrderStatus.EmProcessamento, pronto: false });
    const edited = makeOrder({ id: 10, observacao: 'Editado offline', status: OrderStatus.EmProcessamento, pronto: false });
    getOrdersUpdatedSinceMock.mockResolvedValueOnce([edited]);

    render(
      <Harness
        initialOrders={[initial]}
        updateOrder={updateOrder}
        removeOrder={vi.fn()}
        loadOrders={loadOrders}
      />
    );

    act(() => emitSocketStatus({ isConnected: true }));
    act(() => emitSocketStatus({ isConnected: false }));
    act(() => emitSocketStatus({ isConnected: true }));

    await waitFor(() => {
      expect(screen.getByTestId('order-10')).toHaveTextContent('Editado offline');
    });
    expect(updateOrder).toHaveBeenCalledWith(edited);
    expect(loadOrders).not.toHaveBeenCalled();
  });

  it('dispara loadOrders(true) quando há pedido novo ou mudança de status/pronto durante a queda', async () => {
    const updateOrder = vi.fn();
    const loadOrders = vi.fn().mockResolvedValue(undefined);
    const initial = makeOrder({ id: 10, status: OrderStatus.EmProcessamento, pronto: false });
    const movedToReady = makeOrder({ id: 10, status: OrderStatus.Concluido, pronto: true });
    const brandNew = makeOrder({ id: 99, observacao: 'Novo pedido' });

    getOrdersUpdatedSinceMock.mockResolvedValueOnce([movedToReady, brandNew]);

    render(
      <Harness
        initialOrders={[initial]}
        updateOrder={updateOrder}
        removeOrder={vi.fn()}
        loadOrders={loadOrders}
      />
    );

    act(() => emitSocketStatus({ isConnected: true }));
    act(() => emitSocketStatus({ isConnected: false }));
    act(() => emitSocketStatus({ isConnected: true }));

    await waitFor(() => {
      expect(loadOrders).toHaveBeenCalledWith(true);
    });
    expect(updateOrder).toHaveBeenCalledTimes(2);
  });

  it('faz fallback seguro para loadOrders(true) se getOrdersUpdatedSince falhar', async () => {
    const loadOrders = vi.fn().mockResolvedValue(undefined);
    getOrdersUpdatedSinceMock.mockRejectedValueOnce(new Error('Falha de rede'));

    render(
      <Harness
        initialOrders={[makeOrder({ id: 10 })]}
        updateOrder={vi.fn()}
        removeOrder={vi.fn()}
        loadOrders={loadOrders}
      />
    );

    act(() => emitSocketStatus({ isConnected: true }));
    act(() => emitSocketStatus({ isConnected: false }));
    act(() => emitSocketStatus({ isConnected: true }));

    await waitFor(() => {
      expect(loadOrders).toHaveBeenCalledWith(true);
    });
  });
});
