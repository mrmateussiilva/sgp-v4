import { useState, useEffect, Suspense, useCallback } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from '@/components/ui/toaster';
import { loadConfig } from '@/utils/config';
import { normalizeApiUrl, onApiFailure, verifyApiConnection, getApiUrl } from './api/client';
import { setApiUrl as applyApiUrl } from './services/api';
import { useAuthStore } from './store/authStore';
import { ThemeProvider } from './components/ThemeProvider';
import { Loader2, WifiOff, RefreshCw, Settings } from 'lucide-react';
import { ordersSocket } from './lib/realtimeOrders';
import { useTauriUpdater } from './hooks/useTauriUpdater';
import { toast } from '@/hooks/use-toast';
import { isTauri } from './utils/isTauri';
import { AlertProvider } from './contexts/AlertContext';
import { ConfirmProvider } from './contexts/ConfirmContext';
import { useRealtimeNotifications } from './hooks/useRealtimeNotifications';
import { ChangelogModal } from './components/ChangelogModal';
import { logger } from './utils/logger';
import { UpdateBanner } from './components/UpdateBanner';
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt';
import { CommandPalette } from './components/CommandPalette';
import { TelemetryRouteTracker } from './components/TelemetryRouteTracker';
import { requestNotificationPermission } from './utils/notifications';
import type { FallbackReason } from './pages/ConfigApi';
import { lazyWithRetry } from './utils/lazyWithRetry';

const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'));
const Login = lazyWithRetry(() => import('./pages/Login'));
const ConfigApi = lazyWithRetry(() => import('./pages/ConfigApi'));
const UpdateStatus = lazyWithRetry(() => import('./pages/UpdateStatus'));

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" />;
}

function LoadingFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center space-y-4">
        <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
        <p className="text-foreground">Carregando...</p>
      </div>
    </div>
  );
}

function App() {
  const [apiUrl, setApiUrl] = useState<string | null>(null);
  const [isCheckingConnection, setIsCheckingConnection] = useState(true);
  const [showFallback, setShowFallback] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<FallbackReason>('no_config');
  const [showChangelog, setShowChangelog] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string>('');
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  // Permite abrir manualmente a tela de configuração da API a partir do Login
  useEffect(() => {
    const handleOpenApiConfig = () => {
      setFallbackReason('no_config');
      setShowFallback(true);
    };
    window.addEventListener('sgp:open-api-config', handleOpenApiConfig);
    return () => window.removeEventListener('sgp:open-api-config', handleOpenApiConfig);
  }, []);

  // Notificação de nova versão agora é gerenciada pelo componente UpdateBanner
  // para ser mais persistente e visível em todo o sistema.
  useTauriUpdater();

  // Hook de verificação automática de atualizações usando updater oficial do Tauri

  // Ativar notificações em tempo real globalmente (toasts + refresh)
  // O hook já lida com connect/disconnect baseado no sessionToken.
  useRealtimeNotifications();

  // Verificar se precisa mostrar changelog após atualização
  // Verifica após a conexão estar pronta para garantir que o modal apareça
  useEffect(() => {
    // Só verificar quando não estiver mais verificando conexão
    if (isCheckingConnection) {
      return;
    }

    const checkForUpdateChangelog = async () => {
      const shouldShow = localStorage.getItem('show_changelog_after_update');
      const previousVersion = localStorage.getItem('previous_version');

      logger.debug('[App] Verificando changelog após atualização:', {
        shouldShow,
        previousVersion
      });

      if (shouldShow === 'true' && previousVersion) {
        try {
          // Changelog após update só faz sentido no desktop Tauri
          if (!isTauri()) {
            localStorage.removeItem('show_changelog_after_update');
            localStorage.removeItem('previous_version');
            return;
          }

          const { invoke } = await import('@tauri-apps/api/core');
          const currentVersion = await invoke<string>('get_app_version');

          logger.debug('[App] Versões:', {
            current: currentVersion,
            previous: previousVersion,
            changed: currentVersion !== previousVersion
          });

          // Se a versão mudou, mostrar changelog
          if (currentVersion !== previousVersion) {
            logger.info('[App] Versão mudou! Mostrando changelog...');
            setUpdateVersion(currentVersion);
            setShowChangelog(true);
            // NÃO limpar flags aqui - limpar quando o modal for fechado
          } else {
            logger.debug('[App] Versão não mudou, limpando flags');
            // Se a versão não mudou, limpar flags
            localStorage.removeItem('show_changelog_after_update');
            localStorage.removeItem('previous_version');
          }
        } catch (err) {
          logger.error('[App] Erro ao verificar versão:', err);
          // Em caso de erro, manter flags para tentar novamente na próxima inicialização
          // Não limpar aqui
        }
      }
    };

    // Aguardar um pouco após a conexão estar pronta
    const timeoutId = setTimeout(() => {
      checkForUpdateChangelog();
    }, 2000); // Aumentado para 2s após conexão estar pronta

    return () => clearTimeout(timeoutId);
  }, [isCheckingConnection]); // Depende de isCheckingConnection

  // Limpar flags quando o modal for fechado (após usuário visualizar)
  useEffect(() => {
    if (!showChangelog && updateVersion) {
      // Modal foi fechado, limpar flags agora
      logger.debug('[App] Modal de changelog fechado, limpando flags');
      localStorage.removeItem('show_changelog_after_update');
      localStorage.removeItem('previous_version');
      setUpdateVersion('');
    }
  }, [showChangelog, updateVersion]);

  useEffect(() => {
    const verifyConfig = async () => {
      setIsCheckingConnection(true);

      // Timeout de segurança para não travar indefinidamente (8 segundos)
      const safetyTimeoutId = setTimeout(() => {
        logger.warn('Verificação de conexão demorou muito, liberando UI');
        setIsCheckingConnection(false);
        // Se não tiver URL configurada, mostrar tela de configuração
        loadConfig().then(config => {
          if (!config?.api_url) {
            setApiUrl(null);
            setFallbackReason('no_config');
            setShowFallback(true);
          }
        });
      }, 8000);

      try {
        const config = await loadConfig();

        if (config?.api_url) {
          const normalizedUrl = normalizeApiUrl(config.api_url);
          // Boot otimista: aplica a URL imediatamente e libera a UI sem bloquear no /health
          applyApiUrl(normalizedUrl);
          setApiUrl(normalizedUrl);
          setShowFallback(false);
          setIsCheckingConnection(false);

          try {
            await verifyApiConnection(normalizedUrl);
            clearTimeout(safetyTimeoutId);
            setIsReconnecting(false);
          } catch (error) {
            clearTimeout(safetyTimeoutId);
            logger.warn('API inacessível ao iniciar; entrando em modo de reconexão automática:', error);
            setIsReconnecting(true);
          }
        } else {
          clearTimeout(safetyTimeoutId);
          setApiUrl(null);
          setFallbackReason('no_config');
          setShowFallback(true);
        }
      } catch (error) {
        clearTimeout(safetyTimeoutId);
        logger.error('Erro ao carregar configuração:', error);
        setApiUrl(null);
        setFallbackReason('no_config');
        setShowFallback(true);
      } finally {
        setIsCheckingConnection(false);
      }
    };

    verifyConfig();
  }, []);

  // Solicitar permissão para notificações apenas quando o usuário está autenticado
  // e após uma interação do usuário (política de segurança dos browsers)
  useEffect(() => {
    if (!isAuthenticated) return;

    const requestOnInteraction = () => {
      requestNotificationPermission();
      window.removeEventListener('click', requestOnInteraction);
      window.removeEventListener('keydown', requestOnInteraction);
    };

    // Aguardar a próxima interação do usuário para pedir permissão
    window.addEventListener('click', requestOnInteraction, { once: true });
    window.addEventListener('keydown', requestOnInteraction, { once: true });

    return () => {
      window.removeEventListener('click', requestOnInteraction);
      window.removeEventListener('keydown', requestOnInteraction);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    // Contador e timestamp para evitar redirecionamento por falhas pontuais (debounce)
    let failureCount = 0;
    let lastFailureTime = 0;
    const FAILURE_THRESHOLD = 3; // Precisamos de 3 falhas seguidas
    const RESET_TIMEOUT = 10000; // Resetar contador após 10s sem falhas

    const unsubscribe = onApiFailure(() => {
      const now = Date.now();

      // Se a última falha foi há muito tempo, resetar o contador
      if (now - lastFailureTime > RESET_TIMEOUT) {
        failureCount = 1;
      } else if (now - lastFailureTime > 2000) {
        // Evita que falhas em requisições paralelas simultâneas incrementem o contador juntas
        failureCount++;
      }

      lastFailureTime = now;
      logger.warn(`[App] Falha de rede detectada (${failureCount}/${FAILURE_THRESHOLD})`);

      // Somente mostrar fallback se atingir o threshold
      if (failureCount >= FAILURE_THRESHOLD) {
        const activeApiUrl = getApiUrl();
        if (activeApiUrl) {
          logger.warn(`[App] Limite de falhas de rede atingido (${failureCount}/${FAILURE_THRESHOLD}). Verificando se a API está ativa em ${activeApiUrl} antes de desconectar...`);
          
          verifyApiConnection(activeApiUrl)
            .then(() => {
              logger.info('[App] API está acessível na verificação ativa. Desconsiderando falhas pontuais como oscilações temporárias.');
              failureCount = 0;
              setIsReconnecting(false);
            })
            .catch((err) => {
              logger.warn('[App] API temporariamente inacessível. Ativando reconexão automática sem desmontar a tela.', err);
              setIsReconnecting(true);
              failureCount = 0;
            });
        } else {
          logger.error('[App] Limite de falhas atingido e sem URL configurada. Redirecionando para fallback.');
          setApiUrl(null);
          setFallbackReason('connection_lost');
          setShowFallback(true);
          failureCount = 0;
        }
      } else if (isAuthenticated) {
        toast({
          title: "Instabilidade de conexão",
          description: "Detectamos falhas ao contatar o servidor. Tentando reconectar...",
          variant: "destructive",
        });
      }
    });
    return () => {
      unsubscribe();
    };
  }, [isAuthenticated]);

  const attemptReconnect = useCallback(async () => {
    const targetUrl = apiUrl || getApiUrl();
    if (!targetUrl) return false;
    try {
      await verifyApiConnection(targetUrl);
      setIsReconnecting(false);
      ordersSocket.connect();
      toast({
        title: 'Conexão restabelecida',
        description: 'A comunicação com o servidor foi recuperada.',
      });
      return true;
    } catch {
      return false;
    }
  }, [apiUrl]);

  // Loop automático de reconexão em segundo plano (backoff 2s -> 4s -> 8s -> 15s + eventos online/visible)
  useEffect(() => {
    if (!isReconnecting || !apiUrl || showFallback) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = Math.min(2000 * Math.pow(2, attempt), 15000);
      attempt += 1;
      timer = setTimeout(async () => {
        if (cancelled) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          scheduleNext();
          return;
        }
        const ok = await attemptReconnect();
        if (!ok && !cancelled) {
          scheduleNext();
        }
      }, delay);
    };

    const handleImmediateRetry = () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void attemptReconnect();
    };

    scheduleNext();
    window.addEventListener('online', handleImmediateRetry);
    document.addEventListener('visibilitychange', handleImmediateRetry);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', handleImmediateRetry);
      document.removeEventListener('visibilitychange', handleImmediateRetry);
    };
  }, [isReconnecting, apiUrl, showFallback, attemptReconnect]);

  // Listener para eventos de novo pedido (apenas desktop Tauri; web usa WebSocket via API)
  useEffect(() => {
    if (!apiUrl || !isAuthenticated || !isTauri()) {
      return;
    }

    let unsubscribe: (() => void) | null = null;

    const setupListener = async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        unsubscribe = await listen("novo_pedido", () => {
          toast({
            title: "Novo pedido criado!",
            description: "Um novo pedido foi criado no sistema.",
          });
        });
      } catch (error) {
        logger.error("Erro ao configurar listener de notificações:", error);
      }
    };

    setupListener();

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [apiUrl, isAuthenticated]);

  // Notificação de nova versão agora é gerenciada pelo componente UpdateBanner
  // para ser mais persistente e visível em todo o sistema.

  return (
    <ThemeProvider defaultTheme="light" storageKey="sgp-ui-theme">
      {isCheckingConnection ? (
        <div className="min-h-screen flex items-center justify-center bg-background p-6">
          <div className="text-center space-y-4">
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary font-black text-xl tracking-tight mx-auto">
              SGP
            </div>
            <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
            <p className="text-sm font-medium text-muted-foreground">Conectando ao servidor...</p>
          </div>
        </div>
      ) : (
        <AlertProvider>
          <ConfirmProvider>
            <Suspense fallback={<LoadingFallback />}>
              {showFallback || !apiUrl ? (
                <div className="bg-background text-foreground min-h-screen">
                  <ConfigApi
                    reason={fallbackReason}
                    onConfigured={(url: string) => {
                      const normalizedUrl = normalizeApiUrl(url);
                      applyApiUrl(normalizedUrl);
                      setApiUrl(normalizedUrl);
                      setShowFallback(false);
                    }}
                  />
                  <Toaster />
                </div>
              ) : (
                <HashRouter>
                  <TelemetryRouteTracker />
                  <div className="flex flex-col h-[100dvh] overflow-hidden">
                    <UpdateBanner />
                    <PwaUpdatePrompt />
                    {isReconnecting && (
                      <div
                        role="status"
                        className="bg-amber-600 text-white px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 shrink-0 z-50"
                      >
                        <div className="flex items-center gap-2">
                          <WifiOff className="h-4 w-4 shrink-0" />
                          <span>Conexão perdida com a API. Reconectando automaticamente...</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void attemptReconnect()}
                            className="inline-flex items-center gap-1 rounded bg-white/20 hover:bg-white/30 px-2.5 py-1 text-[11px] font-bold transition-colors"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Tentar agora
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFallbackReason('connection_lost');
                              setShowFallback(true);
                            }}
                            className="inline-flex items-center gap-1 rounded bg-black/20 hover:bg-black/30 px-2.5 py-1 text-[11px] font-bold transition-colors"
                          >
                            <Settings className="h-3 w-3" />
                            Configurar API
                          </button>
                        </div>
                      </div>
                    )}
                    <CommandPalette />
                    <div className="flex-1 flex flex-col relative">
                      <Routes>
                        <Route path="/login" element={<Login />} />
                        <Route
                          path="/dashboard/*"
                          element={
                            <PrivateRoute>
                              <Dashboard />
                            </PrivateRoute>
                          }
                        />
                        <Route
                          path="/update-status"
                          element={
                            <PrivateRoute>
                              <UpdateStatus />
                            </PrivateRoute>
                          }
                        />
                        <Route path="/" element={<Navigate to="/dashboard" />} />
                      </Routes>
                    </div>
                  </div>
                  <Toaster />
                </HashRouter>
              )}
            </Suspense>

            {/* Modal de Changelog após atualização */}
            {showChangelog && (
              <ChangelogModal
                version={updateVersion}
                isOpen={showChangelog}
                onClose={() => setShowChangelog(false)}
              />
            )}
          </ConfirmProvider>
        </AlertProvider>
      )}
    </ThemeProvider>
  );
}

export default App;
