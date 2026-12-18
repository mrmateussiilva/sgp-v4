import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import GestaoMateriais from '@/pages/admin/GestaoMateriais';
import Admin from '@/pages/Admin';
import { useAuthStore } from '@/store/authStore';
import { getMateriais, updateMaterial } from '@/services/api';
import { resourcesApi } from '@/api/endpoints/resources';

vi.mock('@/services/api', () => ({
  getMateriais: vi.fn(),
  createMaterial: vi.fn(),
  updateMaterial: vi.fn(),
  deleteMaterial: vi.fn(),
}));

vi.mock('@/api/endpoints/resources', () => ({
  resourcesApi: {
    adjustMaterialStock: vi.fn(),
    getMaterialStockSummary: vi.fn(),
    getSgeStatus: vi.fn(),
    getSgeProdutos: vi.fn(),
    importarProdutosSge: vi.fn(),
  },
}));

vi.mock('@/api/endpoints/reposicoes', () => ({
  reposicoesApi: {
    getPainel: vi.fn().mockResolvedValue({ counts: { abertas: 0, atrasadas: 0 }, items: [] }),
  },
}));

vi.mock('@/api/endpoints/audit', () => ({
  auditApi: {
    listAuditLogs: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('@/api/endpoints/backups', () => ({
  backupsApi: {
    getHealthStatus: vi.fn().mockResolvedValue({
      status: 'ok',
      version: '1.4.4',
      timestamp: '2026-12-17T22:00:00Z',
      checks: { api: 'ok', database: 'ok' },
    }),
  },
}));

const sampleMaterials = [
  { id: 1, nome: 'Tactel Premium', tipo: 'TECIDO', valor_metro: 25, estoque_metros: 0, estoque_minimo: 15, sge_produto_id: 17, ativo: true },
  { id: 2, nome: 'Lona Frontlit', tipo: 'LONA', valor_metro: 30, estoque_metros: 8, estoque_minimo: 10, sge_produto_id: null, ativo: true },
  { id: 3, nome: 'Helanca Light', tipo: 'TECIDO', valor_metro: 22, estoque_metros: 60, estoque_minimo: 10, sge_produto_id: null, ativo: true },
];

describe('GestaoMateriais - estoque mínimo e ajuste rápido', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ sessionToken: 'token-admin' });
    vi.mocked(getMateriais).mockResolvedValue(sampleMaterials as never);
    vi.mocked(resourcesApi.getSgeStatus).mockResolvedValue({
      enabled: true,
      token_configured: true,
      base_url: 'https://sge.finderbit.com.br',
      materiais_vinculados: 1,
      materiais_ativos: 3,
    });
    vi.mocked(resourcesApi.getSgeProdutos).mockResolvedValue([
      { id: 17, nome: 'Tactel Premium', unidade: 'M', saldo: '50' },
      { id: 23, nome: 'Lona Frontlit', unidade: 'M', saldo: '30' },
    ]);
    vi.mocked(resourcesApi.importarProdutosSge).mockResolvedValue({
      criados: 1,
      atualizados: 1,
      total_sge: 2,
    });
  });

  it('destaca materiais zerados e abaixo do mínimo e permite filtrar', async () => {
    render(<GestaoMateriais />);

    expect(await screen.findByText('Tactel Premium')).toBeInTheDocument();
    expect(screen.getByText('SGE #17')).toBeInTheDocument();
    expect(screen.getByText('Zerado')).toBeInTheDocument();
    expect(screen.getByText('Estoque baixo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /zerados \(1\)/i }));
    expect(screen.getByText('Tactel Premium')).toBeInTheDocument();
    expect(screen.queryByText('Lona Frontlit')).not.toBeInTheDocument();
    expect(screen.queryByText('Helanca Light')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /abaixo do mínimo \(2\)/i }));
    expect(screen.getByText('Tactel Premium')).toBeInTheDocument();
    expect(screen.getByText('Lona Frontlit')).toBeInTheDocument();
    expect(screen.queryByText('Helanca Light')).not.toBeInTheDocument();
  });

  it('abre modal de ajuste rápido e envia delta_metros e novo_estoque', async () => {
    vi.mocked(resourcesApi.adjustMaterialStock).mockResolvedValue({
      ...sampleMaterials[0],
      estoque_metros: 40,
    });

    render(<GestaoMateriais />);
    await screen.findByText('Tactel Premium');

    fireEvent.click(screen.getByRole('button', { name: 'Ajustar estoque de Tactel Premium' }));
    fireEvent.change(screen.getByLabelText(/quantidade a somar ou subtrair/i), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText(/motivo/i), {
      target: { value: 'Chegou rolo novo' },
    });
    fireEvent.click(screen.getByRole('button', { name: /aplicar ajuste/i }));

    await waitFor(() => {
      expect(resourcesApi.adjustMaterialStock).toHaveBeenCalledWith(1, {
        delta_metros: 40,
        motivo: 'Chegou rolo novo',
      });
      expect(getMateriais).toHaveBeenCalledTimes(2);
    });
  });

  it('exibe status SGE, filtra por vínculo e permite vincular rapidamente um material', async () => {
    vi.mocked(updateMaterial).mockResolvedValue({
      ...sampleMaterials[1],
      sge_produto_id: 23,
    } as never);

    render(<GestaoMateriais embedded />);

    expect(await screen.findByText('Ativa')).toBeInTheDocument();
    expect(screen.getByText('1 de 3 ativos vinculados')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /sem vínculo sge \(2\)/i }));
    expect(screen.queryByText('Tactel Premium')).not.toBeInTheDocument();
    expect(screen.getByText('Lona Frontlit')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vincular Lona Frontlit ao SGE' }));
    fireEvent.change(screen.getByLabelText(/id do produto no sge/i), {
      target: { value: '23' },
    });
    fireEvent.click(screen.getByRole('button', { name: /salvar vínculo/i }));

    await waitFor(() => {
      expect(updateMaterial).toHaveBeenCalledWith(
        'token-admin',
        expect.objectContaining({
          id: 2,
          sge_produto_id: 23,
        })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /importar do sge/i }));
    await waitFor(() => {
      expect(resourcesApi.importarProdutosSge).toHaveBeenCalledTimes(1);
    });
  });
});

describe('Admin - card Materiais com resumo real', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exibe alertas de materiais zerados e abaixo do mínimo', async () => {
    vi.mocked(resourcesApi.getMaterialStockSummary).mockResolvedValueOnce({
      total: 4,
      ativos: 3,
      zerados: 1,
      abaixo_minimo: 2,
    });

    render(<Admin />);

    expect(await screen.findByText('1 zerado • 2 baixos')).toBeInTheDocument();
  });
});

