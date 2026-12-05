import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/api/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  setAuthToken: vi.fn(),
}));

import { apiClient, setAuthToken } from '@/api/client';
import { useAuthStore } from '@/store/authStore';
import {
  customersApi,
  clearClientesCache,
  getCachedClientes,
  isClientesCacheFresh,
} from '@/api/endpoints/customers';

const mocked = apiClient as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

const cliente = (id: number, nome = `Cliente ${id}`) => ({ id, nome });

describe('customersApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearClientesCache();
    useAuthStore.setState({ sessionToken: 'token-teste' } as never);
  });

  describe('sessão', () => {
    it('lança erro e não chama a API quando não há token', async () => {
      useAuthStore.setState({ sessionToken: null } as never);

      await expect(customersApi.getClientes()).rejects.toThrow('Sessão expirada');
      expect(mocked.get).not.toHaveBeenCalled();
    });

    it('propaga o token da sessão para o apiClient', async () => {
      mocked.get.mockResolvedValue({ data: [] });

      await customersApi.getClientes();

      expect(setAuthToken).toHaveBeenCalledWith('token-teste');
    });
  });

  describe('getClientes', () => {
    it('busca em /clientes/ e devolve response.data', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1), cliente(2)] });

      const result = await customersApi.getClientes();

      expect(mocked.get).toHaveBeenCalledWith('/clientes/');
      expect(result).toEqual([cliente(1), cliente(2)]);
    });

    it('trata resposta sem dados como lista vazia', async () => {
      mocked.get.mockResolvedValue({ data: undefined });

      expect(await customersApi.getClientes()).toEqual([]);
    });

    it('usa o cache na segunda chamada', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });

      await customersApi.getClientes();
      await customersApi.getClientes();

      expect(mocked.get).toHaveBeenCalledTimes(1);
      expect(isClientesCacheFresh()).toBe(true);
      expect(getCachedClientes()).toEqual([cliente(1)]);
    });

    it('ignora o cache com forceRefresh', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });

      await customersApi.getClientes();
      await customersApi.getClientes(true);

      expect(mocked.get).toHaveBeenCalledTimes(2);
    });

    it('refaz a busca quando o cache expira (TTL de 60s)', async () => {
      vi.useFakeTimers();
      try {
        mocked.get.mockResolvedValue({ data: [cliente(1)] });

        await customersApi.getClientes();
        vi.advanceTimersByTime(61_000);
        await customersApi.getClientes();

        expect(mocked.get).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('getClienteById', () => {
    it('busca /clientes/:id e devolve response.data', async () => {
      mocked.get.mockResolvedValue({ data: cliente(7) });

      const result = await customersApi.getClienteById(7);

      expect(mocked.get).toHaveBeenCalledWith('/clientes/7');
      expect(result).toEqual(cliente(7));
    });
  });

  describe('mutações', () => {
    it('createCliente envia POST, devolve o criado e invalida o cache', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });
      await customersApi.getClientes();
      expect(getCachedClientes()).not.toBeNull();

      mocked.post.mockResolvedValue({ data: cliente(2, 'Novo') });
      const created = await customersApi.createCliente({ nome: 'Novo' } as never);

      expect(mocked.post).toHaveBeenCalledWith('/clientes/', { nome: 'Novo' });
      expect(created).toEqual(cliente(2, 'Novo'));
      expect(getCachedClientes()).toBeNull();
    });

    it('updateCliente envia PATCH em /clientes/:id e invalida o cache', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });
      await customersApi.getClientes();

      const payload = { id: 1, nome: 'Editado' };
      mocked.patch.mockResolvedValue({ data: payload });
      const updated = await customersApi.updateCliente(payload as never);

      expect(mocked.patch).toHaveBeenCalledWith('/clientes/1', payload);
      expect(updated).toEqual(payload);
      expect(getCachedClientes()).toBeNull();
    });

    it('deleteCliente envia DELETE, devolve true e invalida o cache', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });
      await customersApi.getClientes();

      mocked.delete.mockResolvedValue({ data: null });
      const ok = await customersApi.deleteCliente(1);

      expect(mocked.delete).toHaveBeenCalledWith('/clientes/1');
      expect(ok).toBe(true);
      expect(getCachedClientes()).toBeNull();
    });

    it('não invalida o cache quando a mutação falha', async () => {
      mocked.get.mockResolvedValue({ data: [cliente(1)] });
      await customersApi.getClientes();

      mocked.post.mockRejectedValue(new Error('500'));

      await expect(customersApi.createCliente({ nome: 'X' } as never)).rejects.toThrow('500');
      expect(getCachedClientes()).toEqual([cliente(1)]);
    });
  });

  describe('importClientesBulk', () => {
    it('importa os válidos e reporta os que falharam com o índice', async () => {
      mocked.post
        .mockResolvedValueOnce({ data: cliente(1, 'A') })
        .mockRejectedValueOnce(new Error('Nome duplicado'))
        .mockResolvedValueOnce({ data: cliente(3, 'C') });

      const result = await customersApi.importClientesBulk([
        { nome: 'A' },
        { nome: 'B' },
        { nome: 'C' },
      ] as never);

      expect(result.imported.map((c: { nome: string }) => c.nome)).toEqual(['A', 'C']);
      expect(result.errors).toEqual([{ index: 1, nome: 'B', message: 'Nome duplicado' }]);
    });

    it('converte campos nulos em undefined no payload', async () => {
      mocked.post.mockResolvedValue({ data: cliente(1, 'A') });

      await customersApi.importClientesBulk([
        { nome: 'A', cep: null, cidade: null, estado: null, telefone: null },
      ] as never);

      expect(mocked.post).toHaveBeenCalledWith('/clientes/', {
        nome: 'A',
        cep: undefined,
        cidade: undefined,
        estado: undefined,
        telefone: undefined,
      });
    });

    it('usa mensagem padrão quando o erro não é um Error', async () => {
      mocked.post.mockRejectedValue('falhou');

      const result = await customersApi.importClientesBulk([{ nome: 'A' }] as never);

      expect(result.errors[0].message).toBe('Falha nativa desconhecida ao importar cliente');
    });
  });
});
