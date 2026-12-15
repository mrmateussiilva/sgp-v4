import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import GestaoAuditoria, { formatAuditDetail } from '@/pages/admin/GestaoAuditoria';
import Admin from '@/pages/Admin';
import { auditApi, type AuditLogEntry } from '@/api/endpoints/audit';

vi.mock('@/api/endpoints/audit', () => ({
  auditApi: {
    listAuditLogs: vi.fn(),
  },
}));

vi.mock('@/api/endpoints/reposicoes', () => ({
  reposicoesApi: {
    getPainel: vi.fn().mockResolvedValue({ counts: { abertas: 0, atrasadas: 0 }, items: [] }),
  },
}));

vi.mock('@/api/endpoints/backups', () => ({
  backupsApi: {
    getHealthStatus: vi.fn().mockResolvedValue({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-15T22:00:00Z',
      checks: { api: 'ok', database: 'ok' },
    }),
  },
}));

const sampleLogs: AuditLogEntry[] = [
  {
    id: 3,
    created_at: '2026-12-15T22:15:00Z',
    user_id: null,
    username: 'maria',
    action: 'login_failed',
    entity: null,
    entity_id: null,
    detail: JSON.stringify({ reason: 'bad_password', locked: true }),
    ip: '127.0.0.1',
    success: false,
  },
  {
    id: 2,
    created_at: '2026-12-15T22:10:00Z',
    user_id: 1,
    username: 'admin',
    action: 'user_updated',
    entity: 'user',
    entity_id: '5',
    detail: JSON.stringify({ target: 'operador', fields: ['is_active', 'password'], password_changed: true }),
    ip: '127.0.0.1',
    success: true,
  },
  {
    id: 1,
    created_at: '2026-12-15T22:00:00Z',
    user_id: 1,
    username: 'admin',
    action: 'backup_created',
    entity: 'backup',
    entity_id: 'banco_manual-20261215.db',
    detail: JSON.stringify({ size_bytes: 1024 * 1024 }),
    ip: '127.0.0.1',
    success: true,
  },
];

describe('GestaoAuditoria', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auditApi.listAuditLogs).mockResolvedValue(sampleLogs);
  });

  it('formata detalhes JSON em português legível sem expor JSON bruto', () => {
    expect(formatAuditDetail(JSON.stringify({ reason: 'bad_password', locked: true }))).toBe(
      'Senha incorreta • Bloqueio temporário ativado'
    );
    expect(formatAuditDetail(JSON.stringify({ retry_after_seconds: 605 }))).toBe('Aguardar ~11 min');
    expect(formatAuditDetail(null)).toBe('—');
  });

  it('renderiza contadores de resumo e linhas formatadas da trilha de auditoria', async () => {
    render(<GestaoAuditoria />);

    expect(await screen.findByText('Login recusado')).toBeInTheDocument();
    expect(screen.getByTestId('audit-count-total')).toHaveTextContent('3');
    expect(screen.getByTestId('audit-count-success')).toHaveTextContent('2');
    expect(screen.getByTestId('audit-count-failures')).toHaveTextContent('1');
    expect(screen.getByTestId('audit-count-users')).toHaveTextContent('2');
    expect(screen.getByText(/Senha incorreta • Bloqueio temporário ativado/i)).toBeInTheDocument();
    expect(screen.getByText(/Alvo: operador/i)).toBeInTheDocument();
    expect(screen.getByText(/Tamanho: 1\.00 MB/i)).toBeInTheDocument();
  });

  it('aplica filtros por resultado, ação e usuário e permite limpar filtros', async () => {
    render(<GestaoAuditoria />);
    await screen.findByText('Login recusado');

    fireEvent.click(screen.getByRole('button', { name: 'Falhas / Bloqueios' }));
    await waitFor(() => {
      expect(auditApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ success: false, offset: 0, limit: 100 })
      );
    });

    fireEvent.change(screen.getByLabelText('Filtrar por ação'), {
      target: { value: 'login_blocked' },
    });
    await waitFor(() => {
      expect(auditApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: 'login_blocked', success: false })
      );
    });

    const userInput = screen.getByLabelText('Filtrar por usuário');
    fireEvent.change(userInput, { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: /buscar/i }));

    await waitFor(() => {
      expect(auditApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ username: 'admin', action: 'login_blocked', success: false })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /limpar filtros/i }));
    await waitFor(() => {
      expect(auditApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: undefined,
          username: undefined,
          success: undefined,
          offset: 0,
        })
      );
    });
  });

  it('carrega próxima página com offset quando há 100 registros e exibe estado vazio', async () => {
    const fullPage: AuditLogEntry[] = Array.from({ length: 100 }, (_, i) => ({
      ...sampleLogs[1],
      id: 200 - i,
    }));
    vi.mocked(auditApi.listAuditLogs)
      .mockResolvedValueOnce(fullPage)
      .mockResolvedValueOnce([{ ...sampleLogs[2], id: 99 }]);

    const { unmount } = render(<GestaoAuditoria />);
    const loadMoreBtn = await screen.findByRole('button', { name: /carregar mais registros/i });
    fireEvent.click(loadMoreBtn);

    await waitFor(() => {
      expect(auditApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 100, limit: 100 })
      );
      expect(screen.getByTestId('audit-count-total')).toHaveTextContent('101');
    });
    unmount();

    vi.mocked(auditApi.listAuditLogs).mockResolvedValueOnce([]);
    render(<GestaoAuditoria />);
    expect(await screen.findByText(/nenhum evento de auditoria encontrado/i)).toBeInTheDocument();
  });
});

describe('Admin - card Trilha de Auditoria', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exibe quantidade de alertas recentes no card do Admin', async () => {
    vi.mocked(auditApi.listAuditLogs).mockResolvedValueOnce([sampleLogs[0], { ...sampleLogs[0], id: 4 }]);
    render(<Admin />);

    expect(await screen.findByText('Trilha de Auditoria')).toBeInTheDocument();
    expect(await screen.findByText('2 alertas')).toBeInTheDocument();
  });

  it('exibe Sem alertas quando não há falhas recentes', async () => {
    vi.mocked(auditApi.listAuditLogs).mockResolvedValueOnce([]);
    render(<Admin />);

    expect(await screen.findByText('Trilha de Auditoria')).toBeInTheDocument();
    expect(await screen.findByText('Sem alertas')).toBeInTheDocument();
  });
});

