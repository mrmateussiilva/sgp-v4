import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 horas

interface AuthState {
  isAuthenticated: boolean;
  userId: number | null;
  username: string | null;
  isAdmin: boolean;
  canUseActions: boolean;
  setor: string | null;
  sessionToken: string | null;
  sessionExpiresAt: number | null;
  login: (payload: {
    userId: number;
    username: string;
    sessionToken: string;
    isAdmin?: boolean;
    canUseActions?: boolean;
    setor?: string;
    expiresInSeconds?: number;
  }) => void;
  setPermissions: (payload: { isAdmin?: boolean; canUseActions?: boolean; setor?: string }) => void;
  logout: () => void;
}

const createInitialState = (): Omit<AuthState, 'login' | 'logout' | 'setPermissions'> => ({
  isAuthenticated: false,
  userId: null,
  username: null,
  isAdmin: false,
  canUseActions: false,
  setor: null,
  sessionToken: null,
  sessionExpiresAt: null,
});

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      ...createInitialState(),
      login: ({ userId, username, sessionToken, isAdmin = false, canUseActions = false, setor, expiresInSeconds }) => {
        const ttlMs =
          typeof expiresInSeconds === 'number' && expiresInSeconds > 0
            ? expiresInSeconds * 1000
            : DEFAULT_SESSION_TTL_MS;
        set({
          isAuthenticated: true,
          userId,
          username,
          isAdmin,
          canUseActions: Boolean(isAdmin || canUseActions),
          setor: setor || 'geral',
          sessionToken,
          sessionExpiresAt: Date.now() + ttlMs,
        });
      },
      setPermissions: ({ isAdmin, canUseActions, setor }) => {
        set((state) => {
          const nextIsAdmin = isAdmin !== undefined ? isAdmin : state.isAdmin;
          const nextCanUseActions =
            canUseActions !== undefined
              ? Boolean(nextIsAdmin || canUseActions)
              : Boolean(nextIsAdmin || state.canUseActions);
          return {
            isAdmin: nextIsAdmin,
            canUseActions: nextCanUseActions,
            setor: setor !== undefined ? setor : state.setor,
          };
        });
      },
      logout: () => {
        if (typeof window !== 'undefined') {
          try {
            if ('caches' in window) {
              caches.delete('api-cache').catch(() => {});
            }
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
              navigator.serviceWorker.controller.postMessage({ type: 'SGP_CLEAR_API_CACHE' });
            }
          } catch {
            // Ignore cache cleanup errors on logout
          }
        }
        set(createInitialState());
      },
    }),
    {
      name: 'auth-storage',
      onRehydrateStorage: () => (state) => {
        if (!state) {
          return;
        }
        queueMicrotask(() => {
          const { sessionToken, sessionExpiresAt, logout } = state;
          if (!sessionToken || !sessionExpiresAt || sessionExpiresAt <= Date.now()) {
            logout();
          }
        });
      },
      partialize: (state) => ({
        isAuthenticated: state.isAuthenticated,
        userId: state.userId,
        username: state.username,
        isAdmin: state.isAdmin,
        canUseActions: state.canUseActions,
        setor: state.setor,
        sessionToken: state.sessionToken,
        sessionExpiresAt: state.sessionExpiresAt,
      }),
    }
  )
);
