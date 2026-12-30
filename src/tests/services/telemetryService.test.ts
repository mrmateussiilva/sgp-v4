import { describe, it, expect, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '@/tests/mocks/server';
import {
  _resetTelemetryForTest,
  detectPlatform,
  flushTelemetry,
  trackAction,
  trackError,
  trackPageLeave,
  trackPageView,
  trackSlowRequest,
} from '@/services/telemetryService';

describe('telemetryService', () => {
  beforeEach(() => {
    _resetTelemetryForTest();
  });

  it('detecta plataforma web por padrão no ambiente jsdom', () => {
    expect(detectPlatform()).toBe('web');
  });

  it('agrupa eventos de navegação, ação, lentidão e erro e envia em lote sem bloquear', async () => {
    let capturedBody: { events: Array<{ event_type: string; event_name: string }> } | null = null;
    server.use(
      http.post('http://localhost:8000/api/telemetria/events', async ({ request }) => {
        capturedBody = (await request.json()) as {
          events: Array<{ event_type: string; event_name: string }>;
        };
        return HttpResponse.json({ accepted: capturedBody.events.length }, { status: 202 });
      })
    );

    trackPageView('/dashboard/orders');
    trackPageLeave('/dashboard/orders', 50); // < 200ms deve ser ignorado
    trackPageLeave('/dashboard/orders', 4200);
    trackAction('omie_nf_emitir', 'nf', { order_id: 10 }, true);
    trackSlowRequest('/pedidos/', 3100, 200);
    trackError('api_error', { status: 500 }, 900);

    await flushTelemetry(false);

    expect(capturedBody).not.toBeNull();
    expect(capturedBody!.events).toHaveLength(5);
    expect(capturedBody!.events.map((e) => e.event_type)).toEqual([
      'page_view',
      'page_leave',
      'action',
      'slow_request',
      'error',
    ]);
  });

  it('não lança exceção se o envio de telemetria falhar', async () => {
    server.use(
      http.post('http://localhost:8000/api/telemetria/events', () => {
        return HttpResponse.json({ detail: 'Erro interno' }, { status: 500 });
      })
    );
    trackAction('teste_offline', 'general');
    await expect(flushTelemetry(false)).resolves.toBeUndefined();
  });
});
