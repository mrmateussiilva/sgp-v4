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
    expect(sendNativeNotification).toHaveBeenCalledWith({
      title: 'Arte liberada',
      body: 'A arte do pedido #42 foi liberada.',
      tag: 'designer-notif-notif-1',
    });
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
    expect(sendNativeNotification).toHaveBeenCalledWith({
      title: 'Arte liberada',
      body: 'Pedido #11',
      tag: 'designer-notif-notif-new',
    });
  });
});

