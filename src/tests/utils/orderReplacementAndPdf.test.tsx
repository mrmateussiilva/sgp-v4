import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import { parseReplacementObservacao, isReplacementOrder } from '@/utils/orderReplacement';
import { groupOrders } from '@/pdf/groupOrders';
import { OrderViewModal } from '@/components/OrderViewModal';
import { OmieNotaFiscalModal } from '@/components/modals/OmieNotaFiscalModal';
import { api } from '@/services/api';
import { OrderStatus, type OrderWithItems } from '@/types';

vi.mock('@/services/api', () => ({
  api: {
    getFormasPagamentoAtivas: vi.fn().mockResolvedValue([]),
    getReposicoesPorPedido: vi.fn(),
    getSgeConsumoStatus: vi.fn().mockResolvedValue({ pedido_id: 105, status: 'nao_enviado' }),
    resendSgeConsumo: vi.fn(),
    getOmieNfStatus: vi.fn().mockResolvedValue({ pedido_id: 105, status: 'nao_emitida' }),
    getOmieNfPreview: vi.fn(),
    getOmieProdutos: vi.fn().mockResolvedValue({ omie_configured: true, offline: false, produtos: [] }),
    getOmieTransportadoras: vi.fn().mockResolvedValue({ omie_configured: true, offline: false, transportadoras: [] }),
    buscarClientesOmie: vi.fn().mockResolvedValue({ omie_configured: true, offline: false, clientes: [] }),
    emitirOmieNf: vi.fn(),
    consultarOmieNf: vi.fn(),
    getOrderByIdFresh: vi.fn(),
    getOrderById: vi.fn(),
  },
}));

const makeOrder = (overrides: Partial<OrderWithItems> = {}): OrderWithItems => ({
  id: 105,
  numero: '000105',
  cliente: 'Cliente Origem',
  customer_name: 'Cliente Origem',
  address: 'São Paulo',
  status: OrderStatus.EmProcessamento,
  total_value: 200,
  items: [
    {
      id: 1,
      order_id: 105,
      item_name: 'Painel Tecido',
      descricao: 'Painel Tecido',
      quantity: 1,
      unit_price: 200,
      subtotal: 200,
      vendedor: 'V1',
    },
  ],
  ...overrides,
});

describe('Vínculos de Reposição (Parser, PDF groupOrders e Ficha OrderViewModal)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('parseReplacementObservacao extrai cortesia, número de origem e motivo, e groupOrders marca is_reposicao=true', () => {
    const note = '[REPOSIÇÃO CORTESIA] Baseado no pedido #000105 | Motivo: Mancha na borda - Entregar cedo';
    const parsed = parseReplacementObservacao(note);
    expect(parsed).toEqual({
      isReplacement: true,
      isCourtesy: true,
      originOrderNumber: '000105',
      motivo: 'Mancha na borda - Entregar cedo',
    });

    const repOrder = makeOrder({ id: 106, numero: '000106', observacao: note });
    expect(isReplacementOrder(repOrder)).toBe(true);

    const grouped = groupOrders([repOrder]);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].is_reposicao).toBe(true);
  });

  it('exibe banner de reposições vinculadas na Ficha do pedido original e navega para a ficha de reposição', async () => {
    const onSelectLinkedOrder = vi.fn();
    vi.mocked(api.getReposicoesPorPedido).mockResolvedValueOnce({
      pedido_id: 105,
      como_reposicao: null,
      como_origem: [
        {
          id: 1,
          numero: 'REP-1',
          order_id: 105,
          replacement_order_id: 106,
          replacement_numero: '000106',
          pedido_numero: '000105',
          pedido_cliente: 'Cliente Origem',
          motivo: 'Erro de impressão',
          status: 'Em Processamento',
          prioridade: 'ALTA',
          data_solicitacao: '2026-12-15',
          zero_values: true,
          atrasada: false,
          financeiro: false,
          conferencia: true,
          sublimacao: true,
          costura: false,
          expedicao: false,
          pronto: false,
          created_at: '2026-12-15T10:00:00Z',
          updated_at: '2026-12-15T10:00:00Z',
        },
      ],
    });
    const targetFicha = makeOrder({ id: 106, numero: '000106', cliente: 'Cliente Origem Rep' });
    vi.mocked(api.getOrderByIdFresh).mockResolvedValueOnce(targetFicha);

    render(
      <OrderViewModal
        isOpen={true}
        onClose={vi.fn()}
        order={makeOrder({ id: 105 })}
        onSelectLinkedOrder={onSelectLinkedOrder}
      />
    );

    expect(await screen.findByTestId('ficha-como-origem-banner')).toHaveTextContent('REP-1');
    expect(screen.getByTestId('ficha-como-origem-banner')).toHaveTextContent('Erro de impressão');

    fireEvent.click(screen.getByRole('button', { name: /abrir ficha/i }));
    await waitFor(() => {
      expect(api.getOrderByIdFresh).toHaveBeenCalledWith(106);
      expect(onSelectLinkedOrder).toHaveBeenCalledWith(targetFicha);
    });
  });

  it('exibe banner de origem quando a Ficha É uma reposição e permite abrir o pedido original', async () => {
    const onSelectLinkedOrder = vi.fn();
    vi.mocked(api.getReposicoesPorPedido).mockResolvedValueOnce({
      pedido_id: 106,
      como_origem: [],
      como_reposicao: {
        id: 1,
        numero: 'REP-1',
        order_id: 105,
        replacement_order_id: 106,
        replacement_numero: '000106',
        pedido_numero: '000105',
        pedido_cliente: 'Cliente Origem',
        motivo: 'Costura torta',
        status: 'Pendente',
        prioridade: 'NORMAL',
        data_solicitacao: '2026-12-15',
        zero_values: true,
        atrasada: false,
        financeiro: false,
        conferencia: false,
        sublimacao: false,
        costura: false,
        expedicao: false,
        pronto: false,
        created_at: '2026-12-15T10:00:00Z',
        updated_at: '2026-12-15T10:00:00Z',
      },
    });
    const origFicha = makeOrder({ id: 105, numero: '000105' });
    vi.mocked(api.getOrderByIdFresh).mockResolvedValueOnce(origFicha);

    render(
      <OrderViewModal
        isOpen={true}
        onClose={vi.fn()}
        order={makeOrder({ id: 106, numero: '000106' })}
        onSelectLinkedOrder={onSelectLinkedOrder}
      />
    );

    expect(await screen.findByTestId('ficha-como-reposicao-banner')).toHaveTextContent('Pedido #000105');
    expect(screen.getByTestId('ficha-como-reposicao-banner')).toHaveTextContent('Costura torta');

    fireEvent.click(screen.getByRole('button', { name: /ver pedido original/i }));
    await waitFor(() => {
      expect(api.getOrderByIdFresh).toHaveBeenCalledWith(105);
      expect(onSelectLinkedOrder).toHaveBeenCalledWith(origFicha);
    });
  });

  it('exibe alerta de saldo insuficiente do SGE na Ficha e permite reenviar ao SGE', async () => {
    vi.mocked(api.getReposicoesPorPedido).mockResolvedValueOnce({
      pedido_id: 105,
      como_origem: [],
      como_reposicao: null,
    });
    vi.mocked(api.getSgeConsumoStatus).mockResolvedValueOnce({
      pedido_id: 105,
      referencia: 'PEDIDO-000105',
      status: 'erro_saldo',
      codigo_erro: 'SALDO_INSUFICIENTE',
      mensagem: 'Saldo insuficiente (Produto SGE #17)',
    });
    vi.mocked(api.resendSgeConsumo).mockResolvedValueOnce({
      pedido_id: 105,
      referencia: 'PEDIDO-000105',
      status: 'enviado',
      mensagem: 'Baixa automática registrada no SGE.',
      movimentacao_ids: [501],
    });

    render(<OrderViewModal isOpen={true} onClose={vi.fn()} order={makeOrder({ id: 105 })} />);

    expect(await screen.findByTestId('sge-consumo-banner')).toHaveTextContent(
      /saldo insuficiente para baixa automática/i
    );

    fireEvent.click(screen.getByRole('button', { name: /reenviar ao sge/i }));

    await waitFor(() => {
      expect(api.resendSgeConsumo).toHaveBeenCalledWith(105);
      expect(screen.getByTestId('sge-consumo-banner')).toHaveTextContent(/estoque baixado no sge/i);
    });
  });

  it('exibe alerta de estorno pendente quando pedido baixado no SGE foi cancelado', async () => {
    vi.mocked(api.getReposicoesPorPedido).mockResolvedValueOnce({
      pedido_id: 107,
      como_origem: [],
      como_reposicao: null,
    });
    vi.mocked(api.getSgeConsumoStatus).mockResolvedValueOnce({
      pedido_id: 107,
      referencia: 'PEDIDO-000107',
      status: 'enviado',
      pedido_cancelado: true,
      alerta_estorno: true,
    });

    render(<OrderViewModal isOpen={true} onClose={vi.fn()} order={makeOrder({ id: 107 })} />);

    const banner = await screen.findByTestId('sge-consumo-banner');
    expect(banner).toHaveTextContent(/estorno pendente no sge/i);
    expect(banner).toHaveTextContent(/entrada manual de estorno no sge/i);
  });

  it('permite emitir e consultar Nota Fiscal no Omie pela Ficha de Pedido', async () => {
    vi.mocked(api.getReposicoesPorPedido).mockResolvedValueOnce({
      pedido_id: 108,
      como_origem: [],
      como_reposicao: null,
    });
    vi.mocked(api.getOmieNfStatus).mockResolvedValueOnce({
      pedido_id: 108,
      status: 'nao_emitida',
      omie_configured: true,
    });
    vi.mocked(api.emitirOmieNf).mockResolvedValueOnce({
      pedido_id: 108,
      status: 'pedido_criado',
      omie_pedido_id: 9901,
      omie_numero_pedido: '0009901',
      mensagem: 'Pedido de Venda criado no Omie (#0009901).',
    });
    vi.mocked(api.consultarOmieNf).mockResolvedValueOnce({
      pedido_id: 108,
      status: 'faturada',
      numero_nf: '000123',
      chave_nfe: '35261212345678000199550010000001231000001234',
      link_danfe: 'https://omie.teste.local/danfe/123',
      mensagem: 'NF-e nº 000123 emitida no Omie.',
    });

    render(<OrderViewModal isOpen={true} onClose={vi.fn()} order={makeOrder({ id: 108 })} />);

    const nfBanner = await screen.findByTestId('omie-nf-banner');
    expect(nfBanner).toHaveTextContent(/nota fiscal \(omie\)/i);

    fireEvent.click(screen.getByRole('button', { name: /emitir nf no omie/i }));
    await waitFor(() => {
      expect(api.emitirOmieNf).toHaveBeenCalledWith(108, undefined);
      expect(screen.getByTestId('omie-nf-banner')).toHaveTextContent(/0009901/);
    });

    fireEvent.click(screen.getByRole('button', { name: /atualizar nf/i }));
    await waitFor(() => {
      expect(api.consultarOmieNf).toHaveBeenCalledWith(105 + 3);
    });
  });

  it('abre modal OmieNotaFiscalModal com prévia editável antes de confirmar emissão', async () => {
    vi.mocked(api.getOmieNfPreview).mockResolvedValueOnce({
      nf: { pedido_id: 109, status: 'nao_emitida', omie_configured: true },
      pedido_numero: '000109',
      cliente_fiscal: {
        cliente_id: 5,
        nome: 'Cliente Preview',
        cpf_cnpj: '',
        email: 'prev@teste.com',
        cep: '01001-000',
        cidade: 'São Paulo',
        estado: 'SP',
      },
      itens: [{
        descricao: 'Painel 2x1',
        quantidade: 1,
        valor_unitario: 200,
        ncm: '49119900',
        cfop: '5102',
        tipo_producao: 'painel',
        dados_adicionais_item: 'Material: Tactel | Medidas: 2x1m | Acabamento: Overloque',
      }],
      valor_frete: 20,
      transporte: {
        codigo_transportadora: null,
        modalidade: '0',
        quantidade_volumes: 1,
        especie_volumes: 'VOLUME',
        forma_envio_pedido: 'Jadlog',
      },
      dados_adicionais_nf: 'Pedido SGP #000109',
      auto_faturar_default: false,
      campos_faltantes: ['CPF/CNPJ do cliente'],
    });
    vi.mocked(api.getOmieProdutos).mockResolvedValueOnce({
      omie_configured: true,
      offline: false,
      produtos: [
        { codigo_produto: 1001, codigo: 'p01', descricao: 'Painel Sublimado', ncm: '49119900', cfop: '5102', unidade: 'UN' },
        { codigo_produto: 1002, codigo: 't01', descricao: 'Totem', ncm: '39269090', cfop: '5102', unidade: 'UN' },
      ],
    });
    vi.mocked(api.getOmieTransportadoras).mockResolvedValueOnce({
      omie_configured: true,
      offline: false,
      transportadoras: [
        { codigo_transportadora: 5501, nome: 'Jadlog', razao_social: 'JADLOG LOGISTICA SA', cnpj: '04884082000135' },
      ],
    });
    vi.mocked(api.buscarClientesOmie).mockResolvedValueOnce({
      omie_configured: true,
      offline: false,
      clientes: [
        {
          codigo_cliente_omie: 9001,
          nome: 'Cliente Preview Omie',
          cpf_cnpj: '12345678900',
          email: 'omie@teste.com',
          cep: '01001000',
          cidade: 'São Paulo',
          estado: 'SP',
        },
      ],
    });
    vi.mocked(api.emitirOmieNf).mockResolvedValueOnce({
      pedido_id: 109,
      status: 'pedido_criado',
      omie_pedido_id: 777,
      omie_numero_pedido: '000777',
      mensagem: 'Pedido criado no Omie',
    });

    render(<OmieNotaFiscalModal isOpen={true} onClose={vi.fn()} order={makeOrder({ id: 109, numero: '000109' })} />);

    expect(await screen.findByText(/campos obrigatórios faltantes/i)).toBeInTheDocument();
    expect(screen.getByText('R$ 220,00')).toBeInTheDocument();
    const selectProd = screen.getByLabelText(/produto omie item 1/i) as HTMLSelectElement;
    expect(selectProd.value).toBe('1001');
    fireEvent.change(selectProd, { target: { value: '1002' } });
    const detalheInput = screen.getByDisplayValue(/Material: Tactel/i);
    fireEvent.change(detalheInput, { target: { value: 'Material: Tactel | Acabamento: Overloque + Ilhós' } });

    fireEvent.click(screen.getByRole('button', { name: /buscar cliente no omie/i }));
    fireEvent.click(await screen.findByText('Cliente Preview Omie'));
    fireEvent.click(screen.getByRole('button', { name: /confirmar e emitir nf-e no omie/i }));

    await waitFor(() => {
      expect(api.emitirOmieNf).toHaveBeenCalledWith(
        109,
        expect.objectContaining({
          cliente_fiscal: expect.objectContaining({ cpf_cnpj: '12345678900' }),
          itens: [
            expect.objectContaining({
              codigo_produto: 1002,
              ncm: '39269090',
              dados_adicionais_item: expect.stringMatching(/Material: Tactel \| Acabamento: Overloque \+ Ilhós/i),
            }),
          ],
          valor_frete: 20,
          transporte: expect.objectContaining({
            codigo_transportadora: 5501,
            modalidade: '0',
            quantidade_volumes: 1,
          }),
        })
      );
    });
  });
});

