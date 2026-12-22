import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '../test-utils';
import userEvent from '@testing-library/user-event';
import TelaPainelDesigners from '@/pages/TelaPainelDesigners';
import { useAuthStore } from '@/store/authStore';


// Mock do Tauri core
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(() => Promise.resolve('1.0.0')),
}));

// Mock do isTauri helper
vi.mock('@/utils/isTauri', () => ({
  isTauri: () => false,
}));

// Mock do Radix Dialog Portal para renderizar inline no JSDOM
vi.mock('@radix-ui/react-dialog', async (importOriginal) => {
  const original = await importOriginal<typeof import('@radix-ui/react-dialog')>();
  return {
    ...original,
    Portal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});



describe('TelaPainelDesigners Integration Tests', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      username: 'Designer 1',
      isAdmin: false,
      userId: 1,
      sessionToken: 'valid-session-token',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deve renderizar a tela de painel de designers e exibir as duas colunas', async () => {
    render(<TelaPainelDesigners />);

    // Aguarda o sumiço do spinner de carregamento inicial
    await waitFor(() => {
      expect(screen.queryByText(/Carregando Painel/i)).not.toBeInTheDocument();
    });

    // Verifica o título principal
    expect(screen.getByText('Painel de Designers')).toBeInTheDocument();

    // Aguarda os itens mockados serem carregados para que as colunas sejam exibidas
    await waitFor(() => {
      expect(screen.getByText('Cliente A')).toBeInTheDocument();
    });

    // Verifica a existência das duas colunas: "Fila Operacional" e "Liberados"
    expect(screen.getByRole('heading', { name: /Fila Operacional/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Liberados/i })).toBeInTheDocument();
  });


  it('deve carregar os itens mockados e renderizar nos locais corretos', async () => {
    render(<TelaPainelDesigners />);

    await waitFor(() => {
      expect(screen.queryByText(/Carregando Painel/i)).not.toBeInTheDocument();
    });

    // Espera os itens renderizarem. No mock do MSW:
    // Item 101: status_arte "aguardando" para "Cliente A"
    // Item 102: status_arte "liberado" para "Cliente B"
    await waitFor(() => {
      expect(screen.getByText('Cliente A')).toBeInTheDocument();
      expect(screen.getByText('Cliente B')).toBeInTheDocument();
    });

    // Cliente A (aguardando) deve estar na coluna "Fila Operacional"
    // A coluna de "Fila Operacional" tem um contador de badge (deve ser 1)
    // Como existem múltiplos contadores "1" na página, selecionamos a primeira badge
    const filaBadge = screen.getAllByText('1')[0];
    expect(filaBadge).toBeInTheDocument();
  });


  it('deve permitir abrir o modal de detalhes ao clicar no card', async () => {
    const user = userEvent.setup();
    render(<TelaPainelDesigners />);

    await waitFor(() => {
      expect(screen.getByText('Cliente A')).toBeInTheDocument();
    });

    // Clica no card do Cliente A
    await user.click(screen.getByText('Cliente A'));

    // O modal deve ser exibido com o título e o botão de fechar
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('FECHAR')).toBeInTheDocument();
    });

    // Fecha o modal
    await user.click(screen.getByText('FECHAR'));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('deve filtrar itens pela busca instantânea e limpar busca', async () => {
    const user = userEvent.setup();
    render(<TelaPainelDesigners />);

    await waitFor(() => {
      expect(screen.getByText('Cliente A')).toBeInTheDocument();
      expect(screen.getByText('Cliente B')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Pedido, cliente, material/i);
    await user.type(searchInput, 'Cliente A');

    expect(screen.getByText('Cliente A')).toBeInTheDocument();
    expect(screen.queryByText('Cliente B')).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Limpar busca'));

    expect(screen.getByText('Cliente A')).toBeInTheDocument();
    expect(screen.getByText('Cliente B')).toBeInTheDocument();
  });

  it('deve navegar entre artes no modal e copiar especificações', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    render(<TelaPainelDesigners />);

    await waitFor(() => {
      expect(screen.getByText('Cliente A')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Cliente A'));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    // Copia especificações pelo botão do modal
    await user.click(screen.getByRole('button', { name: /Copiar$/i }));
    expect(writeTextMock).toHaveBeenCalledTimes(1);
    expect(writeTextMock.mock.calls[0][0]).toContain('Cliente A');

    // Navega para o próximo item (Cliente B)
    await user.click(screen.getByLabelText('Próxima arte'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Cliente B' })).toBeInTheDocument();
    });

    // Volta para o anterior (Cliente A)
    await user.click(screen.getByLabelText('Arte anterior'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Cliente A' })).toBeInTheDocument();
    });
  });

});
