import { apiClient, setAuthToken } from '../client';
import { useAuthStore } from '../../store/authStore';
import { ActionExecutionLog, AutomationRule } from '../../types/actions';

const ensureAuthToken = (): boolean => {
  const token = useAuthStore.getState().sessionToken;
  if (!token) return false;
  setAuthToken(token);
  return true;
};

export type CreateActionRuleInput = Omit<
  AutomationRule,
  'id' | 'createdAt' | 'updatedAt' | 'executionCount' | 'lastExecutedAt'
>;

export const actionsApi = {
  getRules: async (): Promise<AutomationRule[]> => {
    if (!ensureAuthToken()) return [];
    const response = await apiClient.get<AutomationRule[]>('/actions/rules', {
      headers: { 'X-Silent-Request': 'true' },
    });
    return Array.isArray(response.data) ? response.data : [];
  },

  createRule: async (payload: CreateActionRuleInput): Promise<AutomationRule> => {
    ensureAuthToken();
    const response = await apiClient.post<AutomationRule>('/actions/rules', payload);
    return response.data;
  },

  updateRule: async (id: string, payload: Partial<AutomationRule>): Promise<AutomationRule> => {
    ensureAuthToken();
    const response = await apiClient.patch<AutomationRule>(`/actions/rules/${id}`, payload);
    return response.data;
  },

  toggleRule: async (id: string): Promise<AutomationRule> => {
    ensureAuthToken();
    const response = await apiClient.post<AutomationRule>(`/actions/rules/${id}/toggle`);
    return response.data;
  },

  deleteRule: async (id: string): Promise<void> => {
    ensureAuthToken();
    await apiClient.delete(`/actions/rules/${id}`);
  },

  resetDefaults: async (): Promise<AutomationRule[]> => {
    ensureAuthToken();
    const response = await apiClient.post<AutomationRule[]>('/actions/rules/reset-defaults');
    return Array.isArray(response.data) ? response.data : [];
  },

  getLogs: async (limit = 100): Promise<ActionExecutionLog[]> => {
    if (!ensureAuthToken()) return [];
    const response = await apiClient.get<ActionExecutionLog[]>('/actions/logs', {
      params: { limit },
      headers: { 'X-Silent-Request': 'true' },
    });
    return Array.isArray(response.data) ? response.data : [];
  },

  createLog: async (
    payload: Omit<ActionExecutionLog, 'id' | 'executedAt'>
  ): Promise<ActionExecutionLog | null> => {
    if (!ensureAuthToken()) return null;
    try {
      const response = await apiClient.post<ActionExecutionLog>('/actions/logs', payload, {
        headers: { 'X-Silent-Request': 'true' },
      });
      return response.data;
    } catch {
      return null;
    }
  },

  clearLogs: async (): Promise<void> => {
    ensureAuthToken();
    await apiClient.delete('/actions/logs');
  },
};

