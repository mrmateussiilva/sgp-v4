import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '../test-utils';
import { AdminStatusBanner } from '@/components/admin/AdminStatusBanner';
import { backupsApi } from '@/api/endpoints/backups';

const navigateMock = vi.fn();

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

vi.mock('@/api/endpoints/backups', () => ({
  backupsApi: {
    getHealthStatus: vi.fn(),
  },
}));

describe('AdminStatusBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exibe status Sincronizado com idade do último backup quando /health retorna ok', async () => {
    vi.mocked(backupsApi.getHealthStatus).mockResolvedValueOnce({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-14T22:00:00Z',
      checks: { api: 'ok', database: 'ok', backup: 'ok' },
      backup: {
        status: 'ok',
        auto_backup_enabled: true,
        total_backups: 3,
        version_synced: true,
        mirror_accessible: false,
        latest_backup: {
          filename: 'banco_startup_v1.4.4.db',
          kind: 'startup',
          size_bytes: 1024,
          created_at: '2026-12-14T21:45:00Z',
          age_hours: 0.25,
        },
      },
    });

    render(<AdminStatusBanner />);

    expect(await screen.findByText(/backup há 15 min/i)).toBeInTheDocument();
    expect(screen.getByText('Sincronizado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /gerenciar backups/i }));
    expect(navigateMock).toHaveBeenCalledWith('/dashboard/admin/backups');
  });

  it('exibe alerta Atenção quando backup está em warning', async () => {
    vi.mocked(backupsApi.getHealthStatus).mockResolvedValueOnce({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-14T22:00:00Z',
      checks: { api: 'ok', database: 'ok', backup: 'warning' },
      backup: {
        status: 'warning',
        auto_backup_enabled: true,
        total_backups: 0,
        version_synced: false,
        mirror_accessible: false,
        latest_backup: null,
      },
    });

    render(<AdminStatusBanner />);

    expect(await screen.findByText(/nenhum backup encontrado/i)).toBeInTheDocument();
    expect(screen.getByText('Atenção')).toBeInTheDocument();
  });

  it('exibe Banco instável quando checks.database falha e não quebra se /health rejeitar', async () => {
    vi.mocked(backupsApi.getHealthStatus).mockResolvedValueOnce({
      status: 'degraded',
      version: '1.4.4',
      timestamp: '2026-12-14T22:00:00Z',
      checks: { api: 'ok', database: 'error', backup: 'ok' },
    });

    const { unmount } = render(<AdminStatusBanner />);
    expect(await screen.findByText('Banco instável')).toBeInTheDocument();
    unmount();

    // Falha de rede silenciosa não deve derrubar a renderização
    vi.mocked(backupsApi.getHealthStatus).mockRejectedValueOnce(new Error('Network Error'));
    render(<AdminStatusBanner />);
    expect(screen.getByRole('button', { name: /gerenciar backups/i })).toBeInTheDocument();
  });

  it('mostra idade e limite quando o backup mais recente esta desatualizado', async () => {
    vi.mocked(backupsApi.getHealthStatus).mockResolvedValueOnce({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-14T22:00:00Z',
      checks: { api: 'ok', database: 'ok', backup: 'warning' },
      backup: {
        status: 'warning',
        auto_backup_enabled: true,
        total_backups: 1,
        version_synced: true,
        mirror_accessible: false,
        stale_hours: 6,
        is_stale: true,
        latest_backup: {
          filename: 'banco_manual.db',
          kind: 'manual',
          size_bytes: 10,
          created_at: '2026-12-14T10:00:00Z',
          age_hours: 12.5,
        },
      },
    });

    render(<AdminStatusBanner />);

    expect(await screen.findByText(/backup desatualizado \(há 12\.5 h, limite 6 h\)/i)).toBeInTheDocument();
    expect(screen.getByText('Atenção')).toBeInTheDocument();
  });

  it('prioriza alerta quando o ultimo teste de restauracao falhou', async () => {
    vi.mocked(backupsApi.getHealthStatus).mockResolvedValueOnce({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-14T22:00:00Z',
      checks: { api: 'ok', database: 'ok', backup: 'warning' },
      backup: {
        status: 'warning',
        auto_backup_enabled: true,
        total_backups: 1,
        version_synced: true,
        mirror_accessible: false,
        latest_backup: null,
        last_rehearsal: {
          ok: false,
          ran_at: '2026-12-14T21:00:00Z',
          backup_file: 'x.db',
          integrity: null,
          tables: {},
          live_tables: {},
          missing_critical_tables: [],
          error: 'corrompido',
        },
      },
    });

    render(<AdminStatusBanner />);

    expect(await screen.findByText(/último teste de restauração FALHOU/i)).toBeInTheDocument();
  });
});
