import { apiClient, setAuthToken } from '../client';
import { useAuthStore } from '../../store/authStore';

export type BackupKind =
  | 'startup'
  | 'pre_migrate'
  | 'pre_rollback'
  | 'pre_restore'
  | 'manual'
  | 'diario'
  | 'pre_deploy'
  | 'outro';

export interface BackupFileInfo {
  filename: string;
  kind: BackupKind;
  size_bytes: number;
  created_at: string;
  age_hours?: number;
}

export interface RestoreRehearsalReport {
  ok: boolean;
  ran_at: string;
  backup_file: string | null;
  integrity: string | null;
  tables: Record<string, number>;
  live_tables: Record<string, number>;
  missing_critical_tables: string[];
  error: string | null;
  duration_seconds?: number;
}

export interface BackupStatusResponse {
  status: 'ok' | 'warning' | 'not_applicable';
  auto_backup_enabled: boolean;
  backup_dir: string;
  mirror_dir: string | null;
  mirror_accessible: boolean;
  total_backups: number;
  total_size_bytes: number;
  database_size_bytes: number;
  latest_backup: BackupFileInfo | null;
  version_stamp: string;
  last_version_backed_up: string | null;
  version_synced: boolean;
  stale_hours?: number;
  is_stale?: boolean;
  last_rehearsal?: RestoreRehearsalReport | null;
  backups: BackupFileInfo[];
}

export interface CreateBackupResponse {
  ok: boolean;
  backup: BackupFileInfo;
  status: Omit<BackupStatusResponse, 'backups'>;
}

export interface VerifyBackupResponse {
  ok: boolean;
  filename: string;
  integrity: string;
}

export interface ApiHealthResponse {
  status: string;
  version: string;
  timestamp: string;
  checks: {
    api: string;
    database: string;
    backup?: string;
  };
  backup?: {
    status: string;
    auto_backup_enabled: boolean;
    total_backups: number;
    version_synced: boolean;
    mirror_accessible: boolean;
    latest_backup: BackupFileInfo | null;
    stale_hours?: number;
    is_stale?: boolean;
    last_rehearsal?: RestoreRehearsalReport | null;
  };
}

const requireSessionToken = (): string => {
  const token = useAuthStore.getState().sessionToken;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  setAuthToken(token);
  return token;
};

export const backupsApi = {
  getBackups: async (limit: number = 50): Promise<BackupStatusResponse> => {
    requireSessionToken();
    const response = await apiClient.get<BackupStatusResponse>('/admin/backups', {
      params: { limit },
    });
    return response.data;
  },

  createManualBackup: async (options?: {
    retention?: number;
    prefix?: string;
  }): Promise<CreateBackupResponse> => {
    requireSessionToken();
    const response = await apiClient.post<CreateBackupResponse>('/admin/backups', null, {
      params: options,
    });
    return response.data;
  },

  verifyBackup: async (filename: string): Promise<VerifyBackupResponse> => {
    requireSessionToken();
    const response = await apiClient.post<VerifyBackupResponse>(
      `/admin/backups/${encodeURIComponent(filename)}/verify`
    );
    return response.data;
  },

  rehearseRestore: async (filename?: string): Promise<RestoreRehearsalReport> => {
    requireSessionToken();
    const response = await apiClient.post<RestoreRehearsalReport>(
      '/admin/backups/rehearsal',
      null,
      { params: filename ? { filename } : undefined }
    );
    return response.data;
  },

  downloadBackup: async (filename: string): Promise<Blob> => {
    requireSessionToken();
    const response = await apiClient.get<Blob>(
      `/admin/backups/${encodeURIComponent(filename)}/download`,
      { responseType: 'blob' }
    );
    return response.data;
  },

  getHealthStatus: async (): Promise<ApiHealthResponse> => {
    const response = await apiClient.get<ApiHealthResponse>('/health', {
      headers: { 'X-Silent-Request': 'true' },
    });
    return response.data;
  },
};

