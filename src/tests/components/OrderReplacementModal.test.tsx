import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '../test-utils';
import { OrderReplacementModal } from '@/components/modals/OrderReplacementModal';
import { useModalStore } from '@/store/useModalStore';
import { api } from '@/services/api';
import { OrderStatus, type OrderWithItems } from '@/types';

vi.mock('@/services/api', () => ({
  api: {
    createReplacementOrder: vi.fn(),
  },
}));

const sampleOrder: OrderWithItems = {
  id: 55,
  numero: '0055',
  cliente: 'Cliente Reposição',
  customer_name: 'Cliente Reposição',
  address: 'São Paulo',
  total_value: 300,
  valor_total: 300,
  status: OrderStatus.Pendente,
  items: [],
};

describe('OrderReplacementModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useModalStore.setState({
      replacementDialogOpen: true,
      orderToReplace: sampleOrder,
    });
  });

  it('bloqueia envio quando o motivo não foi informado', () => {
    render(<OrderReplacementModal />);

    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));

    expect(api.createReplacementOrder).not.toHaveBeenCalled();
  });

  it('envia motivo selecionado via preset e zeroValues=true para Cortesia', async () => {
    vi.mocked(api.createReplacementOrder).mockResolvedValueOnce({
      ...sampleOrder,
      id: 88,
      numero: '0088',
    });

    render(<OrderReplacementModal />);

    fireEvent.click(screen.getByRole('button', { name: 'Erro de impressão' }));
    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));

    await waitFor(() => {
      expect(api.createReplacementOrder).toHaveBeenCalledWith(55, {
        zeroValues: true,
        motivo: 'Erro de impressão',
      });
    });
  });

  it('envia motivo digitado e zeroValues=false para Valores Originais', async () => {
    vi.mocked(api.createReplacementOrder).mockResolvedValueOnce({
      ...sampleOrder,
      id: 89,
      numero: '0089',
    });

    render(<OrderReplacementModal />);

    fireEvent.change(screen.getByLabelText(/motivo da reposição/i), {
      target: { value: '  Cliente pediu segunda via  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /valores originais/i }));

    await waitFor(() => {
      expect(api.createReplacementOrder).toHaveBeenCalledWith(55, {
        zeroValues: false,
        motivo: 'Cliente pediu segunda via',
      });
    });
  });

  it('bloqueia motivo composto apenas por espaços e limpa motivo ao abrir para outro pedido', async () => {
    render(<OrderReplacementModal />);

    const input = screen.getByLabelText(/motivo da reposição/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '     ' } });
    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));
    expect(api.createReplacementOrder).not.toHaveBeenCalled();

    // Preenche motivo e troca o pedido alvo -> campo deve resetar para evitar vazamento entre pedidos
    fireEvent.change(input, { target: { value: 'Motivo antigo' } });
    expect(input.value).toBe('Motivo antigo');

    act(() => {
      useModalStore.setState({
        replacementDialogOpen: true,
        orderToReplace: { ...sampleOrder, id: 77, numero: '0077' },
      });
    });

    await waitFor(() => {
      expect((screen.getByLabelText(/motivo da reposição/i) as HTMLInputElement).value).toBe('');
    });
  });

  it('trata falha na API sem rejeição não capturada', async () => {
    vi.mocked(api.createReplacementOrder).mockRejectedValueOnce(new Error('Falha no servidor'));

    render(<OrderReplacementModal />);
    fireEvent.click(screen.getByRole('button', { name: 'Defeito no material' }));
    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));

    await waitFor(() => {
      expect(api.createReplacementOrder).toHaveBeenCalledTimes(1);
    });
  });

  it('permite selecionar subconjunto de itens, definir nova previsão e bloqueia se 0 itens marcados', async () => {
    const multiItemOrder: OrderWithItems = {
      ...sampleOrder,
      id: 90,
      numero: '0090',
      items: [
        { id: 1, order_id: 90, item_name: 'Painel A', descricao: 'Painel A', quantity: 1, unit_price: 50, subtotal: 50, vendedor: 'V1' },
        { id: 2, order_id: 90, item_name: 'Painel B', descricao: 'Painel B', quantity: 2, unit_price: 60, subtotal: 120, vendedor: 'V1' },
      ],
    };
    act(() => {
      useModalStore.setState({ replacementDialogOpen: true, orderToReplace: multiItemOrder });
    });

    render(<OrderReplacementModal />);

    fireEvent.click(screen.getByRole('button', { name: 'Erro de costura' }));

    // Desmarcar todos -> deve bloquear envio
    fireEvent.click(screen.getByRole('button', { name: /desmarcar todos/i }));
    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));
    expect(api.createReplacementOrder).not.toHaveBeenCalled();

    // Selecionar apenas o segundo item (índice 1) e informar previsão de entrega
    fireEvent.click(screen.getByText(/Painel B/i));
    fireEvent.change(screen.getByLabelText(/nova previsão de entrega/i), {
      target: { value: '2026-12-28' },
    });

    vi.mocked(api.createReplacementOrder).mockResolvedValueOnce({ ...multiItemOrder, id: 91, numero: '0091' });
    fireEvent.click(screen.getByRole('button', { name: /cortesia \(valores zerados\)/i }));

    await waitFor(() => {
      expect(api.createReplacementOrder).toHaveBeenCalledWith(90, {
        zeroValues: true,
        motivo: 'Erro de costura',
        data_entrega: '2026-12-28',
        selectedItemIndices: [1],
      });
    });
  });
});

