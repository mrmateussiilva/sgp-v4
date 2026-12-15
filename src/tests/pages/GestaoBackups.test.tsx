import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import GestaoBackups from '@/pages/admin/GestaoBackups';
import { backupsApi, type BackupStatusResponse } from '@/api/endpoints/backups';

vi.mock('@/api/endpoints/backups', () => ({
  backupsApi: {
    getBackups: vi.fn(),
    createManualBackup: vi.fn(),
    verifyBackup: vi.fn(),
    downloadBackup: vi.fn(),
    getHealthStatus: vi.fn(),
    rehearseRestore: vi.fn(),
  },
}));

const sampleResponse: BackupStatusResponse = {
  status: 'ok',
  auto_backup_enabled: true,
  backup_dir: '/srv/sgp/shared/backups',
  mirror_dir: 'D:\\Backups\\SGP',
  mirror_accessible: true,
  total_backups: 2,
  total_size_bytes: 2048 * 1024,
  database_size_bytes: 1024 * 1024,
  latest_backup: {
    filename: 'banco_startup_v1.4.4-20261214.db',
    kind: 'startup',
    size_bytes: 1024 * 1024,
    created_at: '2026-12-14T22:00:00Z',
    age_hours: 0.5,
  },
  version_stamp: '1.4.4:abcdef1234567890',
  last_version_backed_up: '1.4.4:abcdef1234567890',
  version_synced: true,
  backups: [
    {
      filename: 'banco_startup_v1.4.4-20261214.db',
      kind: 'startup',
      size_bytes: 1024 * 1024,
      created_at: '2026-12-14T22:00:00Z',
    },
    {
      filename: 'banco_manual-20261213.db',
      kind: 'manual',
      size_bytes: 1024 * 1024,
      created_at: '2026-12-13T18:00:00Z',
    },
  ],
};

describe('GestaoBackups Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(backupsApi.getBackups).mockResolvedValue(sampleResponse);
  });

  it('renderiza indicadores de saúde, versão protegida e tabela de backups', async () => {
    render(<GestaoBackups />);

    expect(await screen.findByText('banco_startup_v1.4.4-20261214.db')).toBeInTheDocument();
    expect(screen.getByText('Em dia')).toBeInTheDocument();
    expect(screen.getByText('Versão protegida')).toBeInTheDocument();
    expect(screen.getByText('Acessível')).toBeInTheDocument();
    expect(screen.getByText('Troca de versão')).toBeInTheDocument();
    expect(screen.getByText('Manual')).toBeInTheDocument();
  });

  it('dispara backup manual e recarrega a lista ao clicar em "Criar Backup Agora"', async () => {
    vi.mocked(backupsApi.createManualBackup).mockResolvedValueOnce({
      ok: true,
      backup: {
        filename: 'banco_manual-novo.db',
        kind: 'manual',
        size_bytes: 512000,
        created_at: '2026-12-14T22:30:00Z',
      },
      status: sampleResponse,
    });

    render(<GestaoBackups />);
    await screen.findByText('banco_startup_v1.4.4-20261214.db');

    fireEvent.click(screen.getByRole('button', { name: /criar backup agora/i }));

    await waitFor(() => {
      expect(backupsApi.createManualBackup).toHaveBeenCalledTimes(1);
      expect(backupsApi.getBackups).toHaveBeenCalledTimes(2);
    });
  });

  it('verifica integridade e faz download de um arquivo de backup', async () => {
    vi.mocked(backupsApi.verifyBackup).mockResolvedValueOnce({
      ok: true,
      filename: 'banco_startup_v1.4.4-20261214.db',
      integrity: 'ok',
    });
    vi.mocked(backupsApi.downloadBackup).mockResolvedValueOnce(new Blob(['sqlite']));
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock');
    URL.revokeObjectURL = vi.fn();

    render(<GestaoBackups />);
    await screen.findByText('banco_startup_v1.4.4-20261214.db');

    const verifyButtons = screen.getAllByRole('button', { name: /verificar/i });
    fireEvent.click(verifyButtons[0]);

    await waitFor(() => {
      expect(backupsApi.verifyBackup).toHaveBeenCalledWith('banco_startup_v1.4.4-20261214.db');
      expect(screen.getByRole('button', { name: /íntegro/i })).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Baixar banco_startup_v1.4.4-20261214.db' })
    );

    await waitFor(() => {
      expect(backupsApi.downloadBackup).toHaveBeenCalledWith('banco_startup_v1.4.4-20261214.db');
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it('exibe estado vazio e espelho não configurado quando não há backups', async () => {
    vi.mocked(backupsApi.getBackups).mockResolvedValueOnce({
      ...sampleResponse,
      status: 'warning',
      mirror_dir: null,
      mirror_accessible: false,
      total_backups: 0,
      total_size_bytes: 0,
      latest_backup: null,
      version_synced: false,
      backups: [],
    });

    render(<GestaoBackups />);

    expect(await screen.findByText(/nenhum arquivo de backup encontrado/i)).toBeInTheDocument();
    expect(screen.getByText('Atenção')).toBeInTheDocument();
    expect(screen.getByText('Não configurado')).toBeInTheDocument();
  });

  it('não marca como Íntegro quando verificação retorna 422 e reabilita botão se criação falhar', async () => {
    vi.mocked(backupsApi.verifyBackup).mockRejectedValueOnce({
      response: { status: 422, data: { detail: 'Backup corrompido' } },
    });
    vi.mocked(backupsApi.createManualBackup).mockRejectedValueOnce(new Error('Disco cheio'));

    render(<GestaoBackups />);
    await screen.findByText('banco_startup_v1.4.4-20261214.db');

    fireEvent.click(screen.getAllByRole('button', { name: /verificar/i })[0]);
    await waitFor(() => {
      expect(backupsApi.verifyBackup).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('button', { name: /íntegro/i })).not.toBeInTheDocument();

    const createBtn = screen.getByRole('button', { name: /criar backup agora/i });
    fireEvent.click(createBtn);
    await waitFor(() => {
      expect(backupsApi.createManualBackup).toHaveBeenCalledTimes(1);
      expect(createBtn).not.toBeDisabled();
    });
  });

  it('exibe status do ultimo teste de restauracao e executa o ensaio com sucesso', async () => {
    vi.mocked(backupsApi.getBackups).mockResolvedValue({ ...sampleResponse, last_rehearsal: null });
    vi.mocked(backupsApi.rehearseRestore).mockResolvedValueOnce({
      ok: true,
      ran_at: '2026-12-14T22:10:00Z',
      backup_file: 'banco_startup_v1.4.4-20261214.db',
      integrity: 'ok',
      tables: { pedidos: 3, user: 1 },
      live_tables: { pedidos: 3 },
      missing_critical_tables: [],
      error: null,
    });

    render(<GestaoBackups />);
    expect(await screen.findByTestId('rehearsal-status')).toHaveTextContent(/ainda não testada/i);

    fireEvent.click(screen.getByRole('button', { name: /testar restauração/i }));
    await waitFor(() => {
      expect(backupsApi.rehearseRestore).toHaveBeenCalledTimes(1);
      expect(backupsApi.getBackups).toHaveBeenCalledTimes(2);
    });
  });

  it('destaca falha do ensaio de restauracao e reabilita o botao', async () => {
    vi.mocked(backupsApi.getBackups).mockResolvedValue({
      ...sampleResponse,
      last_rehearsal: {
        ok: false,
        ran_at: '2026-12-14T22:10:00Z',
        backup_file: 'x.db',
        integrity: null,
        tables: {},
        live_tables: {},
        missing_critical_tables: ['user'],
        error: 'Tabelas críticas ausentes',
      },
    });
    vi.mocked(backupsApi.rehearseRestore).mockRejectedValueOnce({
      response: { status: 422, data: { detail: { report: { error: 'Tabelas críticas ausentes' } } } },
    });

    render(<GestaoBackups />);
    expect(await screen.findByTestId('rehearsal-status')).toHaveTextContent(/falhou: Tabelas críticas ausentes/i);

    const btn = screen.getByRole('button', { name: /testar restauração/i });
    fireEvent.click(btn);
    await waitFor(() => {
      expect(backupsApi.rehearseRestore).toHaveBeenCalledTimes(1);
      expect(btn).not.toBeDisabled();
    });
  });
});
