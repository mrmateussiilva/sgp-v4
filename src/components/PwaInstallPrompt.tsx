import { useEffect, useState } from 'react';
import { Download, Share } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isTauri } from '@/utils/isTauri';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isStandaloneMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
};

const isIosSafari = (): boolean => {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isWebkit = /WebKit/.test(ua);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isWebkit && !isOtherIosBrowser;
};

export function PwaInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isTauri() || isStandaloneMode());
  const [iosDialogOpen, setIosDialogOpen] = useState(false);

  const showIosGuide = !installed && !deferredPrompt && isIosSafari();

  useEffect(() => {
    if (installed) return;

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [installed]);

  if (installed || (!deferredPrompt && !showIosGuide)) {
    return null;
  }

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setInstalled(true);
      }
      return;
    }

    if (showIosGuide) {
      setIosDialogOpen(true);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleInstallClick()}
        className="h-9 px-2.5 gap-1.5 text-xs font-semibold border-primary/30 text-primary hover:bg-primary/10"
        title="Instalar SGP como aplicativo"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Instalar App</span>
      </Button>

      <Dialog open={iosDialogOpen} onOpenChange={setIosDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Instalar SGP no iPhone / iPad</DialogTitle>
            <DialogDescription>
              Adicione o SGP à tela de início para abrir em tela cheia como aplicativo:
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-3 text-sm text-foreground pt-2">
            <li className="flex items-start gap-2">
              <span className="font-bold text-primary">1.</span>
              <span>
                Toque no botão <Share className="inline h-4 w-4 mx-0.5 text-primary" />{' '}
                <strong>Compartilhar</strong> na barra do Safari.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-bold text-primary">2.</span>
              <span>
                Role e toque em <strong>Adicionar à Tela de Início</strong>.
              </span>
            </li>
          </ol>
        </DialogContent>
      </Dialog>
    </>
  );
}

