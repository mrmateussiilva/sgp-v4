import { useState, useEffect, Suspense, useCallback, useMemo } from 'react';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { isTauri } from '@/utils/isTauri';

const useIsMobile = () => {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return isMobile;
};
import {
  LayoutDashboard,
  ShoppingCart,
  Plus,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
  BarChart,
  Settings,
  Truck,
  RefreshCw,
  Loader2,
  Printer,
  Palette,
  Lock,
  Package,
  Zap,
  Layers,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useUpdaterStore } from '../store/updaterStore';
import { api } from '../services/api';
import ProtectedRoute from '../components/ProtectedRoute';
import { PwaLayout } from '@/components/layouts/PwaLayout';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DashboardMenuItem } from '@/components/DashboardMenuItem';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useTheme } from '@/components/ThemeProvider';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useDesignerNotifications } from '@/hooks/useDesignerNotifications';
import { actionRealtimeService } from '@/services/actionRealtimeService';
import { cn } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { authApi } from '@/api/endpoints/auth';
import { clearAllResourcesCache } from '@/api/endpoints/resources';
import { clearClientesCache } from '@/api/endpoints/customers';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { PrintPreviewModal } from '@/components/PrintPreviewModal';
import { generateMultipleOrdersPdfBlob } from '@/utils/printOrderServiceForm';
import { OrderWithItems } from '@/types';

// Lazy load de todas as rotas para code-splitting com retry automático
const OrderList = lazyWithRetry(() => import('../components/OrderList'));
const PedidoCreateView = lazyWithRetry(() => import('../views/PedidoCreateView'));
const PedidoEditView = lazyWithRetry(() => import('../views/PedidoEditView'));
const DashboardOverview = lazyWithRetry(() => import('./DashboardOverview'));
const Clientes = lazyWithRetry(() => import('./Clientes'));
const RelatoriosEnvios = lazyWithRetry(() => import('./RelatoriosEnvios'));
const Fechamentos = lazyWithRetry(() => import('./Fechamentos'));
const PainelDesempenho = lazyWithRetry(() => import('./PainelDesempenho'));
const Admin = lazyWithRetry(() => import('./Admin'));
const GestaoMateriais = lazyWithRetry(() => import('./admin/GestaoMateriais'));
const GestaoDesigners = lazyWithRetry(() => import('./admin/GestaoDesigners'));
const GestaoVendedores = lazyWithRetry(() => import('./admin/GestaoVendedores'));
const GestaoTiposProducao = lazyWithRetry(() => import('./admin/GestaoTiposProducao'));
const GestaoFormasEnvio = lazyWithRetry(() => import('./admin/GestaoFormasEnvio'));
const GestaoFormasPagamento = lazyWithRetry(() => import('./admin/GestaoFormasPagamento'));
const GestaoUsuarios = lazyWithRetry(() => import('./admin/GestaoUsuarios'));
const GestaoMaquinas = lazyWithRetry(() => import('./admin/GestaoMaquinas'));
const GestaoBackups = lazyWithRetry(() => import('./admin/GestaoBackups'));
const GestaoReposicoes = lazyWithRetry(() => import('./admin/GestaoReposicoes'));
const GestaoAuditoria = lazyWithRetry(() => import('./admin/GestaoAuditoria'));
const GestaoTelemetria = lazyWithRetry(() => import('./admin/GestaoTelemetria'));
const MaterialAnalysis = lazyWithRetry(() => import('./MaterialAnalysis'));
const ProducaoMaquinas = lazyWithRetry(() =>
  import('./ProducaoMaquinas').then((module) => ({ default: module.ProducaoMaquinas }))
);
const PrintLogs = lazyWithRetry(() => import('./PrintLogs'));
const TelaPainelDesigners = lazyWithRetry(() => import('./TelaPainelDesigners'));
const Expedicao = lazyWithRetry(() => import('./Expedicao'));
// Temporarily disabled - template editing via UI is disabled
// const GestaoTemplateFicha = lazy(() => import('./admin/GestaoTemplateFicha'));
const GestaoTemplateRelatorios = lazyWithRetry(() => import('./admin/GestaoTemplateRelatorios'));
const ActionsPage = lazyWithRetry(() => import('./ActionsPage'));

// Componente isolado para abrir o modal de impressão disparado por Actions sem re-renderizar o Dashboard inteiro
const ActionPrintPreviewHost = () => {
  const [actionPrintOpen, setActionPrintOpen] = useState(false);
  const [actionPrintBlob, setActionPrintBlob] = useState<Blob | null>(null);
  const [actionPrintFilename, setActionPrintFilename] = useState('Ficha.pdf');
  const [actionPrintTitle, setActionPrintTitle] = useState('Ficha de Produção');

  useEffect(() => {
    const handleActionPrint = async (e: Event) => {
      const customEvent = e as CustomEvent<{ order?: OrderWithItems }>;
      const order = customEvent.detail?.order;
      if (!order) return;

      const numero = order.numero || order.id;

      // Gera o PDF primeiro em segundo plano antes de abrir o Dialog para evitar congelamento/piscada na animação do modal
      try {
        const { blob, filename } = await generateMultipleOrdersPdfBlob([order]);
        setActionPrintTitle(`Ficha de Produção — Pedido #${numero}`);
        setActionPrintFilename(filename);
        setActionPrintBlob(blob);
        setActionPrintOpen(true);
      } catch (err) {
        setActionPrintOpen(false);
        toast({
          title: 'Erro ao gerar PDF da Ficha',
          description: err instanceof Error ? err.message : 'Não foi possível preparar a impressão.',
          variant: 'destructive',
        });
      }
    };

    window.addEventListener('sgp:action-print-order', handleActionPrint);
    return () => window.removeEventListener('sgp:action-print-order', handleActionPrint);
  }, []);

  if (!actionPrintOpen) return null;

  return (
    <PrintPreviewModal
      isOpen={actionPrintOpen}
      onClose={() => {
        setActionPrintOpen(false);
        setActionPrintBlob(null);
        setTimeout(() => {
          if (typeof document !== 'undefined') {
            document.body.style.pointerEvents = '';
          }
        }, 150);
      }}
      pdfBlob={actionPrintBlob}
      filename={actionPrintFilename}
      title={actionPrintTitle}
    />
  );
};

// Componente de loading para rotas lazy
const RouteLoadingFallback = () => (
  <div className="flex items-center justify-center min-h-[400px]">
    <div className="text-center space-y-4">
      <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
      <p className="text-sm text-muted-foreground">Carregando...</p>
    </div>
  </div>
);

export default function Dashboard() {
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [appVersion, setAppVersion] = useState<string>('');
  const navigate = useNavigate();
  const location = useLocation();
  const username = useAuthStore((state) => state.username);
  const isAdmin = useAuthStore((state) => state.isAdmin);
  const canUseActions = useAuthStore((state) => state.canUseActions);
  const setor = useAuthStore((state) => state.setor);
  const isUpdateAvailable = useUpdaterStore((state) => state.isUpdateAvailable);
  const { resolvedTheme, setTheme } = useTheme();
  const isMobile = useIsMobile();

  // Redirecionar designer para o painel de designers se acessar a raiz do dashboard
  useEffect(() => {
    if (setor === 'designer' && (location.pathname === '/dashboard' || location.pathname === '/dashboard/')) {
      navigate('/dashboard/painel-designers', { replace: true });
    }
  }, [setor, location.pathname, navigate]);

  // Inicializar serviço de notificações de designers
  useDesignerNotifications();

  // Inicializar serviço realtime de Actions (multi-PC via WebSocket + sync de regras)
  useEffect(() => {
    actionRealtimeService.start();
    return () => actionRealtimeService.stop();
  }, []);

  // Estado do modal de troca de senha
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

  // Obter versão do app
  useEffect(() => {
    const fetchVersion = async () => {
      try {
        if (isTauri()) {
          const { invoke } = await import('@tauri-apps/api/core');
          const version = await invoke<string>('get_app_version');
          setAppVersion(version);
        } else {
          setAppVersion(import.meta.env.VITE_APP_VERSION || 'web');
        }
      } catch (error) {
        setAppVersion(import.meta.env.VITE_APP_VERSION || 'web');
      }
    };
    fetchVersion();
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
      navigate('/login');
    } catch (error) {
      // Mesmo com erro, redirecionar para login
      navigate('/login');
    }
  }, [navigate]);

  const handleChangePassword = useCallback(async () => {
    if (!pwForm.currentPassword || !pwForm.newPassword || !pwForm.confirmPassword) {
      toast({ title: 'Erro', description: 'Preencha todos os campos.', variant: 'destructive' });
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      toast({ title: 'Erro', description: 'As senhas não conferem.', variant: 'destructive' });
      return;
    }
    if (pwForm.newPassword.length < 4) {
      toast({ title: 'Erro', description: 'A nova senha deve ter ao menos 4 caracteres.', variant: 'destructive' });
      return;
    }
    setChangingPassword(true);
    try {
      await authApi.changePassword(pwForm.currentPassword, pwForm.newPassword);
      toast({ title: 'Sucesso', description: 'Senha alterada com sucesso!' });
      setShowChangePassword(false);
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error: any) {
      const msg = error?.response?.data?.detail || 'Erro ao alterar senha.';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
    } finally {
      setChangingPassword(false);
    }
  }, [pwForm, toast]);

  // Atalhos de teclado
  const dashboardShortcuts = useMemo(
    () => [
      {
        key: '1',
        ctrl: true,
        action: () => navigate('/dashboard'),
        description: 'Ir para Início',
      },
      {
        key: '2',
        ctrl: true,
        action: () => navigate('/dashboard/orders'),
        description: 'Ir para Pedidos',
      },
      {
        key: '3',
        ctrl: true,
        action: () => navigate('/dashboard/pedido/novo'),
        description: 'Novo Pedido',
      },
      {
        key: '4',
        ctrl: true,
        action: () => navigate('/dashboard/clientes'),
        description: 'Ir para Clientes',
      },
      {
        key: 'b',
        ctrl: true,
        action: () => setSidebarExpanded((prev) => !prev),
        description: 'Recolher/Expandir menu lateral',
      },
      {
        key: 'l',
        ctrl: true,
        shift: true,
        action: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
        description: 'Alternar Modo Claro/Escuro',
      },
      {
        key: 'r',
        ctrl: true,
        action: () => {
          clearAllResourcesCache();
          clearClientesCache();
          window.dispatchEvent(new CustomEvent('sgp:soft-refresh'));
          toast({
            title: 'Sincronizando dados...',
            description: 'Atualizando informações da tela em segundo plano.',
          });
        },
        description: 'Atualizar dados da tela',
      },
    ],
    [navigate, setSidebarExpanded, resolvedTheme, setTheme, toast]
  );

  useKeyboardShortcuts(dashboardShortcuts);

  // Pré-aquecer catálogos estáticos e chunks principais em segundo plano após montagem do Dashboard
  useEffect(() => {
    const timer = setTimeout(() => {
      // Pré-carregar catálogos em memória
      Promise.allSettled([
        api.getVendedoresAtivos(),
        api.getDesignersAtivos(),
        api.getFormasEnvioAtivas(),
        api.getFormasPagamentoAtivas(),
        api.getClientes(),
      ]);
      // Pré-carregar bundles JS das telas mais acessadas para evitar Suspense Spinner na 1ª visita
      import('../components/OrderList').catch(() => {});
      import('./DashboardOverview').catch(() => {});
      import('./Clientes').catch(() => {});
      import('./Expedicao').catch(() => {});
      // Formulários completos de criação/edição só são pré-carregados no Desktop
      if (!isMobile) {
        import('../views/PedidoCreateView').catch(() => {});
        import('../views/PedidoEditView').catch(() => {});
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [isMobile]);

  interface MenuItem {
    icon: any;
    label: string;
    path: string;
    exact?: boolean;
    adminOnly: boolean;
    section: string;
    shortcutLabel?: string;
    blockedSetores?: string[];
  }

  const allMenuItems: MenuItem[] = useMemo(
    () => [
      {
        icon: LayoutDashboard,
        label: 'Início',
        path: '/dashboard',
        exact: true,
        adminOnly: false,
        section: 'OPERACIONAL',
        shortcutLabel: '1',
        blockedSetores: ['designer'],
      },
      {
        icon: ShoppingCart,
        label: 'Pedidos',
        path: '/dashboard/orders',
        adminOnly: false,
        section: 'OPERACIONAL',
        shortcutLabel: '2',
        blockedSetores: ['designer'],
      },
      {
        icon: Plus,
        label: 'Novo Pedido',
        path: '/dashboard/pedido/novo',
        adminOnly: false,
        section: 'OPERACIONAL',
        shortcutLabel: '3',
        blockedSetores: ['designer'],
      },
      {
        icon: Users,
        label: 'Clientes',
        path: '/dashboard/clientes',
        adminOnly: false,
        section: 'OPERACIONAL',
        shortcutLabel: '4',
        blockedSetores: ['designer'],
      },
      {
        icon: Truck,
        label: 'Envios',
        path: '/dashboard/relatorios-envios',
        adminOnly: false,
        section: 'OPERACIONAL',
        blockedSetores: ['designer'],
      },
      {
        icon: Package,
        label: 'Expedição',
        path: '/dashboard/expedicao',
        adminOnly: false,
        section: 'OPERACIONAL',
        blockedSetores: ['designer'],
      },
      {
        icon: Printer,
        label: 'Logs de Impressão',
        path: '/dashboard/print-logs',
        adminOnly: false,
        section: 'OPERACIONAL',
        blockedSetores: ['designer'],
      },
      {
        icon: Palette,
        label: 'Painel Designers',
        path: '/dashboard/painel-designers',
        adminOnly: false,
        section: 'OPERACIONAL',
      },
      {
        icon: Layers,
        label: 'Materiais',
        path: '/dashboard/materiais',
        adminOnly: false,
        section: 'GESTÃO',
        blockedSetores: ['designer'],
      },
      {
        icon: BarChart,
        label: 'Desempenho',
        path: '/dashboard/painel-desempenho',
        adminOnly: true,
        section: 'GESTÃO',
      },
      // {
      //   icon: MonitorPlay,
      //   label: 'Produção',
      //   path: '/dashboard/painel-producao',
      //   adminOnly: false,
      //   section: 'OPERACIONAL'
      // },
      {
        icon: FileText,
        label: 'Fechamentos',
        path: '/dashboard/fechamentos',
        adminOnly: true,
        section: 'GESTÃO',
      },
      {
        icon: Zap,
        label: 'Actions (Beta)',
        path: '/dashboard/actions',
        adminOnly: false,
        requiresActionsPermission: true,
        section: 'SISTEMA',
      },
      {
        icon: Settings,
        label: 'Admin',
        path: '/dashboard/admin',
        adminOnly: true,
        section: 'SISTEMA',
      },
      {
        icon: RefreshCw,
        label: 'Atualizações',
        path: '/update-status',
        adminOnly: false,
        section: 'SISTEMA',
      },
    ],
    []
  );

  // Filtrar menu baseado em permissões (memoizado)
  // Ocultar "Atualizações" na web - apenas desktop Tauri
  const menuItems = useMemo(
    () =>
      allMenuItems.filter(
        (item) =>
          (!item.adminOnly || isAdmin) &&
          (!('requiresActionsPermission' in item && item.requiresActionsPermission) || isAdmin || canUseActions) &&
          !(item.path === '/update-status' && !isTauri()) &&
          (!item.blockedSetores || !item.blockedSetores.includes(setor || 'geral'))
      ),
    [isAdmin, canUseActions, setor, allMenuItems]
  );

  const isActive = useCallback(
    (path: string, exact?: boolean) => {
      if (exact) {
        return location.pathname === path;
      }
      return location.pathname.startsWith(path);
    },
    [location.pathname]
  );

  // Web/PWA: layout simplificado sem sidebar (só no mobile)
  if (!isTauri() && isMobile) {
    return (
      <TooltipProvider delayDuration={300}>
        <PwaLayout>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route
                path="/"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <DashboardOverview />
                  </ProtectedRoute>
                }
              />
              <Route
                path="orders"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <OrderList />
                  </ProtectedRoute>
                }
              />
              <Route
                path="pedido/novo"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <PedidoCreateView />
                  </ProtectedRoute>
                }
              />
              <Route
                path="pedido/editar/:id"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <PedidoEditView />
                  </ProtectedRoute>
                }
              />
              <Route
                path="relatorios-envios"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <RelatoriosEnvios />
                  </ProtectedRoute>
                }
              />
              <Route
                path="expedicao"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <Expedicao />
                  </ProtectedRoute>
                }
              />
              <Route
                path="painel-desempenho"
                element={
                  <ProtectedRoute requireAdmin={true}>
                    <PainelDesempenho />
                  </ProtectedRoute>
                }
              />
              <Route
                path="clientes"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <Clientes />
                  </ProtectedRoute>
                }
              />
              <Route
                path="materiais"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <MaterialAnalysis />
                  </ProtectedRoute>
                }
              />
              <Route
                path="analise-materiais"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <MaterialAnalysis />
                  </ProtectedRoute>
                }
              />
              <Route
                path="fechamentos"
                element={
                  <ProtectedRoute requireAdmin={true}>
                    <Fechamentos />
                  </ProtectedRoute>
                }
              />
              <Route path="painel-designers" element={<TelaPainelDesigners />} />
              <Route
                path="print-logs"
                element={
                  <ProtectedRoute blockedSetores={['designer']}>
                    <PrintLogs />
                  </ProtectedRoute>
                }
              />
              <Route
                path="actions"
                element={
                  <ProtectedRoute requireActionsPermission>
                    <ActionsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="admin"
                element={
                  <ProtectedRoute requireAdmin={true}>
                    <Admin />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </PwaLayout>
      </TooltipProvider>
    );
  }

  // Desktop Tauri: layout com sidebar
  return (
    <>
      <TooltipProvider delayDuration={300}>
        <div className="flex h-[100dvh] bg-background overflow-hidden">
          {/* Sidebar Desktop */}
          <aside
            className={cn(
              'hidden md:flex md:flex-col border-r bg-card transition-all duration-300',
              sidebarExpanded ? 'md:w-64' : 'md:w-20'
            )}
          >
            <div className={cn('p-6 flex items-center justify-between', !sidebarExpanded && 'justify-center p-4')}>
              {sidebarExpanded ? (
                <>
                  <div className="flex flex-col">
                    <h1 className="text-4xl font-bold text-primary italic tracking-tighter">SGP</h1>
                    <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest -mt-1">v{appVersion}</span>
                  </div>
                  <ThemeToggle variant="outline" />
                </>
              ) : (
                <h1 className="text-2xl font-bold text-primary">S</h1>
              )}
            </div>

            <Separator />

            {/* Botão de Toggle */}
            <div className="px-4 py-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSidebarExpanded(!sidebarExpanded)}
                className={cn('w-full', !sidebarExpanded && 'justify-center px-0')}
                aria-label={sidebarExpanded ? 'Recolher menu' : 'Expandir menu'}
                aria-expanded={sidebarExpanded}
              >
                {sidebarExpanded ? (
                  <>
                    <ChevronLeft className="h-4 w-4 mr-2" aria-hidden="true" />
                    Recolher
                  </>
                ) : (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>

            <Separator />

            <nav
              className="flex-1 p-4 space-y-1 overflow-y-auto"
              role="navigation"
              aria-label="Menu principal"
            >
              {menuItems.map((item, index) => {
                const active = isActive(item.path, item.exact);
                const previousItem = menuItems[index - 1];
                const isFirstInSection = !previousItem || previousItem.section !== item.section;

                return (
                  <DashboardMenuItem
                    key={item.path}
                    icon={item.icon}
                    label={item.label}
                    path={item.path}
                    active={active}
                    expanded={sidebarExpanded}
                    needsSeparator={isFirstInSection}
                    separatorLabel={isFirstInSection ? item.section : undefined}
                    showBadge={item.path === '/update-status' && isUpdateAvailable}
                    isFirst={index === 0}
                    shortcutLabel={item.shortcutLabel}
                  />
                );
              })}
            </nav>

            {/* SAFIRA Assistant - Desativado conforme solicitação do usuário */}
            {/* 
            <div className="px-4 py-2">
              <SafiraChat expanded={sidebarExpanded} />
            </div>
            */}

            {/* Versão do App - Agora exibida no Logo */}

            <Separator />

            <div className="p-4">
            {sidebarExpanded && (
              <div className="mb-3 px-3 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-foreground">Usuário: <span className="font-normal text-muted-foreground">{username}</span></p>
                  <div className="flex items-center gap-1">
                    <ThemeToggle />
                    <NotificationBell />
                  </div>
                </div>
                <button
                  onClick={() => setShowChangePassword(true)}
                  className="flex items-center gap-1 text-xs text-primary hover:underline mt-1 transition-colors"
                >
                  <Lock size={12} /> Alterar senha
                </button>

              </div>
            )}
              {!sidebarExpanded ? (
                <div className="flex flex-col items-center gap-2">
                  <ThemeToggle />
                  <NotificationBell />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        className="w-full text-destructive hover:text-destructive hover:bg-destructive/10 transition-all justify-center px-0"
                        onClick={handleLogout}
                        aria-label={`Sair (${username})`}
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Sair ({username})</TooltipContent>
                  </Tooltip>
                </div>
              ) : (
                <Button
                  variant="outline"
                  className="w-full text-destructive hover:text-destructive hover:bg-destructive/10 transition-all justify-start"
                  onClick={handleLogout}
                  aria-label={`Sair (${username})`}
                >
                  <LogOut className="h-4 w-4 mr-2" aria-hidden="true" />
                  <span>Sair</span>
                </Button>
              )}
            </div>
          </aside>

          {/* Main Content */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Content Area */}
            <main className="flex-1 overflow-y-auto p-6" role="main">
              <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <DashboardOverview />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="orders"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <OrderList />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="orders/new"
                    element={<Navigate to="/dashboard/pedido/novo" replace />}
                  />
                  <Route
                    path="orders/edit/:id"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <PedidoEditView />
                      </ProtectedRoute>
                    }
                  />
                  {/* Rota canônica para novo pedido */}
                  <Route
                    path="pedido/novo"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <PedidoCreateView />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="pedido/editar/:id"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <PedidoEditView />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="clientes"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <Clientes />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="painel-producao" element={<ProducaoMaquinas />} />
                  <Route
                    path="relatorios-envios"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <RelatoriosEnvios />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="expedicao"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <Expedicao />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="painel-desempenho"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <PainelDesempenho />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/fechamentos"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <Fechamentos />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <Admin />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/materiais"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoMateriais />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/designers"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoDesigners />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/vendedores"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoVendedores />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/tipos-producao"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoTiposProducao />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/formas-envio"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoFormasEnvio />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/formas-pagamento"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoFormasPagamento />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/usuarios"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoUsuarios />
                      </ProtectedRoute>
                    }
                  />
                  {/* Desativado temporariamente */}
                  {/* <Route 
                path="/admin/template-ficha" 
                element={
                  <ProtectedRoute requireAdmin={true}>
                    <GestaoTemplateFicha />
                  </ProtectedRoute>
                } 
              /> */}
                  <Route
                    path="/admin/template-relatorios"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoTemplateRelatorios />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/maquinas"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoMaquinas />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/reposicoes"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoReposicoes />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/backups"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoBackups />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/auditoria"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoAuditoria />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin/telemetria"
                    element={
                      <ProtectedRoute requireAdmin={true}>
                        <GestaoTelemetria />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="materiais"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <MaterialAnalysis />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="analise-materiais"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <MaterialAnalysis />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="painel-designers" element={<TelaPainelDesigners />} />
                  <Route
                    path="print-logs"
                    element={
                      <ProtectedRoute blockedSetores={['designer']}>
                        <PrintLogs />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="actions"
                    element={
                      <ProtectedRoute requireActionsPermission>
                        <ActionsPage />
                      </ProtectedRoute>
                    }
                  />
                </Routes>
              </Suspense>
            </main>
          </div>
          {/* <SafiraPanel /> - Desativado */}
        </div>
      </TooltipProvider>

      {/* Modal Alterar Senha */}
      <Dialog open={showChangePassword} onOpenChange={(open) => { if (!open) { setShowChangePassword(false); setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' }); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Alterar Senha</DialogTitle>
            <DialogDescription>Digite sua senha atual e a nova senha desejada.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="currentPassword">Senha Atual</Label>
              <Input id="currentPassword" type="password" value={pwForm.currentPassword} onChange={(e) => setPwForm(prev => ({ ...prev, currentPassword: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="newPassword">Nova Senha</Label>
              <Input id="newPassword" type="password" value={pwForm.newPassword} onChange={(e) => setPwForm(prev => ({ ...prev, newPassword: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">Confirmar Nova Senha</Label>
              <Input id="confirmPassword" type="password" value={pwForm.confirmPassword} onChange={(e) => setPwForm(prev => ({ ...prev, confirmPassword: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowChangePassword(false)}>Cancelar</Button>
            <Button onClick={handleChangePassword} disabled={changingPassword}>
              {changingPassword ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Salvando...</> : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Global de Pré-visualização de Impressão disparado por Actions */}
      <ActionPrintPreviewHost />
    </>
  );
}
