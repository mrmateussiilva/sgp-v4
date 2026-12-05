import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
}));
vi.mock('@/lib/realtimeOrders', () => ({
  ordersSocket: { connect: vi.fn(), disconnect: vi.fn(), on: vi.fn(), off: vi.fn() },
}));
vi.mock('@/services/actionEngine', () => ({
  scheduleOrderEvent: vi.fn(),
  cancelScheduledStageEvent: vi.fn(),
  cancelAllScheduledOrderEvents: vi.fn(),
}));

import { apiClient } from '@/api/client';
import { ordersApi } from '@/api/endpoints/orders';
import { OrderStatus } from '@/types';

const page = (orders: unknown[]) => ({ orders, total: orders.length, page: 1, page_size: 500 });

describe('ordersApi — helpers de listagem', () => {
  let paginated: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    paginated = vi
      .spyOn(ordersApi, 'getOrdersPaginated')
      .mockResolvedValue(page([{ id: 1 }, { id: 2 }]) as never);
  });

  afterEach(() => {
    paginated.mockRestore();
  });

  describe('listas "light" (500 itens)', () => {
    it('getPendingOrdersLight busca página 1 com 500 itens e is_pronto=false', async () => {
      const result = await ordersApi.getPendingOrdersLight();

      expect(paginated).toHaveBeenCalledWith(
        1, 500, undefined, undefined, undefined, undefined, undefined, false
      );
      expect(result).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('getReadyOrdersLight busca página 1 com 500 itens e is_pronto=true', async () => {
      const result = await ordersApi.getReadyOrdersLight();

      expect(paginated).toHaveBeenCalledWith(
        1, 500, undefined, undefined, undefined, undefined, undefined, true
      );
      expect(result).toEqual([{ id: 1 }, { id: 2 }]);
    });
  });

  describe('listas paginadas por situação', () => {
    it('getPendingOrdersPaginated fixa o status Pendente', async () => {
      await ordersApi.getPendingOrdersPaginated(3, 20);

      expect(paginated).toHaveBeenCalledWith(3, 20, OrderStatus.Pendente);
    });

    it('getReadyOrdersPaginated repassa filtros e fixa is_pronto=true', async () => {
      await ordersApi.getReadyOrdersPaginated(
        2, 50, OrderStatus.Pendente, 'Ana', '2026-01-01', '2026-01-31', 'painel'
      );

      expect(paginated).toHaveBeenCalledWith(
        2, 50, OrderStatus.Pendente, 'Ana', '2026-01-01', '2026-01-31', 'painel', true
      );
    });
  });

  describe('getOrdersWithFilters', () => {
    it('mapeia o objeto de filtros para os argumentos posicionais', async () => {
      await ordersApi.getOrdersWithFilters({
        page: 4,
        page_size: 25,
        status: OrderStatus.Pendente,
        cliente: 'Bia',
        date_from: '2026-02-01',
        date_to: '2026-02-28',
        tipo_producao: 'lona',
      });

      expect(paginated).toHaveBeenCalledWith(
        4, 25, OrderStatus.Pendente, 'Bia', '2026-02-01', '2026-02-28', 'lona'
      );
    });

    it('aceita filtros vazios', async () => {
      await ordersApi.getOrdersWithFilters({});

      expect(paginated).toHaveBeenCalledWith(
        undefined, undefined, undefined, undefined, undefined, undefined, undefined
      );
    });
  });

  describe('getRelatorioEnviosPedidos', () => {
    it('usa start/end como intervalo e devolve só a lista de pedidos', async () => {
      const result = await ordersApi.getRelatorioEnviosPedidos('2026-03-01', '2026-03-31', {
        page: 2,
        pageSize: 10,
        status: OrderStatus.Pendente,
        cliente: 'Caio',
      });

      expect(paginated).toHaveBeenCalledWith(
        2, 10, OrderStatus.Pendente, 'Caio', '2026-03-01', '2026-03-31'
      );
      expect(result).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('funciona sem opções nem data final', async () => {
      await ordersApi.getRelatorioEnviosPedidos('2026-03-01');

      expect(paginated).toHaveBeenCalledWith(
        undefined, undefined, undefined, undefined, '2026-03-01', undefined
      );
    });
  });

  describe('operações administrativas', () => {
    it('deleteAllOrders chama DELETE /pedidos/all e devolve true', async () => {
      vi.mocked(apiClient.delete).mockResolvedValue({ data: null } as never);

      expect(await ordersApi.deleteAllOrders()).toBe(true);
      expect(apiClient.delete).toHaveBeenCalledWith('/pedidos/all');
    });

    it('resetOrderIds chama POST /pedidos/reset-ids e devolve true', async () => {
      vi.mocked(apiClient.post).mockResolvedValue({ data: null } as never);

      expect(await ordersApi.resetOrderIds()).toBe(true);
      expect(apiClient.post).toHaveBeenCalledWith('/pedidos/reset-ids');
    });

    it('deleteAllOrders propaga o erro da API', async () => {
      vi.mocked(apiClient.delete).mockRejectedValue(new Error('403'));

      await expect(ordersApi.deleteAllOrders()).rejects.toThrow('403');
    });
  });
});
