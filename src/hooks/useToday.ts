import { useEffect, useState } from 'react';

export const getLocalDateString = (d: Date = new Date()): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const msUntilNextMidnight = (now: Date = new Date()): number => {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  // +1s de folga para garantir que o relógio já virou o dia
  return Math.max(1000, next.getTime() - now.getTime() + 1000);
};

/**
 * Data local de hoje (YYYY-MM-DD) que se atualiza sozinha na virada do dia
 * e quando a janela volta a ficar visível (app aberto de um dia para o outro).
 */
export function useToday(): string {
  const [today, setToday] = useState<string>(() => getLocalDateString());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const sync = () => setToday((prev) => {
      const current = getLocalDateString();
      return current === prev ? prev : current;
    });

    const schedule = () => {
      timer = setTimeout(() => {
        sync();
        schedule();
      }, msUntilNextMidnight());
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };

    schedule();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', sync);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', sync);
    };
  }, []);

  return today;
}
