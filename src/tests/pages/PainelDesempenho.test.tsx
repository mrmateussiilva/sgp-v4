import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import PainelDesempenho from '@/pages/PainelDesempenho';
import { api } from '@/services/api';
import { OrderStatus, type OrderWithItems } from '@/types';

vi.mock('@/services/api', () => ({
  api: {
    getOrders: vi.fn(),
  },
}));

vi.mock('@/components/dashboard/DashboardCharts', () => ({
  DashboardCharts: () => <div data-testid="dashboard-charts" />,
}));
vi.mock('@/components/dashboard/ProductionMixChart', () => ({
  ProductionMixChart: () => <div data-testid="production-mix-chart" />,
}));
vi.mock('@/components/dashboard/MaterialSalesChart', () => ({
  MaterialSalesChart: ({ data }: { data: Array<{ label: string; totalVendido: number }> }) => (
    <div data-testid="material-sales-chart">
      {data.map((d) => `${d.label}:${d.totalVendido}`).join('|')}
    </div>
  ),
}));

const sampleOrders: OrderWithItems[] = [
  {
    id: 1,
    numero: '0001',
    cliente: 'Cliente Alpha',
    customer_name: 'Cliente Alpha',
    address: 'São Paulo',
    total_value: 500,
    valor_total: 500,
    status: OrderStatus.Concluido,
    data_entrada: '2026-12-10',
    created_at: '2026-12-10T15:00:00Z',
    items: [],
  },
];

describe('PainelDesempenho', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(api.getOrders).mockResolvedValue(sampleOrders);
  });

  it('envia data_inicio, data_fim e date_mode para api.getOrders ao buscar', async () => {
    localStorage.setItem('dashboard_startDate', '2026-12-01');
    localStorage.setItem('dashboard_endDate', '2026-12-14');
    localStorage.setItem('dashboard_dateMode', 'criacao');

    render(<PainelDesempenho />);

    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));

    await waitFor(() => {
      expect(api.getOrders).toHaveBeenCalledWith({
        data_inicio: '2026-12-01',
        data_fim: '2026-12-14',
        date_mode: 'criacao',
      });
    });
  });

  it('recarrega da API ao clicar em preset após busca ativa', async () => {
    localStorage.setItem('dashboard_startDate', '2026-12-01');
    localStorage.setItem('dashboard_endDate', '2026-12-14');
    localStorage.setItem('dashboard_dateMode', 'entrada');

    render(<PainelDesempenho />);

    // Preset antes de buscar apenas preenche datas sem disparar request
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    expect(api.getOrders).not.toHaveBeenCalled();

    // Primeira busca ativa o modo pesquisado
    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));
    await waitFor(() => {
      expect(api.getOrders).toHaveBeenCalledTimes(1);
    });

    // Preset após busca ativa refaz consulta filtrada na API
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }));
    await waitFor(() => {
      expect(api.getOrders).toHaveBeenCalledTimes(2);
    });
  });

  it('bloqueia busca quando data inicial é maior que data final', () => {
    localStorage.setItem('dashboard_startDate', '2026-12-20');
    localStorage.setItem('dashboard_endDate', '2026-12-10');

    render(<PainelDesempenho />);
    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));

    expect(api.getOrders).not.toHaveBeenCalled();
  });

  it('exibe mensagem de erro limpa quando a API falha', async () => {
    localStorage.setItem('dashboard_startDate', '2026-12-01');
    localStorage.setItem('dashboard_endDate', '2026-12-14');
    vi.mocked(api.getOrders).mockRejectedValueOnce(new Error('500 Internal Server Error'));

    render(<PainelDesempenho />);
    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));

    expect(
      await screen.findByText(/não foi possível carregar os pedidos da api/i)
    ).toBeInTheDocument();
  });

  it('descarta resposta antiga fora de ordem (race condition entre presets)', async () => {
    localStorage.setItem('dashboard_startDate', '2026-12-01');
    localStorage.setItem('dashboard_endDate', '2026-12-14');
    localStorage.setItem('dashboard_dateMode', 'entrada');

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    let resolveSlow!: (orders: OrderWithItems[]) => void;
    const slowPromise = new Promise<OrderWithItems[]>((resolve) => {
      resolveSlow = resolve;
    });

    const freshOrder: OrderWithItems = {
      ...sampleOrders[0],
      id: 99,
      cliente: 'Cliente Mais Recente',
      customer_name: 'Cliente Mais Recente',
      data_entrada: todayIso,
      valor_total: 999,
      total_value: 999,
    };

    vi.mocked(api.getOrders)
      .mockResolvedValueOnce(sampleOrders) // busca inicial ativa isSearched
      .mockReturnValueOnce(slowPromise)    // preset '7 dias' (lento)
      .mockResolvedValueOnce([freshOrder]); // preset 'Hoje' (rápido)

    render(<PainelDesempenho />);

    // 1. Busca inicial para ativar isSearched
    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));
    await waitFor(() => {
      expect(api.getOrders).toHaveBeenCalledTimes(1);
    });

    // 2. Dispara preset '7 dias' (lento) e antes de resolver clica em 'Hoje' (rápido)
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }));

    await waitFor(() => {
      expect(api.getOrders).toHaveBeenCalledTimes(3);
    });

    // 3. Agora a requisição lenta de '7 dias' resolve atrasada — deve ser descartada por requestSeqRef
    resolveSlow([
      {
        ...sampleOrders[0],
        id: 1,
        cliente: 'Cliente Antigo Obsoleto',
        customer_name: 'Cliente Antigo Obsoleto',
        data_entrada: todayIso,
      },
    ]);

    await waitFor(() => {
      expect(screen.queryByText('Cliente Antigo Obsoleto')).not.toBeInTheDocument();
    });
  });

  it('exibe a aba Vendas por Material com dados agrupados dos itens', async () => {
    localStorage.setItem('dashboard_startDate', '2026-12-01');
    localStorage.setItem('dashboard_endDate', '2026-12-14');
    localStorage.setItem('dashboard_dateMode', 'entrada');
    vi.mocked(api.getOrders).mockResolvedValueOnce([
      {
        ...sampleOrders[0],
        items: [
          {
            id: 1,
            order_id: 1,
            item_name: 'Painel Tactel',
            tipo_producao: 'painel',
            tecido: 'Tactel',
            quantity: 2,
            unit_price: 250,
            subtotal: 500,
          },
        ],
      },
    ]);

    render(<PainelDesempenho />);
    fireEvent.click(screen.getByRole('button', { name: /atualizar dashboard/i }));

    const matTab = await screen.findByRole('tab', { name: /vendas por material/i });
    fireEvent.mouseDown(matTab);
    fireEvent.click(matTab);

    expect(await screen.findByTestId('material-sales-chart')).toHaveTextContent('Tactel:500');
  });
});

