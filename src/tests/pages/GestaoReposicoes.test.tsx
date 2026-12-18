import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import GestaoReposicoes from '@/pages/admin/GestaoReposicoes';
import Admin from '@/pages/Admin';
import { reposicoesApi, type ReposicaoPainelResponse } from '@/api/endpoints/reposicoes';
import { api } from '@/services/api';

vi.mock('@/services/api', () => ({
  api: {
    getOrderByIdFresh: vi.fn(),
    getOrderById: vi.fn(),
    getFormasPagamentoAtivas: vi.fn().mockResolvedValue([]),
    getReposicoesPorPedido: vi.fn().mockResolvedValue({ pedido_id: 10, como_origem: [], como_reposicao: null }),
  },
}));

vi.mock('@/api/endpoints/reposicoes', () => ({
  reposicoesApi: {
    getPainel: vi.fn(),
    updateStatus: vi.fn(),
  },
}));

vi.mock('@/api/endpoints/backups', () => ({
  backupsApi: { getHealthStatus: vi.fn().mockResolvedValue({ status: 'ok', version: '1', timestamp: '', checks: { api: 'ok', database: 'ok' } }) },
}));

const base = {
  data_solicitacao: '2026-12-10',
  prioridade: 'NORMAL',
  financeiro: false,
  conferencia: false,
  sublimacao: false,
  costura: false,
  expedicao: false,
  pronto: false,
  created_at: '2026-12-10T10:00:00',
  updated_at: '2026-12-10T10:00:00',
  zero_values: true,
};

const painel: ReposicaoPainelResponse = {
  counts: { total: 2, abertas: 1, atrasadas: 1, Pendente: 1, 'Em Processamento': 0, 'Concluída': 1, Cancelada: 0 },
  items: [
    {
      ...base,
      id: 1,
      numero: 'REP-1',
      order_id: 10,
      motivo: 'Erro de cor',
      status: 'Pendente',
      data_entrega_prevista: '2026-12-01',
      replacement_order_id: 11,
      pedido_numero: '000105',
      pedido_cliente: 'Cliente A',
      replacement_numero: '000106',
      atrasada: true,
    },
    {
      ...base,
      id: 2,
      numero: 'REP-2',
      order_id: 10,
      motivo: 'Rasgo',
      status: 'Concluída',
      data_entrega_prevista: null,
      atrasada: false,
    },
  ],
};

describe('GestaoReposicoes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(reposicoesApi.getPainel).mockResolvedValue(painel);
  });

  it('mostra contadores reais, vinculos e destaca atrasadas', async () => {
    render(<GestaoReposicoes />);

    expect(await screen.findByText('REP-1')).toBeInTheDocument();
    expect(screen.getByTestId('reposicoes-count-abertas')).toHaveTextContent('1');
    expect(screen.getByTestId('reposicoes-count-atrasadas')).toHaveTextContent('1');
    expect(screen.getByTestId('reposicoes-count-total')).toHaveTextContent('2');
    expect(screen.getByText('#000105')).toBeInTheDocument();
    expect(screen.getByText('#000106')).toBeInTheDocument();
    expect(screen.getByText('Cliente A')).toBeInTheDocument();
    expect(screen.getByText('01/12/2026')).toBeInTheDocument();
  });

  it('filtra por status consultando o backend', async () => {
    render(<GestaoReposicoes />);
    await screen.findByText('REP-1');

    fireEvent.click(screen.getByRole('button', { name: 'Concluídas' }));
    await waitFor(() => {
      expect(reposicoesApi.getPainel).toHaveBeenLastCalledWith({ status: 'Concluída' });
    });
  });

  it('atualiza status pelo botao de acao e recarrega o painel', async () => {
    vi.mocked(reposicoesApi.updateStatus).mockResolvedValueOnce({} as never);
    render(<GestaoReposicoes />);
    await screen.findByText('REP-1');

    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => {
      expect(reposicoesApi.updateStatus).toHaveBeenCalledWith(1, 'Em Processamento');
      expect(reposicoesApi.getPainel).toHaveBeenCalledTimes(2);
    });
  });

  it('mantem a tela estavel quando a atualizacao falha e exibe estado vazio', async () => {
    vi.mocked(reposicoesApi.updateStatus).mockRejectedValueOnce({ response: { data: { detail: 'Status inválido' } } });
    render(<GestaoReposicoes />);
    await screen.findByText('REP-1');
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => expect(reposicoesApi.updateStatus).toHaveBeenCalledTimes(1));
    expect(screen.getByText('REP-1')).toBeInTheDocument();

    vi.mocked(reposicoesApi.getPainel).mockResolvedValue({ counts: { total: 0 }, items: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Canceladas' }));
    expect(await screen.findByText(/nenhuma reposição encontrada/i)).toBeInTheDocument();
  });

  it('abre a Ficha de Pedido ao clicar no número do pedido original ou da reposição', async () => {
    vi.mocked(api.getOrderByIdFresh).mockResolvedValueOnce({
      id: 11,
      numero: '000106',
      cliente: 'Cliente Ficha Vinculada',
      customer_name: 'Cliente Ficha Vinculada',
      address: '',
      status: 'Pendente' as never,
      total_value: 0,
      items: [],
    });

    render(<GestaoReposicoes />);
    const repBtn = await screen.findByRole('button', { name: '#000106' });
    fireEvent.click(repBtn);

    await waitFor(() => {
      expect(api.getOrderByIdFresh).toHaveBeenCalledWith(11);
    });
    expect(await screen.findByText('Cliente Ficha Vinculada')).toBeInTheDocument();
  });
});

describe('Admin - card de Reposições', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exibe o contador real de reposicoes abertas e atrasadas', async () => {
    vi.mocked(reposicoesApi.getPainel).mockResolvedValue(painel);
    render(<Admin />);

    expect(await screen.findByText('Reposições')).toBeInTheDocument();
    expect(await screen.findByText('1 abertas (1 atrasadas)')).toBeInTheDocument();
  });

  it('nao quebra e nao exibe numeros falsos quando o painel falha', async () => {
    vi.mocked(reposicoesApi.getPainel).mockRejectedValue(new Error('offline'));
    render(<Admin />);

    expect(await screen.findByText('Reposições')).toBeInTheDocument();
    expect(screen.getByText('Acompanhar')).toBeInTheDocument();
    expect(screen.queryByText('12 ativos')).not.toBeInTheDocument();
  });
});

