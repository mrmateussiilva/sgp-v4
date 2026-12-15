import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/api/client', () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
  setAuthToken: vi.fn(),
}));

import { apiClient } from '@/api/client';
import { backupsApi } from '@/api/endpoints/backups';
import { useAuthStore } from '@/store/authStore';

describe('backupsApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ sessionToken: 'admin-jwt' });
  });

  it('consulta /admin/backups com limit', async () => {
    const mockData = { status: 'ok', total_backups: 2, backups: [] };
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: mockData } as never);

    const res = await backupsApi.getBackups(25);
    expect(apiClient.get).toHaveBeenCalledWith('/admin/backups', { params: { limit: 25 } });
    expect(res).toEqual(mockData);
  });

  it('dispara backup manual em POST /admin/backups', async () => {
    const mockCreated = { ok: true, backup: { filename: 'banco_manual-1.db' } };
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: mockCreated } as never);

    const res = await backupsApi.createManualBackup({ retention: 20 });
    expect(apiClient.post).toHaveBeenCalledWith('/admin/backups', null, {
      params: { retention: 20 },
    });
    expect(res).toEqual(mockCreated);
  });

  it('verifica integridade e baixa backup com encode do nome', async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { ok: true, integrity: 'ok' } } as never);
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: new Blob(['sqlite']) } as never);

    await backupsApi.verifyBackup('banco_startup_v1.4.4-2026.db');
    expect(apiClient.post).toHaveBeenCalledWith(
      '/admin/backups/banco_startup_v1.4.4-2026.db/verify'
    );

    const blob = await backupsApi.downloadBackup('banco_startup_v1.4.4-2026.db');
    expect(apiClient.get).toHaveBeenCalledWith(
      '/admin/backups/banco_startup_v1.4.4-2026.db/download',
      { responseType: 'blob' }
    );
    expect(blob).toBeInstanceOf(Blob);
  });

  it('consulta /health em modo silencioso', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { status: 'ok' } } as never);

    await backupsApi.getHealthStatus();
    expect(apiClient.get).toHaveBeenCalledWith('/health', {
      headers: { 'X-Silent-Request': 'true' },
    });
  });
});

