import { getApiUrl } from '@/api/client';
import { useAuthStore } from '@/store/authStore';
import { logger } from '@/utils/logger';

export interface OrdersSocketStatus {
  isConnected: boolean;
  reconnectAttempts: number;
  lastEventAt: number | null;
  lastError?: string;
}

export interface OrderEventMessage {
  type: string;
  order?: unknown;
  order_id?: number;
  [key: string]: unknown;
}

type MessageListener = (message: OrderEventMessage) => void;
type StatusListener = (status: OrdersSocketStatus) => void;

const INITIAL_STATUS: OrdersSocketStatus = {
  isConnected: false,
  reconnectAttempts: 0,
  lastEventAt: null,
};

class OrdersWebSocketManager {
  private socket: WebSocket | null = null;
  private currentUrl: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pongTimeoutMs = 4000;
  private listeners = new Set<MessageListener>();
  private statusListeners = new Set<StatusListener>();
  private status: OrdersSocketStatus = { ...INITIAL_STATUS };
  private shouldStayConnected = false;
  private maxReconnectAttempts = 10; // Limitar tentativas para evitar spam de erros
  private consecutiveFailures = 0;
  private isConnecting = false; // Flag para evitar múltiplas conexões simultâneas
  private lastReconnectAttempt = 0; // Timestamp da última tentativa de reconexão
  private minReconnectInterval = 2000; // Mínimo de 2 segundos entre tentativas

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (import.meta.env.DEV) {
          logger.debug('🌐 Navegador online detectado. Resetando e tentando conectar WebSocket...');
        }
        this.handleNetworkOrVisibilityChange();
      });

      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          if (import.meta.env.DEV) {
            logger.debug('👀 Tab visível detectada. Resetando e tentando conectar WebSocket...');
          }
          this.handleNetworkOrVisibilityChange();
        }
      });
    }
  }

  private handleNetworkOrVisibilityChange(): void {
    if (!this.shouldStayConnected) return;

    // Se estiver desconectado, tentar reconectar imediatamente
    if (!this.status.isConnected && !this.isConnecting) {
      this.consecutiveFailures = 0;
      this.lastReconnectAttempt = 0;
      this.clearReconnectTimer();
      this.ensureConnection(true);
    } else if (this.status.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN) {
      // Se estiver conectado, enviar ping com watchdog de 4s para detectar socket zumbi (half-open)
      this.sendPingWithWatchdog();
    }
  }

  private forceDisconnectForReconnect(): void {
    this.stopPing();
    if (this.socket) {
      try {
        this.socket.close(4000, 'Heartbeat timeout');
      } catch (error) {
        // ignore
      }
      this.socket = null;
    }
    this.isConnecting = false;
    this.updateStatus({ isConnected: false, lastError: 'Heartbeat timeout' });
    this.scheduleReconnect();
  }

  subscribe(listener: MessageListener): () => void {
    this.listeners.add(listener);
    this.shouldStayConnected = true;
    this.ensureConnection();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.teardownIfIdle();
      }
    };
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(): void {
    this.shouldStayConnected = true;
    this.ensureConnection(true);
  }

  disconnect(): void {
    this.shouldStayConnected = false;
    this.clearReconnectTimer();
    this.stopPing();
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.close(1000, 'Manual disconnect');
    }
    this.socket = null;
    this.currentUrl = null;
    this.updateStatus({ ...INITIAL_STATUS });
  }

  getListenerCount(): number {
    return this.listeners.size;
  }

  getCurrentStatus(): OrdersSocketStatus {
    return this.status;
  }

  private ensureConnection(forceReconnect = false): void {
    // Evitar múltiplas conexões simultâneas
    if (this.isConnecting && !forceReconnect) {
      return;
    }

    // Debounce: verificar se passou tempo suficiente desde a última tentativa
    const now = Date.now();
    const timeSinceLastAttempt = now - this.lastReconnectAttempt;
    if (timeSinceLastAttempt < this.minReconnectInterval && !forceReconnect && this.lastReconnectAttempt > 0) {
      if (import.meta.env.DEV) {
        logger.debug(`⏳ Aguardando ${this.minReconnectInterval - timeSinceLastAttempt}ms antes de reconectar...`);
      }
      this.scheduleReconnect();
      return;
    }

    const wsUrl = this.buildWebSocketUrl();
    if (!wsUrl) {
      this.updateStatus({
        isConnected: false,
        lastError: 'API base URL não configurada',
      });
      return;
    }

    // Se já existe um socket, verificar o estado
    if (this.socket) {
      const currentState = this.socket.readyState;

      // Se está conectado ou conectando, não fazer nada (a menos que force reconnect)
      if (!forceReconnect && (currentState === WebSocket.OPEN || currentState === WebSocket.CONNECTING)) {
        // Se a URL mudou, precisamos reconectar
        if (this.currentUrl && this.currentUrl !== wsUrl) {
          forceReconnect = true;
        } else {
          return; // Já está conectando ou conectado com a URL correta
        }
      }

      // Se precisa reconectar, fechar o socket antigo de forma segura
      if (forceReconnect || (this.currentUrl && this.currentUrl !== wsUrl)) {
        // Se está conectando, aguardar um pouco antes de fechar
        if (currentState === WebSocket.CONNECTING) {
          // Aguardar até que o estado mude ou timeout
          setTimeout(() => {
            if (this.socket) {
              try {
                const state = this.socket.readyState;
                if (state === WebSocket.OPEN || state === WebSocket.CONNECTING) {
                  this.socket.close(1000, 'Reconnecting');
                }
              } catch (error) {
                // Ignorar erros ao fechar
              }
              this.socket = null;
              this.isConnecting = false;
              // Tentar conectar novamente após fechar
              if (this.shouldStayConnected) {
                this.ensureConnection(false);
              }
            }
          }, 200);
          return;
        }

        // Se está aberto, pode fechar normalmente
        try {
          if (currentState === WebSocket.OPEN) {
            this.socket.close(1000, 'Reconnecting');
          }
        } catch (error) {
          // Ignorar erros ao fechar
        }
        this.socket = null;
      } else if (currentState === WebSocket.CLOSED || currentState === WebSocket.CLOSING) {
        // Socket já está fechado ou fechando, apenas limpar referência
        this.socket = null;
      }
    }

    this.currentUrl = wsUrl;
    this.clearReconnectTimer();
    this.isConnecting = true;

    try {
      if (import.meta.env.DEV) {
        logger.debug('🔌 Tentando conectar WebSocket:', wsUrl);
      }

      this.socket = new WebSocket(wsUrl);
    } catch (error) {
      // Resetar flag de conexão em caso de erro
      this.isConnecting = false;

      // Silenciar erros esperados de criação de WebSocket
      if (import.meta.env.DEV) {
        logger.warn('⚠️ Não foi possível criar conexão WebSocket:', error);
      }
      this.scheduleReconnect();
      return;
    }

    this.socket.onopen = () => {
      // Resetar flag de conexão e contador de falhas
      this.isConnecting = false;
      this.consecutiveFailures = 0;

      if (import.meta.env.DEV) {
        logger.debug('✅ WebSocket conectado com sucesso:', this.currentUrl);
      }

      // Tentar autenticar enviando token como mensagem (caso o servidor espere dessa forma)
      // Alguns servidores podem esperar autenticação após a conexão ser estabelecida
      const authState = useAuthStore.getState();
      const token = authState.sessionToken;

      if (token && this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          // Enviar mensagem de autenticação (alguns servidores esperam isso)
          // O servidor pode esperar: { type: 'auth', token: '...' } ou similar
          this.socket.send(JSON.stringify({
            type: 'authenticate',
            token: token
          }));

          if (import.meta.env.DEV) {
            logger.debug('🔐 Token de autenticação enviado via mensagem');
          }
        } catch (error) {
          if (import.meta.env.DEV) {
            logger.warn('⚠️ Erro ao enviar token de autenticação:', error);
          }
        }
      }

      this.updateStatus({
        isConnected: true,
        reconnectAttempts: 0,
        lastError: undefined,
      });
      this.startPing();
    };

    this.socket.onclose = (event) => {
      const wasConnected = this.status.isConnected;

      // Resetar flag de conexão
      this.isConnecting = false;

      // Log SEMPRE em dev para debug (mesmo se for fechamento limpo)
      if (import.meta.env.DEV) {
        logger.debug('🔌 WebSocket fechado:', {
          code: event.code,
          reason: event.reason || 'Sem razão fornecida',
          wasClean: event.wasClean,
          wasConnected,
          consecutiveFailures: this.consecutiveFailures,
          url: this.currentUrl,
        });

        // Mensagens específicas por código de erro
        if (event.code === 1008) {
          logger.error('❌ Código 1008: Token inválido ou ausente. Verifique autenticação.');
        } else if (event.code === 1006) {
          logger.warn('⚠️ Código 1006: Conexão anormalmente fechada. Pode ser problema de rede ou servidor.');
        } else if (event.code === 1000) {
          logger.debug('ℹ️ Código 1000: Fechamento normal.');
        }
      }

      // CORREÇÃO 1: Não reconectar se foi fechamento intencional do servidor
      // (código 1000 com razão "Nova conexão do mesmo usuário")
      if (event.code === 1000 && event.reason === "Nova conexão do mesmo usuário") {
        if (import.meta.env.DEV) {
          logger.debug('ℹ️ WebSocket: Conexão fechada - outra sessão ativa. Não reconectando.');
        }
        this.updateStatus({
          isConnected: false,
          lastError: 'Outra sessão ativa - conexão fechada pelo servidor',
        });
        this.stopPing();
        this.socket = null;
        // Resetar contadores pois não é uma falha
        this.consecutiveFailures = 0;
        return; // NÃO reconectar
      }

      // Não reconectar se token inválido (código 1008)
      if (event.code === 1008) {
        if (import.meta.env.DEV) {
          logger.error('❌ WebSocket: Token inválido. Não reconectando até que o token seja atualizado.');
        }
        this.updateStatus({
          isConnected: false,
          lastError: event.reason || 'Token inválido ou ausente',
        });
        this.stopPing();
        this.socket = null;
        this.consecutiveFailures = 0;
        // NÃO reconectar - o usuário precisa fazer login novamente
        return;
      }

      // Incrementar contador de falhas se não foi um fechamento limpo
      if (!event.wasClean) {
        this.consecutiveFailures++;
      } else {
        // Resetar se foi fechamento limpo (mas não o caso especial acima)
        this.consecutiveFailures = 0;
      }

      this.updateStatus({
        isConnected: false,
        lastError: event.wasClean
          ? undefined
          : event.reason || `Conexão fechada (código: ${event.code})`,
      });
      this.stopPing();
      this.socket = null;

      if (this.shouldStayConnected && (forceReconnect || wasConnected || this.listeners.size > 0)) {
        this.scheduleReconnect();
      }
    };

    this.socket.onerror = (event) => {
      // Log detalhado em desenvolvimento
      if (import.meta.env.DEV) {
        logger.error('❌ Erro no WebSocket:', {
          type: event.type,
          target: event.target,
          url: this.currentUrl,
          socketState: this.socket?.readyState,
        });
      }

      // Não fechar imediatamente - deixar o onclose lidar com isso
      // Isso evita o erro "closed before connection is established"
      this.updateStatus({
        lastError: 'Erro na conexão WebSocket',
      });
    };

    this.socket.onmessage = (event) => {
      this.clearPongTimeout();
      this.updateStatus({
        lastEventAt: Date.now(),
        lastError: undefined,
      });

      try {
        const payload = typeof event.data === 'string' ? event.data : '';
        if (!payload) {
          logger.warn('⚠️ WebSocket recebeu mensagem vazia');
          return;
        }

        const message = JSON.parse(payload) as OrderEventMessage;

        // Tratar mensagens de controle internas (ping/pong) e não propagar para os listeners do app
        if (message.type === 'ping') {
          // Responder com pong para o servidor
          if (this.socket && this.socket.readyState === WebSocket.OPEN) {
            try {
              this.socket.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            } catch (error) {
              // ignore
            }
          }
          return; // Aborta propagação
        }

        if (message.type === 'pong') {
          return; // Aborta propagação
        }

        // Log detalhado em desenvolvimento
        if (import.meta.env.DEV) {
          logger.debug('📨 WebSocket mensagem recebida:', {
            type: message.type,
            order_id: message.order_id,
            has_order: !!message.order,
            listeners_count: this.listeners.size,
          });
        }

        // Notificar todos os listeners
        let processedCount = 0;
        this.listeners.forEach((listener) => {
          try {
            listener(message);
            processedCount++;
          } catch (error) {
            logger.error('❌ Erro ao processar listener do WebSocket:', error);
          }
        });

        if (import.meta.env.DEV) {
          logger.debug(`✅ Mensagem processada por ${processedCount} listener(s)`);
        }
      } catch (error) {
        logger.error('❌ Erro ao decodificar mensagem do WebSocket:', error);
        this.updateStatus({
          lastError: 'Mensagem inválida recebida do WebSocket',
        });
      }
    };
  }

  private buildWebSocketUrl(): string | null {
    const apiBase = getApiUrl();
    if (!apiBase) {
      return null;
    }

    try {
      const url = new URL(apiBase);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.pathname = '/ws/orders';

      // Obter token de autenticação do store
      // Como estamos em uma classe, precisamos acessar o store de forma estática
      const authState = useAuthStore.getState();
      const token = authState.sessionToken;

      // Adicionar token como query parameter se disponível
      if (token) {
        url.searchParams.set('token', token);
      }

      url.hash = '';
      return url.toString();
    } catch (error) {
      logger.error('API base URL inválida para WebSocket:', apiBase, error);
      return null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldStayConnected || this.reconnectTimer) {
      return;
    }

    // Se o navegador está offline, aguardar evento 'online' sem desperdiçar tentativas
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.updateStatus({
        lastError: 'Sem conexão de rede. Aguardando voltar online...',
      });
      return;
    }

    this.updateStatus({
      reconnectAttempts: this.status.reconnectAttempts + 1,
    });

    let finalDelay = 2000;

    if (this.consecutiveFailures >= this.maxReconnectAttempts) {
      // Reconexão lenta permanente após o limite de tentativas rápidas (jitter de 45-60s)
      finalDelay = 45000 + Math.random() * 15000;
      this.updateStatus({
        lastError: `WebSocket instável após ${this.maxReconnectAttempts} tentativas. Tentando reconectar a cada 1min...`,
      });
    } else {
      // Exponential backoff
      const baseDelay = 1000; // 1 segundo base
      const maxDelay = 30000; // 30 segundos máximo
      const exponentialDelay = Math.min(
        baseDelay * Math.pow(2, this.consecutiveFailures - 1),
        maxDelay
      );
      finalDelay = Math.max(exponentialDelay, this.minReconnectInterval);
    }

    if (import.meta.env.DEV) {
      logger.debug(`🔄 WebSocket: Agendando reconexão em ${Math.round(finalDelay)}ms (falhas consecutivas: ${this.consecutiveFailures})`);
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.lastReconnectAttempt = Date.now();
      if (this.shouldStayConnected || this.listeners.size > 0) {
        this.ensureConnection();
      }
    }, finalDelay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendPingWithWatchdog(): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.socket.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
      this.clearPongTimeout();
      this.pongTimeoutTimer = setTimeout(() => {
        this.pongTimeoutTimer = null;
        if (this.shouldStayConnected && this.status.isConnected) {
          logger.warn('⚠️ WebSocket: Timeout aguardando pong (socket zumbi). Forçando reconexão...');
          this.forceDisconnectForReconnect();
        }
      }, this.pongTimeoutMs);
    } catch (error) {
      logger.warn('Falha ao enviar ping do WebSocket:', error);
      this.forceDisconnectForReconnect();
    }
  }

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        // Watchdog: se não recebermos nada do servidor por mais de 35s, consideramos a conexão morta
        const now = Date.now();
        if (this.status.lastEventAt && now - this.status.lastEventAt > 35000) {
          logger.warn('⚠️ WebSocket: Heartbeat timeout. Nenhuma mensagem recebida há mais de 35s. Forçando reconexão...');
          this.forceDisconnectForReconnect();
          return;
        }

        this.sendPingWithWatchdog();
      }
    }, 15000); // 15 segundos para Cloudflare
  }

  private stopPing(): void {
    this.clearPongTimeout();
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private teardownIfIdle(): void {
    if (this.listeners.size > 0) {
      return;
    }
    this.shouldStayConnected = false;
    this.disconnect();
  }

  private updateStatus(patch: Partial<OrdersSocketStatus>): void {
    this.status = {
      ...this.status,
      ...patch,
    };
    this.statusListeners.forEach((listener) => {
      try {
        listener(this.status);
      } catch (error) {
        logger.error('Erro ao notificar listener de status do WebSocket:', error);
      }
    });
  }

  /**
   * Envia uma mensagem via WebSocket para broadcast para outros clientes
   * @param message - Mensagem a ser enviada (será convertida para JSON)
   * @returns true se a mensagem foi enviada, false caso contrário
   */
  sendMessage(message: OrderEventMessage): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      if (import.meta.env.DEV) {
        logger.warn('⚠️ WebSocket não conectado, não foi possível enviar mensagem:', message);
      }
      return false;
    }

    try {
      this.socket.send(JSON.stringify(message));
      if (import.meta.env.DEV) {
        logger.debug('📤 Mensagem WebSocket enviada:', message);
      }
      return true;
    } catch (error) {
      logger.error('❌ Erro ao enviar mensagem WebSocket:', error);
      return false;
    }
  }

  /**
   * Notifica outros clientes sobre atualização de status de pedido
   * @param orderId - ID do pedido atualizado
   * @param order - Dados do pedido (opcional, para incluir na notificação)
   */
  broadcastOrderStatusUpdate(orderId: number, order?: unknown): void {
    // Obter user_id do store para incluir na mensagem
    const authState = useAuthStore.getState();
    const userId = authState.userId;

    const message: OrderEventMessage = {
      type: 'order_status_updated',
      order_id: orderId,
      order: order,
      user_id: userId,
      timestamp: Date.now(),
      broadcast: true, // Flag para indicar que é um broadcast do cliente
    };
    this.sendMessage(message);
  }

  /**
   * Notifica outros clientes sobre atualização de pedido
   * @param orderId - ID do pedido atualizado
   * @param order - Dados do pedido (opcional)
   */
  broadcastOrderUpdate(orderId: number, order?: unknown): void {
    // Obter user_id do store para incluir na mensagem
    const authState = useAuthStore.getState();
    const userId = authState.userId;

    const message: OrderEventMessage = {
      type: 'order_updated',
      order_id: orderId,
      order: order,
      user_id: userId,
      timestamp: Date.now(),
      broadcast: true,
    };
    this.sendMessage(message);
  }

  /**
   * Notifica outros clientes sobre criação de pedido
   * @param orderId - ID do pedido criado
   * @param order - Dados do pedido (opcional)
   */
  broadcastOrderCreated(orderId: number, order?: unknown): void {
    // Obter user_id do store para incluir na mensagem
    const authState = useAuthStore.getState();
    const userId = authState.userId;

    const message: OrderEventMessage = {
      type: 'order_created',
      order_id: orderId,
      order: order,
      user_id: userId, // Incluir user_id para o servidor redistribuir corretamente
      timestamp: Date.now(),
      broadcast: true,
    };

    if (import.meta.env.DEV) {
      logger.debug('📤 Enviando broadcast order_created:', {
        order_id: orderId,
        user_id: userId,
        has_order: !!order,
      });
    }

    this.sendMessage(message);
  }

  /**
   * Notifica outros clientes sobre exclusão de pedido
   * @param orderId - ID do pedido excluído
   */
  broadcastOrderDeleted(orderId: number): void {
    // Obter user_id do store para incluir na mensagem
    const authState = useAuthStore.getState();
    const userId = authState.userId;

    const message: OrderEventMessage = {
      type: 'order_deleted',
      order_id: orderId,
      user_id: userId,
      timestamp: Date.now(),
      broadcast: true,
    };
    this.sendMessage(message);
  }

  /**
   * Envia uma notificação de teste para todos os outros clientes para validar o tempo real
   */
  sendTestBroadcast(): void {
    const authState = useAuthStore.getState();
    const userId = authState.userId;

    const message: OrderEventMessage = {
      type: 'order_created',
      order_id: 0, // ID 0 indica teste
      order_numero: 'TESTE-BROADCAST',
      details: 'Isso é uma notificação de teste enviada de outro dispositivo.',
      user_id: userId,
      timestamp: Date.now(),
      broadcast: true,
    };

    if (import.meta.env.DEV) {
      logger.debug('📤 Enviando notificação de teste via broadcast');
    }

    this.sendMessage(message);
  }
}

export const ordersSocket = new OrdersWebSocketManager();
