import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ordersSocket } from '@/lib/realtimeOrders';
import { setApiUrl } from '@/api/client';
import { useAuthStore } from '@/store/authStore';

class MockWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  close = vi.fn((code = 1000, reason = '') => {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code, reason, wasClean: code === 1000 });
  });
  send = vi.fn((data: string) => {
    this.sent.push(data);
  });

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  triggerOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }
}

describe('OrdersWebSocketManager - Pong Watchdog', () => {
  const OriginalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    (globalThis as unknown as { WebSocket: typeof MockWebSocket }).WebSocket = MockWebSocket;
    setApiUrl('http://localhost:8000');
    useAuthStore.setState({ sessionToken: 'token-ws' });
  });

  afterEach(() => {
    ordersSocket.disconnect();
    vi.useRealTimers();
    globalThis.WebSocket = OriginalWebSocket;
    vi.restoreAllMocks();
  });

  it('força reconexão se ping enviado ao voltar para a aba não receber pong em 4s', () => {
    const unsub = ordersSocket.subscribe(() => {});
    expect(MockWebSocket.instances).toHaveLength(1);

    const ws = MockWebSocket.instances[0];
    ws.triggerOpen();
    expect(ordersSocket.getCurrentStatus().isConnected).toBe(true);

    // Simula retorno de visibilidade com socket zumbi
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    window.dispatchEvent(new Event('visibilitychange'));

    // Ping deve ter sido enviado
    expect(ws.sent.some((msg) => msg.includes('"type":"ping"'))).toBe(true);

    // Avança 4.1s sem resposta pong -> deve fechar socket zumbi e marcar desconectado
    vi.advanceTimersByTime(4100);
    expect(ws.close).toHaveBeenCalledWith(4000, 'Heartbeat timeout');
    expect(ordersSocket.getCurrentStatus().isConnected).toBe(false);

    unsub();
  });
});

