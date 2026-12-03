import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireAdmin?: boolean;
  requireActionsPermission?: boolean;
  allowedSetores?: string[];
  blockedSetores?: string[];
}

export default function ProtectedRoute({
  children,
  requireAdmin = false,
  requireActionsPermission = false,
  allowedSetores,
  blockedSetores,
}: ProtectedRouteProps) {
  const { isAuthenticated, isAdmin, canUseActions, setor } = useAuthStore();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-destructive mb-2">Acesso Negado</h2>
          <p className="text-muted-foreground">Você não tem permissão para acessar esta página.</p>
        </div>
      </div>
    );
  }

  if (requireActionsPermission && !isAdmin && !canUseActions) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-destructive mb-2">Acesso Negado</h2>
          <p className="text-muted-foreground">
            Você não tem permissão para usar o módulo Actions. Solicite liberação a um administrador.
          </p>
        </div>
      </div>
    );
  }

  const currentSetor = setor || 'geral';

  if (allowedSetores && !allowedSetores.includes(currentSetor)) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-destructive mb-2">Acesso Negado</h2>
          <p className="text-muted-foreground">Seu setor ({currentSetor}) não tem permissão para acessar esta página.</p>
        </div>
      </div>
    );
  }

  if (blockedSetores && blockedSetores.includes(currentSetor)) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-destructive mb-2">Acesso Negado</h2>
          <p className="text-muted-foreground">Seu setor ({currentSetor}) não tem permissão para acessar esta página.</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

