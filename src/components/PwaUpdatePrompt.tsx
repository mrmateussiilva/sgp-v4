import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isTauri } from '@/utils/isTauri';

/**
 * Exibe um banner discreto no PWA quando o Service Worker ativa uma nova versão,
 * permitindo ao usuário recarregar no momento mais seguro.
 */
export function PwaUpdatePrompt() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isTauri() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const hadController = Boolean(navigator.serviceWorker.controller);

    const handleControllerChange = () => {
      if (hadController) {
        setUpdateReady(true);
        setDismissed(false);
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    let cleanupReg: (() => void) | undefined;
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;
      const onUpdateFound = () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            setUpdateReady(true);
            setDismissed(false);
          }
        });
      };
      reg.addEventListener('updatefound', onUpdateFound);
      cleanupReg = () => reg.removeEventListener('updatefound', onUpdateFound);
    }).catch(() => {
      // Ignora em ambientes sem registro ativo
    });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      cleanupReg?.();
    };
  }, []);

  if (!updateReady || dismissed || isTauri()) {
    return null;
  }

  return (
    <div
      role="status"
      className="bg-blue-600 text-white px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shrink-0 z-50"
    >
      <div className="flex items-center gap-2">
        <RefreshCw className="h-4 w-4 shrink-0" />
        <span>Nova versão do SGP disponível. Atualize para aplicar as melhorias.</span>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 px-3 text-[11px] font-bold bg-white text-blue-700 hover:bg-blue-50 border-none"
          onClick={() => window.location.reload()}
        >
          Atualizar agora
        </Button>
        <button
          type="button"
          aria-label="Fechar aviso de atualização"
          onClick={() => setDismissed(true)}
          className="p-1 rounded-full hover:bg-black/15 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

