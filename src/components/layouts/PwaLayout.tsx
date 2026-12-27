import { ReactNode, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Truck,
  LogOut,
  Menu,
  BarChart,
  Users,
  FileText,
  Package,
  Palette,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { api } from '@/services/api';
import { Button } from '@/components/ui/button';
import { isTauri } from '@/utils/isTauri';
import { BottomNavBar } from './BottomNavBar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { PwaInstallPrompt } from '@/components/PwaInstallPrompt';
import { ordersSocket, type OrdersSocketStatus } from '@/lib/realtimeOrders';
import { cn } from '@/lib/utils';

interface PwaLayoutProps {
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  path: string;
  label: string;
  icon: typeof LayoutDashboard;
  exact?: boolean;
  adminOnly?: boolean;
}> = [
    { path: '/dashboard', label: 'Início', icon: LayoutDashboard, exact: true },
    { path: '/dashboard/orders', label: 'Pedidos', icon: ShoppingCart },
    { path: '/dashboard/pedido/novo', label: 'Novo', icon: ShoppingCart },
    { path: '/dashboard/painel-designers', label: 'Designers', icon: Palette },
    { path: '/dashboard/producao-maquinas', label: 'Produção', icon: Printer },
    { path: '/dashboard/clientes', label: 'Clientes', icon: Users },
    { path: '/dashboard/relatorios-envios', label: 'Envios', icon: Truck },
    { path: '/dashboard/expedicao', label: 'Expedição', icon: Package },
    { path: '/dashboard/painel-desempenho', label: 'Desempenho', icon: BarChart, adminOnly: true },
    { path: '/dashboard/fechamentos', label: 'Fechamentos', icon: FileText, adminOnly: true },
  ];

export function PwaLayout({ children }: PwaLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const username = useAuthStore((state) => state.username);
  const isAdmin = useAuthStore((state) => state.isAdmin);
  const tauri = isTauri();

  const [socketStatus, setSocketStatus] = useState<OrdersSocketStatus>(() =>
    ordersSocket.getCurrentStatus()
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const unsubscribe = ordersSocket.onStatus(setSocketStatus);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const connectionBadge = !isOnline
    ? { label: 'Offline', dotClass: 'bg-slate-400', badgeClass: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' }
    : socketStatus.isConnected
      ? { label: 'Ao vivo', dotClass: 'bg-emerald-500', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' }
      : { label: 'Reconectando', dotClass: 'bg-amber-500 animate-pulse', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' };

  const filteredNavItems = NAV_ITEMS.filter((item) => {
    if (item.adminOnly && !isAdmin) return false;
    if (item.path === '/dashboard/pedido/novo' && !tauri) return false;
    return true;
  });

  const isActive = (path: string, exact?: boolean) => {
    if (exact) return location.pathname === path;
    return location.pathname.startsWith(path);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      navigate('/login');
    } catch {
      navigate('/login');
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] bg-background overflow-hidden">
      {/* Header fixo no topo */}
      <header
        className={cn(
          'flex-shrink-0 h-14 px-3 sm:px-4 flex items-center justify-between',
          'bg-card border-b border-border shadow-sm',
          'sticky top-0 z-50'
        )}
      >
        {/* Logo */}
        <Link
          to="/dashboard"
          className="flex items-center gap-2 font-bold text-primary text-lg hover:opacity-90 transition-opacity min-h-[44px]"
          aria-label="SGP - Início"
        >
          <span>SGP</span>
          <span className="text-[10px] font-semibold text-muted-foreground px-1.5 py-0.5 rounded bg-muted">
            v{import.meta.env.VITE_APP_VERSION}
          </span>
        </Link>

        {/* Nav - desktop: linha com scroll horizontal seguro se necessário */}
        <nav
          className="hidden sm:flex items-center gap-1 overflow-x-auto max-w-[55vw]"
          role="navigation"
          aria-label="Menu principal"
        >
          {filteredNavItems.map(({ path, label, icon: Icon, exact }) => {
            const active = isActive(path, exact);
            return (
              <Link
                key={path}
                to={path}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors min-h-[44px]',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>

        {/* Mobile: menu hamburger - Oculto em favor da BottomNavBar */}
        <div className="hidden items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="min-h-[44px] min-w-[44px]"
                aria-label="Abrir menu"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {filteredNavItems.map(({ path, label, icon: Icon, exact }) => {
                const active = isActive(path, exact);
                return (
                  <DropdownMenuItem key={path} asChild>
                    <Link
                      to={path}
                      className={cn(
                        'flex items-center gap-2 cursor-pointer',
                        active && 'bg-accent font-medium'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Status + Instalar + Atualizar + Tema + Notificações + Sair */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              if (!socketStatus.isConnected && isOnline) {
                ordersSocket.connect();
              }
            }}
            className={cn(
              'inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-[11px] font-semibold transition-colors',
              connectionBadge.badgeClass
            )}
            title={
              !isOnline
                ? 'Sem conexão com a internet'
                : socketStatus.isConnected
                  ? 'Atualizações em tempo real conectadas'
                  : 'Clique para reconectar ao tempo real'
            }
            aria-label={`Status de conexão: ${connectionBadge.label}`}
          >
            <span className={cn('h-2 w-2 rounded-full shrink-0', connectionBadge.dotClass)} />
            <span className="hidden sm:inline">{connectionBadge.label}</span>
          </button>

          <PwaInstallPrompt />

          {!tauri && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:text-foreground"
              onClick={() => window.location.reload()}
              aria-label="Atualizar tela"
              title="Atualizar tela"
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          )}

          <ThemeToggle />
          <NotificationBell />
          <span className="hidden md:inline text-sm text-muted-foreground truncate max-w-[120px]">
            {username}
          </span>


          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive hover:bg-destructive/10 min-h-[44px]"
            onClick={handleLogout}
            aria-label="Sair"
          >
            <LogOut className="h-4 w-4 md:mr-1" />
            <span className="hidden md:inline">Sair</span>
          </Button>
        </div>
      </header>

      {/* Área de conteúdo */}
      <main
        className="flex-1 overflow-auto p-2 sm:p-4 md:p-6 pt-2 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:pb-4 custom-scrollbar max-w-7xl mx-auto w-full"
        role="main"
      >
        {children}
      </main>

      {/* Barra de Navegação Inferior - Mobile only */}
      <BottomNavBar />
    </div>
  );
}
