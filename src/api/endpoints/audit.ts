import { apiClient, setAuthToken } from '../client';
import { useAuthStore } from '../../store/authStore';

export type KnownAuditAction =
  | 'login_success'
  | 'login_failed'
  | 'login_blocked'
  | 'user_created'
  | 'user_updated'
  | 'user_deleted'
  | 'backup_created'
  | 'restore_rehearsal'
  | 'backup_downloaded';

export interface AuditLogEntry {
  id: number;
  created_at: string | null;
  user_id: number | null;
  username: string | null;
  action: KnownAuditAction | string;
  entity: string | null;
  entity_id: string | null;
  detail: string | null;
  ip: string | null;
  success: boolean;
}

export interface ListAuditParams {
  action?: string;
  username?: string;
  success?: boolean;
  limit?: number;
  offset?: number;
}

const requireSessionToken = (): string => {
  const token = useAuthStore.getState().sessionToken;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  setAuthToken(token);
  return token;
};

export const auditApi = {
  listAuditLogs: async (params?: ListAuditParams): Promise<AuditLogEntry[]> => {
    requireSessionToken();
    const cleanParams: Record<string, unknown> = {};
    if (params?.action) cleanParams.action = params.action;
    if (params?.username && params.username.trim()) cleanParams.username = params.username.trim();
    if (typeof params?.success === 'boolean') cleanParams.success = params.success;
    if (typeof params?.limit === 'number') cleanParams.limit = params.limit;
    if (typeof params?.offset === 'number') cleanParams.offset = params.offset;

    const response = await apiClient.get<AuditLogEntry[]>('/admin/audit', {
      params: cleanParams,
    });
    return Array.isArray(response.data) ? response.data : [];
  },
};

