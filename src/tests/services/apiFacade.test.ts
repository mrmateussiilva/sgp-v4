import { describe, it, expect, vi, beforeEach } from 'vitest';

// A fachada `services/api.ts` é legada e será removida (Fase 3b, passo 5).
// Estes testes garantem que ela só delega para os módulos reais, sem lógica própria.

vi.mock('@/api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  setApiUrl: vi.fn(),
  getApiUrl: vi.fn(() => 'http://api.test'),
}));

vi.mock('@/api/endpoints/orders', () => ({
  ordersApi: {
    getOrdersPaginated: vi.fn(),
    getPendingOrdersLight: vi.fn(),
    getReadyOrdersLight: vi.fn(),
    getPendingOrdersPaginated: vi.fn(),
    getReadyOrdersPaginated: vi.fn(),
    getOrdersWithFilters: vi.fn(),
    getRelatorioEnviosPedidos: vi.fn(),
    deleteAllOrders: vi.fn(),
    resetOrderIds: vi.fn(),
    getOrdersByDeliveryDateRange: vi.fn(),
    getOrderFicha: vi.fn(),
    getOrderHistory: vi.fn(),
  },
}));

vi.mock('@/api/endpoints/customers', () => ({ customersApi: {} }));
vi.mock('@/api/endpoints/resources', () => ({ resourcesApi: {} }));
vi.mock('@/api/endpoints/auth', () => ({ authApi: {} }));
vi.mock('@/api/endpoints/maquinas', () => ({ maquinasApi: {} }));
vi.mock('@/api/endpoints/printLogs', () => ({ printLogsApi: {} }));

import { ordersApi } from '@/api/endpoints/orders';
import { api, getOrdersByDeliveryDate, getOrderFicha, getFichas } from '@/services/api';

describe('services/api (fachada) — apenas delegação', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delega as listagens e operações para ordersApi', () => {
    expect(api.getPendingOrdersLight).toBe(ordersApi.getPendingOrdersLight);
    expect(api.getReadyOrdersLight).toBe(ordersApi.getReadyOrdersLight);
    expect(api.getPendingOrdersPaginated).toBe(ordersApi.getPendingOrdersPaginated);
    expect(api.getReadyOrdersPaginated).toBe(ordersApi.getReadyOrdersPaginated);
    expect(api.getRelatorioEnviosPedidos).toBe(ordersApi.getRelatorioEnviosPedidos);
    expect(api.deleteAllOrders).toBe(ordersApi.deleteAllOrders);
    expect(api.resetOrderIds).toBe(ordersApi.resetOrderIds);
    expect(api.getOrderHistory).toBe(ordersApi.getOrderHistory);
  });

  it('os aliases "ForTable" apontam para a mesma função', () => {
    expect(api.getOrdersPaginatedForTable).toBe(ordersApi.getOrdersPaginated);
    expect(api.getOrdersWithFilters).toBe(ordersApi.getOrdersWithFilters);
    expect(api.getOrdersWithFiltersForTable).toBe(ordersApi.getOrdersWithFilters);
  });

  it('getOrdersByDeliveryDate descarta o token e repassa o intervalo', async () => {
    vi.mocked(ordersApi.getOrdersByDeliveryDateRange).mockResolvedValue([] as never);

    await getOrdersByDeliveryDate('token-ignorado', '2026-04-01', '2026-04-30');

    expect(ordersApi.getOrdersByDeliveryDateRange).toHaveBeenCalledWith('2026-04-01', '2026-04-30');
  });

  it('getOrderFicha descarta o token e repassa o id', () => {
    getOrderFicha('token-ignorado', 42);

    expect(ordersApi.getOrderFicha).toHaveBeenCalledWith(42);
  });

  it('stubs legados (devem sumir na migração) devolvem lista vazia', async () => {
    expect(await getFichas()).toEqual([]);
  });
});
