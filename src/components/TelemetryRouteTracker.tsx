import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  initTelemetryLifecycle,
  trackPageLeave,
  trackPageView,
} from '@/services/telemetryService';

export function TelemetryRouteTracker() {
  const location = useLocation();
  const prevRouteRef = useRef<{ path: string; enteredAt: number } | null>(null);

  useEffect(() => {
    const cleanup = initTelemetryLifecycle();
    return cleanup;
  }, []);

  useEffect(() => {
    const path = location.pathname || '/';
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = prevRouteRef.current;

    if (prev && prev.path !== path) {
      trackPageLeave(prev.path, now - prev.enteredAt);
    }

    if (!prev || prev.path !== path) {
      trackPageView(path);
      prevRouteRef.current = { path, enteredAt: now };
    }
  }, [location.pathname]);

  useEffect(() => {
    return () => {
      const prev = prevRouteRef.current;
      if (prev) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        trackPageLeave(prev.path, now - prev.enteredAt);
      }
    };
  }, []);

  return null;
}

