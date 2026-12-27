import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AxiosError, type AxiosAdapter, type AxiosResponse } from 'axios';
import { apiClient, onApiFailure, setApiUrl } from '@/api/client';

describe('API Client - Retry e resiliência de GET', () => {
  let originalAdapter: AxiosAdapter | undefined;

  beforeEach(() => {
    originalAdapter = apiClient.defaults.adapter as AxiosAdapter | undefined;
    setApiUrl('http://localhost:8000');
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
  });

  it('deve fazer retry automático em GET transitório e NÃO acionar onApiFailure quando a 2ª tentativa passar', async () => {
    const failureListener = vi.fn();
    const unsubscribe = onApiFailure(failureListener);

    let attempts = 0;
    apiClient.defaults.adapter = vi.fn(async (config): Promise<AxiosResponse> => {
      attempts += 1;
      if (attempts === 1) {
        throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      }
      return {
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    });

    const response = await apiClient.get('/pedidos/teste-retry');
    unsubscribe();

    expect(attempts).toBe(2);
    expect(response.data).toEqual({ ok: true });
    expect(failureListener).not.toHaveBeenCalled();
  });

  it('deve acionar onApiFailure apenas após esgotar as tentativas de retry em GET', async () => {
    const failureListener = vi.fn();
    const unsubscribe = onApiFailure(failureListener);

    let attempts = 0;
    apiClient.defaults.adapter = vi.fn(async (config): Promise<AxiosResponse> => {
      attempts += 1;
      throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    });

    await expect(apiClient.get('/pedidos/teste-falha')).rejects.toThrow();
    unsubscribe();

    // 1 tentativa inicial + 2 retries = 3 tentativas
    expect(attempts).toBe(3);
    expect(failureListener).toHaveBeenCalledTimes(1);
  });

  it('NÃO deve fazer retry em POST para evitar duplicidade de mutação', async () => {
    const failureListener = vi.fn();
    const unsubscribe = onApiFailure(failureListener);

    let attempts = 0;
    apiClient.defaults.adapter = vi.fn(async (config): Promise<AxiosResponse> => {
      attempts += 1;
      throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    });

    await expect(apiClient.post('/pedidos/', { cliente: 'Teste' })).rejects.toThrow();
    unsubscribe();

    expect(attempts).toBe(1);
    expect(failureListener).toHaveBeenCalledTimes(1);
  });
});

