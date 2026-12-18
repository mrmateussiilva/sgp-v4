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
import { useAuthStore } from '@/store/authStore';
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

  describe('getOrders (paginação automática e filtros)', () => {
    beforeEach(() => {
      useAuthStore.setState({ sessionToken: 'test-token' });
    });

    it('pagina automaticamente em blocos de 1000 sem truncar no default de 100 do backend', async () => {
      const firstBatch = Array.from({ length: 1000 }, (_, i) => ({
        id: i + 1,
        numero: String(i + 1),
        cliente: `Cliente ${i + 1}`,
        status: 'pendente',
        items: [],
      }));
      const secondBatch = [
        { id: 1001, numero: '1001', cliente: 'Cliente 1001', status: 'pendente', items: [] },
      ];

      vi.mocked(apiClient.get)
        .mockResolvedValueOnce({ data: firstBatch } as never)
        .mockResolvedValueOnce({ data: secondBatch } as never);

      const result = await ordersApi.getOrders({
        data_inicio: '2026-01-01',
        data_fim: '2026-12-31',
        date_mode: 'criacao',
      });

      expect(result).toHaveLength(1001);
      expect(apiClient.get).toHaveBeenNthCalledWith(1, '/pedidos/', {
        params: {
          skip: 0,
          limit: 1000,
          data_inicio: '2026-01-01',
          data_fim: '2026-12-31',
          date_mode: 'criacao',
        },
      });
      expect(apiClient.get).toHaveBeenNthCalledWith(2, '/pedidos/', {
        params: {
          skip: 1000,
          limit: 1000,
          data_inicio: '2026-01-01',
          data_fim: '2026-12-31',
          date_mode: 'criacao',
        },
      });
    });
  });

  describe('filtros indexados e vínculo oficial de reposições', () => {
    beforeEach(() => {
      paginated.mockRestore();
      vi.mocked(apiClient.get).mockReset();
      vi.mocked(apiClient.post).mockReset();
      useAuthStore.setState({ sessionToken: 'test-token' });
    });

    it('getOrdersPaginated envia filtros indexados e serializa etapas sem colchetes para FastAPI', async () => {
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [] } as never);

      await ordersApi.getOrdersPaginated(
        1,
        50,
        undefined,
        'Maria',
        undefined,
        undefined,
        'painel',
        false,
        undefined,
        {
          vendedor: 'João',
          designer: 'Ana',
          cidade_cliente: 'Campinas',
          forma_envio: 'Sedex',
          etapas: ['financeiro', 'costura'],
          overdue: true,
        }
      );

      expect(apiClient.get).toHaveBeenCalledWith(
        '/pedidos/',
        expect.objectContaining({
          params: expect.objectContaining({
            cliente: 'Maria',
            tipo_producao: 'painel',
            is_pronto: false,
            vendedor: 'João',
            designer: 'Ana',
            cidade_cliente: 'Campinas',
            forma_envio: 'Sedex',
            etapas: ['financeiro', 'costura'],
            overdue: true,
          }),
          paramsSerializer: expect.any(Function),
        })
      );

      const callConfig = vi.mocked(apiClient.get).mock.calls[0][1] as {
        params: Record<string, unknown>;
        paramsSerializer: (p: Record<string, unknown>) => string;
      };
      const serialized = callConfig.paramsSerializer(callConfig.params);
      expect(serialized).toContain('etapas=financeiro&etapas=costura');
      expect(serialized).not.toContain('etapas%5B%5D');
    });

    it('createReplacementOrder registra vínculo em POST /reposicoes/ com replacement_order_id e zero_values', async () => {
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        data: {
          id: 10,
          numero: '0010',
          cliente: 'Cliente X',
          cidade_cliente: 'São Paulo',
          data_entrada: '2026-12-01',
          data_entrega: '2026-12-20',
          prioridade: 'ALTA',
          valor_frete: '25.00',
          status: 'pendente',
          items: [],
        },
      } as never);
      vi.mocked(apiClient.post)
        .mockResolvedValueOnce({
          data: {
            id: 77,
            numero: '0077',
            cliente: 'Cliente X',
            status: 'pendente',
            items: [],
          },
        } as never)
        .mockResolvedValueOnce({
          data: {
            id: 1,
            numero: 'REP-1',
            order_id: 10,
            replacement_order_id: 77,
            zero_values: true,
            motivo: 'Erro de impressão',
          },
        } as never);

      const created = await ordersApi.createReplacementOrder(10, {
        zeroValues: true,
        motivo: 'Erro de impressão',
      });

      expect(created.id).toBe(77);
      expect(apiClient.post).toHaveBeenNthCalledWith(
        2,
        '/reposicoes/',
        expect.objectContaining({
          order_id: 10,
          replacement_order_id: 77,
          zero_values: true,
          motivo: 'Erro de impressão',
          prioridade: 'ALTA',
        })
      );
    });

    it('createReplacementOrder ainda retorna a nova ficha se o vínculo em /reposicoes/ falhar', async () => {
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        data: {
          id: 10,
          numero: '0010',
          cliente: 'Cliente Y',
          cidade_cliente: 'SP',
          data_entrada: '2026-12-01',
          valor_frete: '0.00',
          status: 'pendente',
          items: [],
        },
      } as never);
      vi.mocked(apiClient.post)
        .mockResolvedValueOnce({
          data: { id: 88, numero: '0088', cliente: 'Cliente Y', status: 'pendente', items: [] },
        } as never)
        .mockRejectedValueOnce(new Error('500 reposicoes indisponivel'));

      const created = await ordersApi.createReplacementOrder(10, {
        zeroValues: false,
        motivo: 'Defeito no material',
      });

      // Pedido já foi criado no backend -> não deve perder referência nem lançar erro
      expect(created.id).toBe(88);
    });

    it('getOrdersUpdatedSince envia updated_since sem extrapolar limit=1000 e ignora string vazia', async () => {
      expect(await ordersApi.getOrdersUpdatedSince('   ')).toEqual([]);
      expect(apiClient.get).not.toHaveBeenCalled();

      vi.mocked(apiClient.get).mockResolvedValueOnce({
        data: [
          {
            id: 501,
            numero: '0501',
            cliente: 'Cliente Delta',
            data_entrada: '2026-12-15',
            status: 'em_producao',
            items: [],
          },
        ],
      } as never);

      const result = await ordersApi.getOrdersUpdatedSince('2026-12-15T22:00:00.000Z', 5000);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(501);
      expect(apiClient.get).toHaveBeenCalledWith(
        '/pedidos/',
        expect.objectContaining({
          params: {
            skip: 0,
            limit: 1000,
            updated_since: '2026-12-15T22:00:00.000Z',
          },
          paramsSerializer: expect.any(Function),
        })
      );
    });

    it('getOrdersPaginated limita limit em 1000 mesmo quando pageSize=1000 (evita HTTP 422)', async () => {
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [] } as never);

      await ordersApi.getOrdersPaginated(1, 1000, undefined, undefined, '2026-12-01', '2026-12-15', undefined, undefined, 'entrega');

      expect(apiClient.get).toHaveBeenCalledWith(
        '/pedidos/',
        expect.objectContaining({
          params: expect.objectContaining({
            skip: 0,
            limit: 1000,
            data_inicio: '2026-12-01',
            data_fim: '2026-12-15',
            date_mode: 'entrega',
          }),
        })
      );
    });

    it('batchUpdateStatus repassa expedicao=true opcional e createReplacementOrder filtra selectedItemIndices', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { count: 2, status: 'pronto' } } as never);

      await ordersApi.batchUpdateStatus([11, 12], OrderStatus.Concluido, { expedicao: true });
      expect(apiClient.post).toHaveBeenCalledWith('/pedidos/batch-status', {
        id_pedidos: [11, 12],
        status: 'pronto',
        expedicao: true,
      });

      vi.mocked(apiClient.get).mockResolvedValueOnce({
        data: {
          id: 300,
          numero: '0300',
          cliente: 'Cliente Parcial',
          cidade_cliente: 'SP',
          data_entrada: '2026-12-01',
          status: 'pendente',
          items: [
            { id: 1, descricao: 'Painel OK', tipo_producao: 'painel', valor_painel: '80.00', data_impressao: '2026-12-02' },
            { id: 2, descricao: 'Painel Manchado', tipo_producao: 'painel', valor_painel: '90.00', data_impressao: '2026-12-02' },
          ],
        },
      } as never);
      vi.mocked(apiClient.post)
        .mockResolvedValueOnce({
          data: { id: 301, numero: '0301', cliente: 'Cliente Parcial', status: 'pendente', items: [] },
        } as never)
        .mockResolvedValueOnce({
          data: { id: 9, numero: 'REP-9', order_id: 300, replacement_order_id: 301, zero_values: true, motivo: 'Mancha' },
        } as never);

      await ordersApi.createReplacementOrder(300, {
        zeroValues: true,
        motivo: 'Mancha',
        data_entrega: '2026-12-22',
        selectedItemIndices: [1],
      });

      const createCallPayload = vi.mocked(apiClient.post).mock.calls[1][1] as {
        data_entrega: string;
        items: Array<{ descricao: string; data_impressao?: string }>;
      };
      expect(createCallPayload.data_entrega).toBe('2026-12-22');
      expect(createCallPayload.items).toHaveLength(1);
      expect(createCallPayload.items[0].descricao).toBe('Painel Manchado');
      expect(createCallPayload.items[0].data_impressao).toBeFalsy();
    });
  });
});
