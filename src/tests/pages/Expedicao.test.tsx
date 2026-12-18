import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '../test-utils';
import Expedicao from '@/pages/Expedicao';
import { api } from '@/services/api';
import { usePageCacheStore } from '@/store/pageCacheStore';
import { OrderStatus, type OrderWithItems } from '@/types';

const SLOW = { timeout: 5000 };

vi.mock('@/services/api', () => ({
  api: {
    getOrders: vi.fn(),
    getOrdersPaginated: vi.fn(),
    updateOrderStatus: vi.fn(),
    batchUpdateStatus: vi.fn(),
    batchUndoExpedition: vi.fn(),
  },
}));

vi.mock('@/hooks/useRealtimeNotifications', () => ({
  useOrderRefresh: () => 0,
}));

const todayStr = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const makeOrder = (overrides: Partial<OrderWithItems>): OrderWithItems => ({
  id: 1,
  numero: '0101',
  cliente: 'Cliente Expedição',
  customer_name: 'Cliente Expedição',
  address: 'Campinas',
  cidade_cliente: 'Campinas',
  estado_cliente: 'SP',
  forma_envio: 'SEDEX',
  data_entrada: todayStr,
  data_entrega: todayStr,
  status: OrderStatus.EmProcessamento,
  prioridade: 'NORMAL',
  total_value: 150,
  pronto: false,
  conferencia: true,
  sublimacao: true,
  costura: true,
  expedicao: false,
  items: [
    {
      id: 10,
      order_id: 1,
      item_name: 'Painel Festa',
      quantity: 2,
      unit_price: 75,
      subtotal: 150,
      vendedor: 'V1',
    },
  ],
  ...overrides,
});

describe('Expedicao Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePageCacheStore.getState().setExpedicaoCache({
      orders: [],
      datePreset: 'fila_hoje',
      dataInicio: todayStr,
      dataFim: todayStr,
      searchQuery: '',
      formaFilter: '',
      activeTab: 'todos',
      apenasProntosProducao: false,
      ocultarExpedidos: false,
      lastQueryKey: '',
      lastFetchTime: 0,
    });
  });

  it('carrega pedidos via api.getOrders, exclui cancelados e exibe badge Reposição', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({
        id: 1,
        numero: '0101',
        cliente: 'Cliente Ativo Reposição',
        observacao: '[REPOSIÇÃO CORTESIA] Baseado no pedido #0099 | Motivo: Erro de cor',
      }),
      makeOrder({
        id: 2,
        numero: '0102',
        cliente: 'Cliente Cancelado Oculto',
        status: OrderStatus.Cancelado,
      }),
    ]);

    render(<Expedicao />);

    expect(await screen.findByText('Cliente Ativo Reposição', {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText('Reposição')).toBeInTheDocument();
    expect(screen.queryByText('Cliente Cancelado Oculto')).not.toBeInTheDocument();
    expect(api.getOrders).toHaveBeenCalledWith(
      expect.objectContaining({ date_mode: 'entrega' })
    );
  });

  it('alterna entre presets de data sem buscar de novo, e só busca ao ampliar para "Todos"', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 31, numero: '0301', cliente: 'Cliente Hoje' }),
    ]);

    render(<Expedicao />);
    await screen.findByText('Cliente Hoje', {}, SLOW);
    expect(api.getOrders).toHaveBeenCalledTimes(1);

    const periodo = screen.getByLabelText('Período de entrega');
    fireEvent.change(periodo, { target: { value: 'apenas_hoje' } });
    fireEvent.change(periodo, { target: { value: 'semana' } });
    fireEvent.change(periodo, { target: { value: 'fila_hoje' } });
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getByText('Cliente Hoje')).toBeInTheDocument();
    expect(api.getOrders).toHaveBeenCalledTimes(1);

    fireEvent.change(periodo, { target: { value: 'todos' } });
    await waitFor(() => expect(api.getOrders).toHaveBeenCalledTimes(2), SLOW);
    expect(screen.getByText('Cliente Hoje')).toBeInTheDocument();
  }, 20000);

  it('ao expedir marca as etapas pendentes (conferência, sublimação, costura) e ao desfazer restaura', async () => {
    let serverOrder = makeOrder({
      id: 41,
      numero: '0410',
      cliente: 'Cliente Etapas',
      conferencia: true,
      sublimacao: false,
      costura: false,
      pronto: false,
      expedicao: false,
    });
    vi.mocked(api.getOrders).mockImplementation(async () => [serverOrder]);
    // "Servidor": ao expedir conclui as etapas; ao desfazer restaura o estado de antes
    const before = { conferencia: true, sublimacao: false, costura: false, pronto: false };
    vi.mocked(api.updateOrderStatus).mockImplementation((async (payload: { expedicao: boolean }) => {
      serverOrder = payload.expedicao
        ? ({ ...serverOrder, conferencia: true, sublimacao: true, costura: true, pronto: true, expedicao: true } as OrderWithItems)
        : ({ ...serverOrder, ...before, expedicao: false } as OrderWithItems);
      return serverOrder;
    }) as never);

    render(<Expedicao />);
    await screen.findByText('Cliente Etapas', {}, SLOW);

    fireEvent.click(screen.getByRole('button', { name: /expedir pedido/i }));
    await waitFor(() => {
      expect(api.updateOrderStatus).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ id: 41, expedicao: true, pronto: true })
      );
    }, SLOW);

    // Desfazer: o cliente envia só a intenção; quem restaura as etapas é o servidor
    fireEvent.click(await screen.findByRole('tab', { name: /expedidos/i }));
    fireEvent.click(await screen.findByRole('button', { name: /desfazer expedição/i }, SLOW));
    await waitFor(() => {
      expect(api.updateOrderStatus).toHaveBeenNthCalledWith(2, { id: 41, expedicao: false });
    }, SLOW);
    // Depois de desfazer, o pedido volta para a aba Pendentes
    fireEvent.click(screen.getByRole('tab', { name: /pendentes/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /expedir pedido/i })).toBeInTheDocument();
    }, SLOW);
  }, 20000);

  it('expede grupo inteiro em 1 chamada batchUpdateStatus com expedicao=true', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 11, numero: '0111', cliente: 'Lote 1', forma_envio: 'JADLOG' }),
      makeOrder({ id: 12, numero: '0112', cliente: 'Lote 2', forma_envio: 'JADLOG' }),
    ]);
    vi.mocked(api.batchUpdateStatus).mockResolvedValueOnce({ count: 2, status: 'pronto' });

    render(<Expedicao />);
    const batchBtn = await screen.findByRole('button', { name: /expedir todos \(2\)/i }, SLOW);
    fireEvent.click(batchBtn);

    await waitFor(() => {
      expect(api.batchUpdateStatus).toHaveBeenCalledWith([11, 12], OrderStatus.Concluido, {
        expedicao: true,
      });
    }, SLOW);
    expect(api.updateOrderStatus).not.toHaveBeenCalled();
  });

  it('desfaz a expedição do grupo pelo toast chamando o servidor com os mesmos ids', async () => {
    // 3 pedidos: a mensagem do toast ("3 pedidos expedidos") é única e não se confunde com toasts de outros testes
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 51, numero: '0511', cliente: 'Lote A', forma_envio: 'JADLOG' }),
      makeOrder({ id: 52, numero: '0512', cliente: 'Lote B', forma_envio: 'JADLOG' }),
      makeOrder({ id: 53, numero: '0513', cliente: 'Lote C', forma_envio: 'JADLOG' }),
    ]);
    vi.mocked(api.batchUpdateStatus).mockResolvedValueOnce({ count: 3, status: 'pronto' });
    vi.mocked(api.batchUndoExpedition).mockResolvedValueOnce({ count: 3 });

    render(<Expedicao />);
    fireEvent.click(await screen.findByRole('button', { name: /expedir todos \(3\)/i }, SLOW));

    const message = await screen.findAllByText(/3 pedidos expedidos em lote/i, {}, SLOW);
    const toastRoot = message[0].closest('li') as HTMLElement;
    expect(toastRoot).not.toBeNull();
    fireEvent.click(within(toastRoot).getByRole('button', { name: /^desfazer$/i }));

    await waitFor(() => {
      expect(api.batchUndoExpedition).toHaveBeenCalledWith([51, 52, 53]);
    }, SLOW);
  }, 20000);

  it('restaura pronto=false e status anterior ao desmarcar expedição', async () => {
    // "Servidor" com estado: recargas automáticas (debounce de 1,5s) devem refletir o que foi gravado
    let serverOrder = makeOrder({
      id: 21,
      numero: '0210',
      cliente: 'Cliente Reversão',
      status: OrderStatus.EmProcessamento,
      pronto: false,
      expedicao: false,
      observacao: '[REPOSIÇÃO] Baseado no pedido #0200 | Motivo: Costura',
    });
    vi.mocked(api.getOrders).mockImplementation(async () => [serverOrder]);
    vi.mocked(api.updateOrderStatus).mockImplementation((async (payload: {
      expedicao: boolean;
      pronto?: boolean;
      status?: OrderStatus;
    }) => {
      // Servidor: ao desfazer, restaura o estado anterior (pronto=false, em processamento)
      serverOrder = payload.expedicao
        ? { ...serverOrder, expedicao: true, pronto: true, status: OrderStatus.Concluido }
        : { ...serverOrder, expedicao: false, pronto: false, status: OrderStatus.EmProcessamento };
      return serverOrder;
    }) as never);

    render(<Expedicao />);
    await screen.findByText('Cliente Reversão', {}, SLOW);

    // 1. Marcar como expedido
    fireEvent.click(screen.getByRole('button', { name: /expedir pedido/i }));
    await waitFor(() => {
      expect(api.updateOrderStatus).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ id: 21, expedicao: true, pronto: true, status: OrderStatus.Concluido })
      );
    }, SLOW);

    // 2. Desmarcar expedição no card -> o servidor restaura pronto=false e EmProcessamento
    fireEvent.click(await screen.findByRole('tab', { name: /expedidos/i }));
    const unmarkBtn = await screen.findByRole('button', { name: /desfazer expedição/i }, SLOW);
    fireEvent.click(unmarkBtn);
    await waitFor(() => {
      expect(api.updateOrderStatus).toHaveBeenNthCalledWith(2, { id: 21, expedicao: false });
    }, SLOW);
    // A lista passa a refletir o estado restaurado pelo servidor
    // Depois de desfazer, o pedido volta para a aba Pendentes
    fireEvent.click(screen.getByRole('tab', { name: /pendentes/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /expedir pedido/i })).toBeInTheDocument();
    }, SLOW);
  }, 20000);

  it('pede confirmação ao expedir grupo com pedidos não prontos e permite expedir só os prontos', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 61, numero: '0611', cliente: 'Pronto A', forma_envio: 'PAC' }),
      makeOrder({ id: 62, numero: '0612', cliente: 'Pronto B', forma_envio: 'PAC' }),
      makeOrder({ id: 63, numero: '0613', cliente: 'Em Producao', forma_envio: 'PAC', costura: false, pronto: false }),
    ]);
    vi.mocked(api.batchUpdateStatus).mockResolvedValueOnce({ count: 2, status: 'pronto' });

    render(<Expedicao />);
    fireEvent.click(await screen.findByRole('button', { name: /expedir todos \(3\)/i }, SLOW));

    // Nada é enviado antes da confirmação
    expect(await screen.findByText(/ainda não estão prontos/i, {}, SLOW)).toBeInTheDocument();
    expect(api.batchUpdateStatus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /expedir só os prontos \(2\)/i }));
    await waitFor(() => {
      expect(api.batchUpdateStatus).toHaveBeenCalledWith([61, 62], OrderStatus.Concluido, { expedicao: true });
    }, SLOW);
  }, 20000);

  it('chip "SEM FORMA DE ENVIO" filtra os pedidos sem forma de envio', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 71, numero: '0711', cliente: 'Com Forma', forma_envio: 'SEDEX' }),
      makeOrder({ id: 72, numero: '0712', cliente: 'Sem Forma Cliente', forma_envio: '' }),
    ]);

    render(<Expedicao />);
    await screen.findByText('Sem Forma Cliente', {}, SLOW);

    fireEvent.click(screen.getByRole('button', { name: /^SEM FORMA DE ENVIO: 1$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Com Forma')).not.toBeInTheDocument();
    }, SLOW);
    expect(screen.getByText('Sem Forma Cliente')).toBeInTheDocument();
  }, 20000);

  it('"Expedidos Hoje" conta pela data de expedição, não pela data de entrega', async () => {
    const ontem = new Date();
    ontem.setDate(ontem.getDate() - 1);
    const ontemStr = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`;
    vi.mocked(api.getOrders).mockResolvedValue([
      // entrega ontem, expedido agora -> conta
      makeOrder({ id: 81, numero: '0811', cliente: 'Exp Hoje', expedicao: true, data_entrega: ontemStr, data_expedicao: new Date().toISOString() }),
      // entrega hoje, expedido ontem -> não conta
      makeOrder({ id: 82, numero: '0812', cliente: 'Exp Ontem', expedicao: true, data_entrega: todayStr, data_expedicao: ontem.toISOString() }),
    ]);

    render(<Expedicao />);
    expect(await screen.findByText(/1 expedido\(s\) hoje/i, {}, SLOW)).toBeInTheDocument();
  }, 20000);

  it('seleção múltipla: expede só os selecionados em 1 chamada', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 91, numero: '0911', cliente: 'Sel A' }),
      makeOrder({ id: 92, numero: '0912', cliente: 'Sel B' }),
      makeOrder({ id: 93, numero: '0913', cliente: 'Sel C' }),
    ]);
    vi.mocked(api.batchUpdateStatus).mockResolvedValueOnce({ count: 2, status: 'pronto' });

    render(<Expedicao />);
    await screen.findByText('Sel A', {}, SLOW);

    fireEvent.click(screen.getByRole('checkbox', { name: /selecionar pedido #0911/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /selecionar pedido #0913/i }));

    fireEvent.click(await screen.findByRole('button', { name: /expedir selecionados \(2\)/i }, SLOW));
    await waitFor(() => {
      expect(api.batchUpdateStatus).toHaveBeenCalledWith([91, 93], OrderStatus.Concluido, { expedicao: true });
    }, SLOW);
    // A seleção é limpa depois de expedir
    await waitFor(() => {
      expect(screen.queryByRole('toolbar', { name: /ações da seleção/i })).not.toBeInTheDocument();
    }, SLOW);
  }, 20000);

  it('busca só com dígitos procura pelo final do número do pedido', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([
      makeOrder({ id: 201, numero: '0000000004', cliente: 'Final Quatro' }),
      makeOrder({ id: 202, numero: '0000000014', cliente: 'Final Catorze' }),
      makeOrder({ id: 203, numero: '0000000040', cliente: 'Final Quarenta' }),
    ]);

    render(<Expedicao />);
    await screen.findByText('Final Quatro', {}, SLOW);

    const input = screen.getByPlaceholderText(/nº do pedido/i);
    fireEvent.change(input, { target: { value: '4' } });
    // termina em 4: #4 e #14, mas não #40
    await waitFor(() => {
      expect(screen.queryByText('Final Quarenta')).not.toBeInTheDocument();
    }, SLOW);
    expect(screen.getByText('Final Quatro')).toBeInTheDocument();
    expect(screen.getByText('Final Catorze')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '#14' } });
    await waitFor(() => {
      expect(screen.queryByText('Final Quatro')).not.toBeInTheDocument();
    }, SLOW);
    expect(screen.getByText('Final Catorze')).toBeInTheDocument();
  }, 20000);

  it('botão 123 alterna o teclado numérico da busca', async () => {
    vi.mocked(api.getOrders).mockResolvedValue([makeOrder({ id: 211, numero: '0211' })]);
    render(<Expedicao />);
    const input = await screen.findByPlaceholderText(/nº do pedido/i, {}, SLOW);
    expect(input).toHaveAttribute('inputmode', 'search');

    fireEvent.click(screen.getByRole('button', { name: '123' }));
    expect(input).toHaveAttribute('inputmode', 'numeric');
    fireEvent.click(screen.getByRole('button', { name: 'abc' }));
    expect(input).toHaveAttribute('inputmode', 'search');
  }, 20000);

  it('sem rede: guarda a expedição na fila e reenvia quando a conexão volta', async () => {
    localStorage.clear();
    vi.mocked(api.getOrders).mockResolvedValue([makeOrder({ id: 301, numero: '0301', cliente: 'Cliente Offline' })]);
    vi.mocked(api.updateOrderStatus).mockRejectedValueOnce(new Error('Network Error'));
    vi.mocked(api.batchUpdateStatus).mockResolvedValue({ count: 1, status: 'pronto' });

    render(<Expedicao />);
    await screen.findByText('Cliente Offline', {}, SLOW);

    fireEvent.click(screen.getByRole('button', { name: /expedir pedido/i }));

    // Fica guardado, aparece o aviso e o card já sai de "Pendentes" (otimista)
    expect(await screen.findByText(/1 ação\(ões\) aguardando envio/i, {}, SLOW)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Cliente Offline')).not.toBeInTheDocument();
    }, SLOW);
    expect(api.batchUpdateStatus).not.toHaveBeenCalled();

    // A rede volta: reenvia a fila
    window.dispatchEvent(new Event('online'));
    await waitFor(() => {
      expect(api.batchUpdateStatus).toHaveBeenCalledWith([301], OrderStatus.Concluido, { expedicao: true });
    }, SLOW);
    await waitFor(() => {
      expect(screen.queryByText(/aguardando envio/i)).not.toBeInTheDocument();
    }, SLOW);
    localStorage.clear();
  }, 20000);
});

