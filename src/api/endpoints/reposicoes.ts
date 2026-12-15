import { apiClient, setAuthToken } from '../client';
import { useAuthStore } from '../../store/authStore';

export interface ReposicaoCreatePayload {
  order_id: number;
  motivo: string;
  descricao?: string | null;
  data_solicitacao?: string;
  data_entrega_prevista?: string | null;
  status?: 'Pendente' | 'Em Processamento' | 'Concluída' | 'Cancelada';
  prioridade?: 'NORMAL' | 'ALTA';
  observacao?: string | null;
  replacement_order_id?: number | null;
  zero_values?: boolean;
}

export interface ReposicaoResponse {
  id: number;
  numero?: string | null;
  order_id: number;
  motivo: string;
  descricao?: string | null;
  data_solicitacao: string;
  data_entrega_prevista?: string | null;
  status: string;
  prioridade: string;
  observacao?: string | null;
  financeiro: boolean;
  conferencia: boolean;
  sublimacao: boolean;
  costura: boolean;
  expedicao: boolean;
  pronto: boolean;
  created_at: string;
  updated_at: string;
  replacement_order_id?: number | null;
  zero_values: boolean;
}

const requireSessionToken = (): string => {
  const token = useAuthStore.getState().sessionToken;
  if (!token) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  setAuthToken(token);
  return token;
};

export const reposicoesApi = {
  createReposicao: async (payload: ReposicaoCreatePayload): Promise<ReposicaoResponse> => {
    requireSessionToken();
    const response = await apiClient.post<ReposicaoResponse>('/reposicoes/', {
      ...payload,
      motivo: payload.motivo.trim(),
    });
    return response.data;
  },

  listReposicoes: async (params?: {
    order_id?: number;
    status?: string;
  }): Promise<ReposicaoResponse[]> => {
    requireSessionToken();
    const response = await apiClient.get<ReposicaoResponse[]>('/reposicoes/', { params });
    return response.data ?? [];
  },

  getReposicao: async (reposicaoId: number): Promise<ReposicaoResponse> => {
    requireSessionToken();
    const response = await apiClient.get<ReposicaoResponse>(`/reposicoes/${reposicaoId}`);
    return response.data;
  },

  deleteReposicao: async (reposicaoId: number): Promise<void> => {
    requireSessionToken();
    await apiClient.delete(`/reposicoes/${reposicaoId}`);
  },
};

