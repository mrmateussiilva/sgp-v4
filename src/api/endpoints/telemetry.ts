import { apiClient } from '../client';

export interface TelemetrySummaryResponse {
  period_days: number;
  total_events: number;
  active_users: number;
  online_users: number;
  latest_app_version: string | null;
  total_sessions: number;
  error_count: number;
  slow_count: number;
  top_pages: Array<{
    route: string;
    views: number;
    unique_users: number;
    avg_duration_ms: number | null;
  }>;
  top_actions: Array<{
    event_name: string;
    category: string;
    count: number;
    error_count: number;
  }>;
  users_breakdown: Array<{
    username: string;
    setor: string;
    events_count: number;
    errors_count: number;
    last_seen: string | null;
    is_online: boolean;
    app_version: string | null;
    current_route: string | null;
    is_up_to_date: boolean | null;
    platforms: string[];
  }>;
  setor_breakdown: Array<{
    setor: string;
    events_count: number;
    unique_users: number;
  }>;
  platform_breakdown: Array<{
    platform: string;
    events_count: number;
    unique_users: number;
  }>;
  hourly_activity: Array<{
    hour: number;
    count: number;
  }>;
  daily_activity: Array<{
    date: string;
    events: number;
    errors: number;
  }>;
  slow_endpoints?: Array<{
    endpoint: string;
    count: number;
    avg_duration_ms: number;
    max_duration_ms: number;
  }>;
  recent_errors: Array<{
    id: number;
    created_at: string | null;
    event_type: string;
    event_name: string;
    category: string;
    route: string | null;
    username: string;
    setor: string | null;
    platform: string;
    app_version: string | null;
    duration_ms: number | null;
    metadata: Record<string, unknown> | null;
  }>;
}

export interface TelemetryEventRow {
  id: number;
  created_at: string | null;
  event_type: string;
  event_name: string;
  category: string;
  user_id: number | null;
  username: string | null;
  setor: string | null;
  session_id: string | null;
  platform: string;
  app_version: string | null;
  route: string | null;
  duration_ms: number | null;
  success: boolean;
  metadata: Record<string, unknown> | null;
}

export const telemetryApi = {
  getSummary: async (params?: {
    days?: number;
    setor?: string;
    platform?: string;
  }): Promise<TelemetrySummaryResponse> => {
    const response = await apiClient.get<TelemetrySummaryResponse>('/telemetria/summary', {
      params,
    });
    return response.data;
  },

  listEvents: async (params?: {
    event_type?: string;
    category?: string;
    username?: string;
    platform?: string;
    success?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<TelemetryEventRow[]> => {
    const response = await apiClient.get<TelemetryEventRow[]>('/telemetria/events', {
      params,
    });
    return response.data;
  },

  cleanup: async (keepDays = 30): Promise<{ deleted: number; keep_days: number }> => {
    const response = await apiClient.delete<{ deleted: number; keep_days: number }>(
      '/telemetria/cleanup',
      { params: { keep_days: keepDays } }
    );
    return response.data;
  },
};
