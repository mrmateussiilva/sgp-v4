import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import GestaoMateriais from '@/pages/admin/GestaoMateriais';
import Admin from '@/pages/Admin';
import { useAuthStore } from '@/store/authStore';
import { getMateriais, updateMaterial, deleteMaterial } from '@/services/api';
import { resourcesApi } from '@/api/endpoints/resources';

vi.mock('@/services/api', () => ({
  api: {
    getOmieNfPermissoes: vi.fn().mockResolvedValue({
      allowed_setores: ['admin', 'financeiro'],
      can_emitir_nf: true,
    }),
    updateOmieNfPermissoes: vi.fn(),
  },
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
    updateSgeConfig: vi.fn(),
    getSgeFechamentoDia: vi.fn(),
    executarSgeFechamentoDia: vi.fn(),
    sincronizarSaldosSge: vi.fn(),
    getSgeHistorico: vi.fn(),
    reenviarPendentesSge: vi.fn(),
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
      auto_consumo_por_pedido: false,
    });
    vi.mocked(resourcesApi.updateSgeConfig).mockResolvedValue({
      auto_consumo_por_pedido: true,
    });
    vi.mocked(resourcesApi.getSgeFechamentoDia).mockResolvedValue({
      data: '2026-12-18',
      total_pedidos_dia: 2,
      pedidos_pendentes_count: 2,
      pedidos_ja_descontados_count: 0,
      pedidos_pendentes: [{ id: 1, numero: '1001', cliente: 'Cliente A' }],
      itens: [{ produto_id: 17, quantidade: '12.5', materiais: ['Tactel Premium'] }],
      pode_descontar: true,
    });
    vi.mocked(resourcesApi.executarSgeFechamentoDia).mockResolvedValue({
      ok: true,
      referencia: 'SGP-DIA-2026-12-18',
      pedidos_processados: 2,
      itens: [{ produto_id: 17, quantidade: '12.5', materiais: ['Tactel Premium'] }],
      movimentacao_ids: [801],
      mensagem: 'Baixa diária concluída',
    });
    vi.mocked(resourcesApi.sincronizarSaldosSge).mockResolvedValue({
      atualizados: 1,
      total_sge: 3,
    });
    vi.mocked(resourcesApi.getSgeHistorico).mockResolvedValue([
      {
        pedido_id: 1,
        pedido_numero: '1001',
        cliente: 'Cliente Teste',
        referencia: 'SGP-DIA-2026-12-18',
        status: 'enviado',
        mensagem: 'Baixa registrada no fechamento diário.',
        alerta_estorno: true,
      },
    ]);
    vi.mocked(resourcesApi.reenviarPendentesSge).mockResolvedValue({
      total_pendentes: 1,
      reenviados_ok: 1,
      ainda_com_erro: 0,
    });
    vi.mocked(resourcesApi.getSgeProdutos).mockResolvedValue([
      { id: 17, nome: 'Tactel Premium', unidade: 'M', saldo: '50', tipo_sugerido: 'TECIDO' },
      { id: 23, nome: 'Lona Frontlit', unidade: 'M', saldo: '30', tipo_sugerido: 'LONA' },
      { id: 26, nome: 'BLACK SOLVENTE', unidade: 'L', saldo: '3', tipo_sugerido: 'TINTA' },
    ]);
    vi.mocked(resourcesApi.importarProdutosSge).mockResolvedValue({
      criados: 2,
      atualizados: 0,
      total_sge: 3,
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
    const sgeOptionBtn = await screen.findByRole('button', { name: /#23/i });
    fireEvent.click(sgeOptionBtn);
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
    const confirmImportBtn = await screen.findByRole('button', { name: /importar selecionados \(2\)/i });
    fireEvent.click(confirmImportBtn);

    await waitFor(() => {
      expect(resourcesApi.importarProdutosSge).toHaveBeenCalledWith([
        { id: 17, tipo: 'TECIDO' },
        { id: 23, tipo: 'LONA' },
      ]);
    });

    // Alterna checkbox de desconto automático por pedido
    const autoCheckbox = screen.getByRole('checkbox', {
      name: /descontar automaticamente ao criar\/confirmar cada pedido/i,
    });
    fireEvent.click(autoCheckbox);
    await waitFor(() => {
      expect(resourcesApi.updateSgeConfig).toHaveBeenCalledWith(true);
    });

    // Abre modal de fechamento diário e confirma
    fireEvent.click(screen.getByRole('button', { name: /descontar gastos do dia/i }));
    const confirmDailyBtn = await screen.findByRole('button', {
      name: /confirmar desconto do dia no sge/i,
    });
    await waitFor(() => expect(confirmDailyBtn).not.toBeDisabled());
    fireEvent.click(confirmDailyBtn);
    await waitFor(() => {
      expect(resourcesApi.executarSgeFechamentoDia).toHaveBeenCalledTimes(1);
    });

    // Sincroniza saldos e abre histórico SGE
    fireEvent.click(screen.getByRole('button', { name: /sincronizar saldos/i }));
    await waitFor(() => {
      expect(resourcesApi.sincronizarSaldosSge).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /histórico sge/i }));
    expect(await screen.findByText('SGP-DIA-2026-12-18')).toBeInTheDocument();
    expect(screen.getByText('Estorno pendente')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /reenviar pendentes/i }));
    await waitFor(() => {
      expect(resourcesApi.reenviarPendentesSge).toHaveBeenCalledTimes(1);
    });
  }, 15000);

  it('pagina a tabela quando há mais de 15 materiais', async () => {
    const manyMaterials = Array.from({ length: 18 }, (_, i) => ({
      id: i + 1,
      nome: `Material Paginado ${i + 1}`,
      tipo: 'TECIDO',
      valor_metro: 20,
      estoque_metros: 50,
      estoque_minimo: 10,
      sge_produto_id: null,
      ativo: true,
    }));
    vi.mocked(getMateriais).mockResolvedValueOnce(manyMaterials as never);

    render(<GestaoMateriais embedded />);

    expect(await screen.findByText('Material Paginado 1')).toBeInTheDocument();
    expect(screen.queryByText('Material Paginado 16')).not.toBeInTheDocument();
    expect(screen.getByText(/Página 1 de 2/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /próxima/i }));
    expect(await screen.findByText('Material Paginado 16')).toBeInTheDocument();
    expect(screen.queryByText('Material Paginado 1')).not.toBeInTheDocument();
  }, 15000);

  it('exibe regra de baixa na tabela e simula abatimento no modal', async () => {
    vi.mocked(getMateriais).mockResolvedValueOnce([
      {
        id: 10,
        nome: 'Tactel Bobina',
        tipo: 'TECIDO',
        valor_metro: 25,
        estoque_metros: 80,
        estoque_minimo: 10,
        sge_produto_id: 17,
        modo_baixa: 'linear',
        largura_bobina: 1.5,
        perda_percent: 10,
        ativo: true,
      },
    ] as never);

    render(<GestaoMateriais embedded />);

    expect(await screen.findByText('Linear (1,50m)')).toBeInTheDocument();
    expect(screen.getByText('+10%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar Tactel Bobina' }));
    // Simulação padrão: 2,00 x 1,50 x 1 un em rolo 1,50m -> 2,00 m + 10% = 2,20 m lin.
    expect(await screen.findByTestId('simulacao-baixa-resultado')).toHaveTextContent('Abate: 2,20 m lin.');

    // Altera dimensões da simulação e margem de perda ao vivo
    fireEvent.change(screen.getByLabelText('Largura simulação'), { target: { value: '3,00' } });
    fireEvent.change(screen.getByLabelText('Quantidade simulação'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Margem de perda (%)'), { target: { value: '0' } });
    expect(screen.getByTestId('simulacao-baixa-resultado')).toHaveTextContent('Abate: 6,00 m lin.');
  });

  it('filtra por busca de texto e limpa seleção no modal de importação do SGE', async () => {
    render(<GestaoMateriais embedded />);
    await screen.findByText('Tactel Premium');

    fireEvent.change(screen.getByPlaceholderText(/buscar material/i), { target: { value: 'Lona' } });
    expect(screen.getByText('Lona Frontlit')).toBeInTheDocument();
    expect(screen.queryByText('Tactel Premium')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/buscar material/i), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /importar do sge/i }));
    await screen.findByRole('button', { name: /importar selecionados \(2\)/i });

    fireEvent.click(screen.getByRole('button', { name: /^limpar$/i }));
    expect(screen.getByRole('button', { name: /importar selecionados \(0\)/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /selecionar todos/i }));
    expect(screen.getByRole('button', { name: /importar selecionados \(3\)/i })).toBeInTheDocument();
  }, 15000);

  it('vincula múltiplos fornecedores SGE em um único material e exibe badge +N', async () => {
    vi.mocked(getMateriais).mockResolvedValueOnce([
      {
        id: 20,
        nome: 'TACTEL',
        tipo: 'TECIDO',
        valor_metro: 25,
        estoque_metros: 80,
        estoque_minimo: 10,
        sge_produto_id: 17,
        sge_vinculos_json: JSON.stringify([
          { produto_id: 17, nome: 'Tactel Premium' },
          { produto_id: 23, nome: 'Lona Frontlit' },
        ]),
        ativo: true,
      },
    ] as never);

    vi.mocked(updateMaterial).mockResolvedValueOnce({} as never);

    render(<GestaoMateriais embedded />);
    expect(await screen.findByText('SGE #17 (+1)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Editar vínculo SGE de TACTEL' }));
    expect(await screen.findByText('2 fornecedor(es) selecionado(s)')).toBeInTheDocument();
  });

  it('permite selecionar vários materiais na tabela e excluir em lote', async () => {
    vi.mocked(deleteMaterial).mockResolvedValue(true as never);
    render(<GestaoMateriais embedded />);

    await screen.findByText('Tactel Premium');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Tactel Premium' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Lona Frontlit' }));

    fireEvent.click(screen.getByRole('button', { name: /excluir selecionados \(2\)/i }));
    const confirmBtn = await screen.findByRole('button', { name: /^excluir \(2\)$/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(deleteMaterial).toHaveBeenCalledWith('token-admin', 1);
      expect(deleteMaterial).toHaveBeenCalledWith('token-admin', 2);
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

