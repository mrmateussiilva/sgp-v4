import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { applyTauriAdapter, setAdapterFallbackBaseUrl } from '../services/tauriAxiosAdapter';
import { logger } from '../utils/logger';
import { useAuthStore } from '../store/authStore';
import { trackError, trackSlowRequest } from '../services/telemetryService';

// Endpoints para verificação de conexão (sem autenticação)
const STATUS_ENDPOINTS = ['/health'];
const RETRY_DELAYS_MS = [400, 1000];
const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  __retryCount?: number;
  __startTs?: number;
}

let API_BASE_URL = '';
let authToken: string | null = null;

type ApiFailureListener = (error: AxiosError) => void;

const listeners = new Set<ApiFailureListener>();

const apiClient: AxiosInstance = axios.create({
  timeout: 10000, // Reduzido para 10 segundos para falhar mais rápido no browser
});

applyTauriAdapter(apiClient);

export function isSameOriginAsApi(url: string | undefined, baseUrl: string): boolean {
  if (!url) return true;
  // Se for relativa, será resolvida na baseURL da própria API
  if (!/^https?:\/\//i.test(url)) {
    return true;
  }
  if (!baseUrl) {
    return false;
  }
  try {
    const urlObj = new URL(url);
    const baseWithProto = /^https?:\/\//i.test(baseUrl) ? baseUrl : `http://${baseUrl}`;
    const baseObj = new URL(baseWithProto);
    return urlObj.origin === baseObj.origin;
  } catch {
    return false;
  }
}

apiClient.interceptors.request.use((config) => {
  const headers = config.headers ?? {} as Record<string, string>;

  const effectiveBaseUrl = config.baseURL || API_BASE_URL;
  const isTargetSameOrigin = isSameOriginAsApi(config.url, effectiveBaseUrl);
  const skipAuth = headers['X-No-Auth'] === 'true';

  if (authToken && !skipAuth && isTargetSameOrigin) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  if (headers['X-No-Auth']) {
    delete headers['X-No-Auth'];
  }

  // Bypass ngrok browser warning for all requests
  headers['ngrok-skip-browser-warning'] = 'any';

  config.headers = headers;
  (config as RetryableRequestConfig).__startTs =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    const cfg = response.config as RetryableRequestConfig | undefined;
    const url = cfg?.url || '';
    if (cfg?.__startTs && !url.includes('/telemetria/') && !url.includes('/health')) {
      const durationMs =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - cfg.__startTs;
      if (durationMs > 2500) {
        trackSlowRequest(url, durationMs, response.status);
      }
    }
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as RetryableRequestConfig | undefined;
    const isSilent = config?.headers?.['X-Silent-Request'] === 'true';
    const skipRetry = config?.headers?.['X-Skip-Retry'] === 'true';
    const isCancel = axios.isCancel(error);
    const method = (config?.method || 'get').toLowerCase();
    const isHealthProbe = Boolean(config?.url?.includes('/health'));
    const statusCode = error.response?.status;
    const isTransientFailure = !error.response || (statusCode !== undefined && TRANSIENT_STATUS_CODES.has(statusCode));

    // Retry transparente para GET idempotentes em falhas transitórias antes de sinalizar queda
    if (
      config &&
      method === 'get' &&
      !isSilent &&
      !skipRetry &&
      !isCancel &&
      !isHealthProbe &&
      isTransientFailure &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      const retryCount = config.__retryCount ?? 0;
      if (retryCount < RETRY_DELAYS_MS.length) {
        config.__retryCount = retryCount + 1;
        const delay = RETRY_DELAYS_MS[retryCount];
        await new Promise((resolve) => setTimeout(resolve, delay));
        return apiClient.request(config);
      }
    }

    // Log detalhado para erros 422 (Unprocessable Entity) com headers sanitizados
    if (error.response?.status === 422) {
      const sanitizedHeaders = { ...(error.config?.headers as Record<string, unknown> | undefined) };
      if (sanitizedHeaders.Authorization) {
        sanitizedHeaders.Authorization = 'Bearer ***';
      }
      if (sanitizedHeaders.authorization) {
        sanitizedHeaders.authorization = 'Bearer ***';
      }
      logger.error('[API Client] Erro 422 - Unprocessable Entity:', {
        url: error.config?.url,
        method: error.config?.method,
        data: error.config?.data,
        responseData: error.response?.data,
        headers: sanitizedHeaders,
      });
    }

    // Tratamento global de 401 Unauthorized (sessão expirada / token inválido)
    if (error.response?.status === 401) {
      const isLoginRequest = error.config?.url?.includes('/auth/login');
      if (!isLoginRequest && !isSilent) {
        logger.warn('[API Client] 401 Unauthorized recebido. Deslogando usuário...');
        setAuthToken(null);
        try {
          useAuthStore.getState().logout();
        } catch {
          // ignore
        }
      }
    }

    if (!error.response && !isSilent && !isCancel) {
      listeners.forEach((listener) => listener(error));
    }
    const url = config?.url || '';
    if (!isCancel && !isSilent && !isHealthProbe && !url.includes('/telemetria/')) {
      const durationMs = config?.__startTs
        ? Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
              config.__startTs
          )
        : undefined;
      trackError(
        'api_error',
        {
          url: url.slice(0, 140),
          method: method.toUpperCase(),
          status: statusCode ?? null,
          code: error.code ?? null,
        },
        durationMs
      );
    }
    return Promise.reject(error);
  }
);

const normalizeBaseUrl = (url: string) => url.replace(/\/+$/, '');

export function setApiUrl(url: string): void {
  API_BASE_URL = normalizeBaseUrl(url);
  apiClient.defaults.baseURL = API_BASE_URL;
  // Sincronizar o fallback do adaptador Tauri para garantir que requisições relativas
  // funcionem mesmo se o config.baseURL for perdido durante o merge do Axios
  setAdapterFallbackBaseUrl(API_BASE_URL);
}

export function getApiUrl(): string {
  return API_BASE_URL;
}

export function onApiFailure(listener: ApiFailureListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function normalizeApiUrl(url: string): string {
  return normalizeBaseUrl(url);
}

export async function verifyApiConnection(baseUrl: string): Promise<string> {
  const normalized = normalizeBaseUrl(baseUrl);
  let lastError: unknown;
  let lastResponse: AxiosError | null = null;

  // Reduzido para 8 segundos (metade do anterior) para evitar hang no browser
  const timeout = 8000;

  for (const endpoint of STATUS_ENDPOINTS) {
    try {
      const fullUrl = `${normalized}${endpoint}`;
      logger.debug(`Verificando conexão em: ${fullUrl}`);

      // Criar uma requisição sem o interceptor de autenticação para verificação
      const response = await apiClient.get(endpoint, {
        baseURL: normalized,
        timeout,
        headers: {
          'Accept': 'application/json',
          'X-No-Auth': 'true',
        },
        // Aceitar qualquer status HTTP (mesmo 401/403/404) como indicação de que API está acessível
        validateStatus: () => true,
      });

      logger.debug(`Endpoint ${endpoint} respondeu com status ${response.status}`);

      // Se recebeu qualquer resposta HTTP (mesmo que seja erro), significa que API está acessível
      if (response.status >= 200 && response.status < 500) {
        return endpoint;
      }
    } catch (error) {
      lastError = error;
      if (error instanceof AxiosError) {
        const fullUrl = `${normalized}${endpoint}`;
        lastResponse = error;

        logger.debug(`Erro ao verificar ${fullUrl}:`, {
          message: error.message,
          code: error.code,
          response: error.response?.status,
          isApiAccessible: error.response !== undefined,
        });

        // Se recebeu resposta HTTP (mesmo que seja erro 401/403/404/307), API está acessível
        if (error.response && error.response.status < 500) {
          logger.debug(`API acessível (respondeu com status ${error.response.status})`);
          return endpoint;
        }
      }
    }
  }

  // Se chegou aqui, nenhum endpoint respondeu
  if (lastResponse && lastResponse.response) {
    const status = lastResponse.response.status;
    logger.warn(`API respondeu mas endpoints de verificação falharam (status: ${status})`);
    // Mesmo assim, considerar como sucesso se recebeu resposta HTTP
    if (status < 500) {
      return STATUS_ENDPOINTS[0]; // Retornar primeiro endpoint tentado
    }
  }

  if (lastError instanceof AxiosError) {
    // Melhorar mensagem de erro
    const errorMessage = (lastError.code === 'ECONNREFUSED' || lastError.code === 'ERR_NETWORK')
      ? `Não foi possível conectar ao servidor em ${normalized}. Verifique:\n- Se a API está rodando na porta 8000\n- Se o IP está correto (ex: 192.168.15.2:8000)\n- Se o firewall permite conexões\n- Se está na mesma rede`
      : lastError.code === 'ETIMEDOUT' || lastError.code === 'ECONNABORTED'
        ? `Timeout ao conectar ao servidor em ${normalized}. Verifique a conexão de rede.`
        : lastError.message || 'Erro desconhecido ao conectar à API';

    const enhancedError = new Error(errorMessage);
    // Adicionar erro original para debug
    Object.assign(enhancedError, { originalError: lastError });
    throw enhancedError;
  }

  throw new Error(`API não respondeu aos endpoints de verificação em ${normalized}. Verifique se a API está rodando e acessível na rede.`);
}

export function setAuthToken(token: string | null): void {
  if (authToken === token) {
    return;
  }
  authToken = token;
}

export { apiClient };
