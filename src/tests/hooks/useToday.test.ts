import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useToday } from '../../hooks/useToday';

describe('useToday', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('atualiza a data na virada do dia', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 23, 59, 30));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe('2026-12-16');

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe('2026-12-17');
  });

  it('atualiza ao voltar o foco da janela', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
    const { result } = renderHook(() => useToday());

    vi.setSystemTime(new Date(2026, 11, 17, 8, 0, 0));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current).toBe('2026-12-17');
  });
});
