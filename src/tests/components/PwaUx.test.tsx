import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '../test-utils';
import userEvent from '@testing-library/user-event';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt';
import { PwaLayout } from '@/components/layouts/PwaLayout';
import { useAuthStore } from '@/store/authStore';
import { ordersSocket, type OrdersSocketStatus } from '@/lib/realtimeOrders';

vi.mock('@/utils/isTauri', () => ({
  isTauri: () => false,
}));

vi.mock('@/components/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock('@/components/ThemeToggle', () => ({
  ThemeToggle: () => <div data-testid="theme-toggle" />,
}));

describe('PWA UX Components', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      username: 'usuario.teste',
      isAdmin: true,
      userId: 1,
      sessionToken: 'token-teste',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('PwaInstallPrompt aparece quando beforeinstallprompt dispara e chama prompt() ao clicar', async () => {
    const user = userEvent.setup();
    render(<PwaInstallPrompt />);

    expect(screen.queryByRole('button', { name: /Instalar App/i })).not.toBeInTheDocument();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: promptMock,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });

    await act(async () => {
      window.dispatchEvent(event);
    });

    const installBtn = screen.getByRole('button', { name: /Instalar App/i });
    expect(installBtn).toBeInTheDocument();

    await user.click(installBtn);
    expect(promptMock).toHaveBeenCalledTimes(1);
  });

  it('PwaLayout exibe indicador de status em tempo real e links de Designers e Produção', async () => {
    let statusCb: ((s: OrdersSocketStatus) => void) | null = null;
    vi.spyOn(ordersSocket, 'getCurrentStatus').mockReturnValue({
      isConnected: false,
      reconnectAttempts: 0,
      lastEventAt: null,
    });
    vi.spyOn(ordersSocket, 'onStatus').mockImplementation((cb) => {
      statusCb = cb;
      cb({ isConnected: false, reconnectAttempts: 0, lastEventAt: null });
      return () => {
        statusCb = null;
      };
    });

    render(
      <PwaLayout>
        <div>Conteúdo</div>
      </PwaLayout>
    );

    expect(screen.getByLabelText(/Status de conexão: Reconectando/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Designers/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Produção/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Atualizar tela/i })).toBeInTheDocument();

    await act(async () => {
      statusCb?.({ isConnected: true, reconnectAttempts: 0, lastEventAt: Date.now() });
    });

    expect(screen.getByLabelText(/Status de conexão: Ao vivo/i)).toBeInTheDocument();
  });

  it('PwaUpdatePrompt aparece quando Service Worker dispara controllerchange', async () => {
    const listeners = new Map<string, EventListener>();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {},
        addEventListener: (type: string, cb: EventListener) => listeners.set(type, cb),
        removeEventListener: (type: string) => listeners.delete(type),
        getRegistration: () => Promise.resolve(undefined),
      },
    });

    render(<PwaUpdatePrompt />);
    expect(screen.queryByText(/Nova versão do SGP disponível/i)).not.toBeInTheDocument();

    await act(async () => {
      listeners.get('controllerchange')?.(new Event('controllerchange'));
    });

    expect(screen.getByText(/Nova versão do SGP disponível/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Atualizar agora/i })).toBeInTheDocument();
  });
});

