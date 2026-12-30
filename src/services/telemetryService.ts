import { apiClient, getApiUrl } from '@/api/client';
import { useAuthStore } from '@/store/authStore';

export type TelemetryPlatform = 'tauri' | 'pwa' | 'web';

export interface TelemetryEventPayload {
  event_type:
    | 'page_view'
    | 'page_leave'
    | 'action'
    | 'error'
    | 'slow_request'
    | 'session_start'
    | 'heartbeat';
  event_name: string;
  category?: string;
  session_id?: string;
  platform?: TelemetryPlatform;
  app_version?: string;
  route?: string;
  duration_ms?: number;
  success?: boolean;
  setor?: string;
  metadata?: Record<string, unknown>;
  client_ts?: string;
}

const FLUSH_INTERVAL_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 120_000;
const MAX_BATCH_SIZE = 15;
const MAX_QUEUE_SIZE = 100;
const SESSION_STORAGE_KEY = 'sgp_telemetry_session_id';

let queue: TelemetryEventPayload[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let isFlushing = false;
let initialized = false;
let cachedSessionId: string | null = null;
let resolvedTauriVersion: string | null = null;

export function detectPlatform(): TelemetryPlatform {
  if (typeof window === 'undefined') return 'web';
  const w = window as unknown as Record<string, unknown>;
  if (
    Boolean(w.__TAURI__) ||
    Boolean(w.__TAURI_INTERNALS__) ||
    window.location?.protocol === 'tauri:'
  ) {
    return 'tauri';
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    (typeof window.matchMedia === 'function' &&
      Boolean(window.matchMedia('(display-mode: standalone)')?.matches)) ||
    nav?.standalone === true;
  if (isStandalone) {
    return 'pwa';
  }
  return 'web';
}

export function getTelemetrySessionId(): string {
  if (cachedSessionId) return cachedSessionId;
  try {
    const existing = window.sessionStorage?.getItem(SESSION_STORAGE_KEY);
    if (existing) {
      cachedSessionId = existing;
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage?.setItem(SESSION_STORAGE_KEY, generated);
    cachedSessionId = generated;
    return generated;
  } catch {
    cachedSessionId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return cachedSessionId;
  }
}

function getAppVersion(): string | undefined {
  if (resolvedTauriVersion) return resolvedTauriVersion;
  try {
    const g = globalThis as Record<string, unknown>;
    if (typeof g.__APP_VERSION__ === 'string' && g.__APP_VERSION__) {
      return g.__APP_VERSION__;
    }
    return import.meta.env?.VITE_APP_VERSION || undefined;
  } catch {
    return undefined;
  }
}

function getCurrentRoute(): string {
  if (typeof window === 'undefined') return '/';
  return window.location?.pathname || '/';
}

function getCurrentSetor(): string | undefined {
  try {
    return useAuthStore.getState().setor || undefined;
  } catch {
    return undefined;
  }
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetry(false);
  }, FLUSH_INTERVAL_MS);
}

export function enqueueTelemetryEvent(event: TelemetryEventPayload): void {
  if (typeof window === 'undefined') return;
  if (queue.length >= MAX_QUEUE_SIZE) {
    queue.shift();
  }
  queue.push({
    ...event,
    category: event.category || 'general',
    session_id: event.session_id || getTelemetrySessionId(),
    platform: event.platform || detectPlatform(),
    app_version: event.app_version || getAppVersion(),
    route: event.route || getCurrentRoute(),
    setor: event.setor || getCurrentSetor(),
    success: event.success ?? true,
    client_ts: event.client_ts || new Date().toISOString(),
  });

  if (queue.length >= MAX_BATCH_SIZE) {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    void flushTelemetry(false);
  } else {
    scheduleFlush();
  }
}

export async function flushTelemetry(useKeepalive = false): Promise<void> {
  if (isFlushing || queue.length === 0) return;
  const baseUrl = getApiUrl();
  if (!baseUrl) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const batch = queue.splice(0, 50);
  isFlushing = true;

  try {
    if (useKeepalive && typeof fetch === 'function') {
      const token = useAuthStore.getState().sessionToken;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'any',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      await fetch(`${baseUrl}/telemetria/events`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      });
    } else {
      await apiClient.post(
        '/telemetria/events',
        { events: batch },
        {
          timeout: 5000,
          headers: {
            'X-Silent-Request': 'true',
            'X-Skip-Retry': 'true',
          },
        }
      );
    }
  } catch {
    // Telemetria nunca deve interromper ou gerar erro visível para o usuário
  } finally {
    isFlushing = false;
  }
}

export function trackPageView(route: string): void {
  enqueueTelemetryEvent({
    event_type: 'page_view',
    event_name: route,
    category: 'navigation',
    route,
  });
}

export function trackPageLeave(route: string, durationMs: number): void {
  if (!Number.isFinite(durationMs) || durationMs < 200) return;
  enqueueTelemetryEvent({
    event_type: 'page_leave',
    event_name: route,
    category: 'navigation',
    route,
    duration_ms: Math.min(Math.round(durationMs), 86_400_000),
  });
}

export function trackAction(
  eventName: string,
  category = 'general',
  metadata?: Record<string, unknown>,
  success = true
): void {
  enqueueTelemetryEvent({
    event_type: 'action',
    event_name: eventName,
    category,
    metadata,
    success,
  });
}

export function trackError(
  eventName: string,
  metadata?: Record<string, unknown>,
  durationMs?: number
): void {
  enqueueTelemetryEvent({
    event_type: 'error',
    event_name: eventName,
    category: 'error',
    success: false,
    duration_ms: durationMs,
    metadata,
  });
}

export function trackSlowRequest(
  endpoint: string,
  durationMs: number,
  status?: number
): void {
  enqueueTelemetryEvent({
    event_type: 'slow_request',
    event_name: endpoint.slice(0, 120),
    category: 'performance',
    success: true,
    duration_ms: Math.round(durationMs),
    metadata: status ? { status } : undefined,
  });
}

export function initTelemetryLifecycle(): () => void {
  if (typeof window === 'undefined' || initialized) {
    return () => {};
  }
  initialized = true;

  if (detectPlatform() === 'tauri') {
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<string>('get_app_version'))
      .then((ver) => {
        if (typeof ver === 'string' && ver.trim()) {
          resolvedTauriVersion = ver.trim();
        }
      })
      .catch(() => {});
  }

  enqueueTelemetryEvent({
    event_type: 'session_start',
    event_name: 'app_init',
    category: 'session',
  });

  heartbeatTimer = setInterval(() => {
    try {
      if (
        document.visibilityState === 'visible' &&
        useAuthStore.getState().isAuthenticated
      ) {
        enqueueTelemetryEvent({
          event_type: 'heartbeat',
          event_name: 'online_ping',
          category: 'session',
        });
        void flushTelemetry(false);
      }
    } catch {
      // ignore
    }
  }, HEARTBEAT_INTERVAL_MS);

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      void flushTelemetry(true);
    }
  };

  const handlePageHide = () => {
    void flushTelemetry(true);
  };

  const handleWindowError = (ev: ErrorEvent) => {
    trackError('window_error', {
      message: String(ev.message || 'Unknown error').slice(0, 300),
      filename: ev.filename ? String(ev.filename).slice(0, 120) : undefined,
      lineno: ev.lineno,
    });
  };

  const handleUnhandledRejection = (ev: PromiseRejectionEvent) => {
    const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || 'Rejection');
    trackError('unhandled_rejection', {
      message: reason.slice(0, 300),
    });
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('error', handleWindowError);
  window.addEventListener('unhandledrejection', handleUnhandledRejection);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('error', handleWindowError);
    window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    initialized = false;
  };
}

export function _resetTelemetryForTest(): void {
  queue = [];
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  isFlushing = false;
  initialized = false;
  cachedSessionId = null;
  resolvedTauriVersion = null;
}
