import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const wsListeners = new Set<(message: Record<string, unknown>) => void>();

vi.mock('@/lib/realtimeOrders', () => ({
  ordersSocket: {
    subscribe: vi.fn((cb: (message: Record<string, unknown>) => void) => {
      wsListeners.add(cb);
      return () => {
        wsListeners.delete(cb);
      };
    }),
  },
}));

vi.mock('@/utils/notifications', () => ({
  sendNativeNotification: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/api/client', () => ({
  getApiUrl: vi.fn(() => 'http://localhost:8000'),
}));

import { getApiUrl } from '@/api/client';
import { designerNotificationService } from '@/services/designerNotificationService';
import { useAuthStore } from '@/store/authStore';
import { useDesignerNotificationStore } from '@/store/designerNotificationStore';
import { useNotificationSettingsStore } from '@/store/notificationSettingsStore';
import { sendNativeNotification } from '@/utils/notifications';

const emitWs = (msg: Record<string, unknown>) => {
  wsListeners.forEach((cb) => cb(msg));
};

const flushPromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('designerNotificationService — compatibilidade com broadcast enxuto', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    wsListeners.clear();
    vi.stubGlobal('fetch', fetchMock);

    useAuthStore.setState({
      isAuthenticated: true,
      userId: 7,
      username: 'impressor',
      sessionToken: 'jwt-token',
    });
    useDesignerNotificationStore.setState({
      notifications: [],
      unreadCount: 0,
    });
    useNotificationSettingsStore.setState({
      enabled: true,
      designerEvents: true,
      nativeDesktop: true,
    });
  });

  afterEach(() => {
    designerNotificationService.stop();
    vi.unstubAllGlobals();
  });

  it('busca /api/notificacoes/designer e notifica novos itens ao receber {"type":"designer_art_ready"}', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          id: 1,
          notification_id: 'notif-1',
          user_id: 7,
          order_id: 42,
          art_id: 0,
          tipo: 'designer_art_ready',
          titulo: 'Arte liberada',
          mensagem: 'A arte do pedido #42 foi liberada.',
          visualizada: false,
          created_at: '2026-12-14T22:00:00Z',
          read_at: null,
        },
      ],
    });

    designerNotificationService.start();
    emitWs({ type: 'designer_art_ready' });
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/api/notificacoes/designer?include_read=false&limit=50',
      { headers: { Authorization: 'Bearer jwt-token' } }
    );
    expect(useDesignerNotificationStore.getState().notifications).toHaveLength(1);
    expect(useDesignerNotificationStore.getState().unreadCount).toBe(1);
    expect(sendNativeNotification).toHaveBeenCalledTimes(1);
    expect(sendNativeNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Arte liberada',
        body: 'A arte do pedido #42 foi liberada.',
        tag: 'designer-notif-notif-1',
        onClick: expect.any(Function),
      })
    );
  });

  it('NÃO dispara designer-notification-native-click automaticamente ao apenas exibir a notificação (evita redirecionar para tela inicial)', async () => {
    const clickSpy = vi.fn();
    window.addEventListener('designer-notification-native-click', clickSpy);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => [
        {
          id: 9,
          notification_id: 'notif-no-redirect',
          user_id: 7,
          order_id: 99,
          art_id: 0,
          tipo: 'designer_art_ready',
          titulo: 'Arte liberada',
          mensagem: 'Pedido #99',
          visualizada: false,
          created_at: '2026-12-21T12:00:00Z',
          read_at: null,
        },
      ],
    });

    designerNotificationService.start();
    emitWs({ type: 'designer_art_ready' });
    await flushPromises();

    // Não pode ter disparado o evento de clique nem redirecionado sozinho!
    expect(clickSpy).not.toHaveBeenCalled();

    // Só dispara se o callback onClick real da notificação for invocado
    const callArg = vi.mocked(sendNativeNotification).mock.calls[0][0];
    callArg.onClick?.();
    expect(clickSpy).toHaveBeenCalledTimes(1);

    window.removeEventListener('designer-notification-native-click', clickSpy);
  });

  it('não dispara notificação nativa duplicada para notificações já carregadas no login', async () => {
    const existingItem = {
      id: 1,
      notification_id: 'notif-old',
      user_id: 7,
      order_id: 10,
      art_id: 0,
      tipo: 'designer_art_ready',
      titulo: 'Arte liberada',
      mensagem: 'Pedido #10',
      visualizada: false,
      created_at: '2026-12-14T20:00:00Z',
      read_at: null,
    };
    const newItem = {
      id: 2,
      notification_id: 'notif-new',
      user_id: 7,
      order_id: 11,
      art_id: 1,
      tipo: 'designer_art_ready',
      titulo: 'Arte liberada',
      mensagem: 'Pedido #11',
      visualizada: false,
      created_at: '2026-12-14T22:05:00Z',
      read_at: null,
    };

    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => [existingItem] })
      .mockResolvedValueOnce({ ok: true, json: async () => [newItem, existingItem] });

    // Carga inicial no login (sem notificação nativa individual)
    await designerNotificationService.fetchUnreadFromBackend();
    expect(sendNativeNotification).not.toHaveBeenCalled();

    // Evento realtime posterior: só 'notif-new' deve disparar notificação nativa
    designerNotificationService.start();
    emitWs({ type: 'designer_art_ready' });
    await flushPromises();

    expect(sendNativeNotification).toHaveBeenCalledTimes(1);
    expect(sendNativeNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Arte liberada',
        body: 'Pedido #11',
        tag: 'designer-notif-notif-new',
        onClick: expect.any(Function),
      })
    );
  });

  it('mantém compatibilidade com payload legado e marca leitura via PATCH /api/notificacoes', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });

    designerNotificationService.start();
    emitWs({
      type: 'designer_art_ready',
      notification_id: 'legacy-1',
      user_id: 7,
      order_id: 99,
      title: 'Arte pronta',
      message: 'Pedido #99',
      created_at: '2026-12-14T22:10:00Z',
    });
    await flushPromises();

    expect(useDesignerNotificationStore.getState().notifications).toHaveLength(1);
    expect(sendNativeNotification).toHaveBeenCalledTimes(1);

    await designerNotificationService.markAsRead('legacy-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/api/notificacoes/legacy-1/read',
      { method: 'PATCH', headers: { Authorization: 'Bearer jwt-token' } }
    );

    await designerNotificationService.markAllAsRead();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/api/notificacoes/read-all',
      { method: 'PATCH', headers: { Authorization: 'Bearer jwt-token' } }
    );
  });

  it('serializa rajada de eventos designer_art_ready sem duplicar notificações e preserva action-* locais', async () => {
    useDesignerNotificationStore.setState({
      notifications: [
        {
          type: 'designer_art_ready',
          notification_id: 'action-local-1',
          user_id: 7,
          order_id: 1,
          title: 'Ação local',
          message: 'Regra local',
          created_at: '2026-12-14T20:00:00Z',
          read: false,
        },
      ],
      unreadCount: 1,
    });

    let resolveFirst!: (val: unknown) => void;
    const firstFetch = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const payload = [
      {
        id: 50,
        notification_id: 'burst-1',
        user_id: 7,
        order_id: 50,
        art_id: 0,
        tipo: 'designer_art_ready',
        titulo: 'Arte liberada',
        mensagem: 'Pedido #50',
        visualizada: false,
        created_at: '2026-12-14T22:20:00Z',
        read_at: null,
      },
    ];

    fetchMock
      .mockReturnValueOnce(firstFetch)
      .mockResolvedValueOnce({ ok: true, json: async () => payload });

    designerNotificationService.start();
    // Rajada de 3 eventos simultâneos
    emitWs({ type: 'designer_art_ready' });
    emitWs({ type: 'designer_art_ready' });
    emitWs({ type: 'designer_art_ready' });

    resolveFirst({ ok: true, json: async () => payload });
    await flushPromises();
    await flushPromises();

    // Deve disparar notificação nativa apenas UMA vez e preservar item local 'action-local-1'
    expect(sendNativeNotification).toHaveBeenCalledTimes(1);
    const storedIds = useDesignerNotificationStore
      .getState()
      .notifications.map((n) => n.notification_id);
    expect(storedIds).toContain('action-local-1');
    expect(storedIds).toContain('burst-1');
  });

  it('evita duplicar /api/api quando getApiUrl já termina com /api e trata erro 500 sem lançar exceção', async () => {
    vi.mocked(getApiUrl).mockReturnValueOnce('http://localhost:8000/api/');
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });

    const count = await designerNotificationService.fetchUnreadFromBackend({ notifyNew: true });
    expect(count).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8000/api/notificacoes/designer?include_read=false&limit=50',
      { headers: { Authorization: 'Bearer jwt-token' } }
    );
  });
});

