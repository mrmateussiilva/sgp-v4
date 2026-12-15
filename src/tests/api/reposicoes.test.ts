import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  setAuthToken: vi.fn(),
}));

import { apiClient } from '@/api/client';
import { reposicoesApi } from '@/api/endpoints/reposicoes';
import { useAuthStore } from '@/store/authStore';

describe('reposicoesApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ sessionToken: 'valid-jwt' });
  });

  it('createReposicao envia motivo normalizado (trimmed), replacement_order_id e zero_values', async () => {
    const mockResp = { id: 1, numero: 'REP-1', order_id: 10, replacement_order_id: 22, zero_values: true };
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: mockResp } as never);

    const res = await reposicoesApi.createReposicao({
      order_id: 10,
      replacement_order_id: 22,
      zero_values: true,
      motivo: '  Erro de costura  ',
      prioridade: 'ALTA',
    });

    expect(apiClient.post).toHaveBeenCalledWith('/reposicoes/', {
      order_id: 10,
      replacement_order_id: 22,
      zero_values: true,
      motivo: 'Erro de costura',
      prioridade: 'ALTA',
    });
    expect(res).toEqual(mockResp);
  });

  it('listReposicoes, getReposicao e deleteReposicao chamam os endpoints corretos', async () => {
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ data: [{ id: 1 }] } as never)
      .mockResolvedValueOnce({ data: { id: 1 } } as never);
    vi.mocked(apiClient.delete).mockResolvedValueOnce({ data: null } as never);

    expect(await reposicoesApi.listReposicoes({ order_id: 10 })).toEqual([{ id: 1 }]);
    expect(apiClient.get).toHaveBeenNthCalledWith(1, '/reposicoes/', {
      params: { order_id: 10 },
    });

    expect(await reposicoesApi.getReposicao(1)).toEqual({ id: 1 });
    expect(apiClient.get).toHaveBeenNthCalledWith(2, '/reposicoes/1');

    await reposicoesApi.deleteReposicao(1);
    expect(apiClient.delete).toHaveBeenCalledWith('/reposicoes/1');
  });
});

