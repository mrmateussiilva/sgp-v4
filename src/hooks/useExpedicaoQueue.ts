import { useCallback, useEffect, useRef, useState } from 'react';
import { OrderStatus } from '../types';
import { api } from '../services/api';
import {
  enqueueOp,
  flushQueue,
  loadQueue,
  type FlushResult,
  type QueuedOpType,
} from '../utils/expedicaoQueue';

const RETRY_INTERVAL_MS = 30_000;

/**
 * Fila offline da expedição: guarda ações sem conexão e reenvia quando a rede volta
 * (evento online, volta do foco da janela, ou a cada 30 s enquanto houver pendência).
 */
export function useExpedicaoQueue(onFlushed?: (result: FlushResult) => void) {
  const [pending, setPending] = useState(() => loadQueue().length);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const onFlushedRef = useRef(onFlushed);
  useEffect(() => {
    onFlushedRef.current = onFlushed;
  }, [onFlushed]);

  const enqueue = useCallback((type: QueuedOpType, orderIds: number[]) => {
    setPending(enqueueOp(type, orderIds).length);
  }, []);

  const flush = useCallback(async () => {
    if (loadQueue().length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const result = await flushQueue(
      api as unknown as Parameters<typeof flushQueue>[0],
      OrderStatus.Concluido
    );
    setPending(result.remaining);
    if (result.sent > 0 || result.dropped > 0) onFlushedRef.current?.(result);
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void flush();
    };
    const handleOffline = () => setIsOnline(false);
    const handleVisible = () => {
      if (document.visibilityState === 'visible') void flush();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisible);
    void flush(); // pendências de uma sessão anterior
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [flush]);

  useEffect(() => {
    if (pending === 0) return;
    const timer = setInterval(() => void flush(), RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [pending, flush]);

  return { pending, isOnline, enqueue, flush };
}
