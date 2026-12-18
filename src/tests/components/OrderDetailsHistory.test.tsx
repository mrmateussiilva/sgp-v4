import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '../test-utils';
import OrderDetails from '@/components/OrderDetails';
import { useOrderStore } from '@/store/orderStore';
import { api } from '@/services/api';
import { OrderStatus, type OrderWithItems } from '@/types';

vi.mock('@/services/api', () => ({
  api: {
    getOrderHistory: vi.fn(),
    getOrderById: vi.fn(),
  },
}));

vi.mock('@/lib/realtimeOrders', () => ({
  ordersSocket: {
    subscribe: vi.fn(() => () => {}),
  },
}));

const sampleOrder: OrderWithItems = {
  id: 77,
  numero: '0077',
  cliente: 'Cliente Histórico',
  customer_name: 'Cliente Histórico',
  address: 'Campinas',
  status: OrderStatus.EmProcessamento,
  total_value: 250,
  prioridade: 'ALTA',
  items: [],
};

describe('OrderDetails - histórico real do pedido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOrderStore.setState({ selectedOrder: sampleOrder });
  });

  it('busca e renderiza alterações reais retornadas por api.getOrderHistory', async () => {
    vi.mocked(api.getOrderHistory).mockResolvedValueOnce([
      {
        id: 10,
        order_id: 77,
        changed_by: 1,
        changed_by_name: 'mateus.admin',
        created_at: '2026-12-17T22:10:00Z',
        changes: {
          prioridade: { before: 'NORMAL', after: 'ALTA' },
          conferencia: { before: false, after: true },
        },
      },
    ]);

    render(<OrderDetails open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(api.getOrderHistory).toHaveBeenCalledWith(77);
    });
    expect(await screen.findByText('mateus.admin')).toBeInTheDocument();
    expect(screen.getByText('Alterações: 2')).toBeInTheDocument();
    expect(screen.getAllByText('Prioridade').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Conferência')).toBeInTheDocument();
    expect(screen.getAllByText('ALTA').length).toBeGreaterThanOrEqual(2);
  });
});

