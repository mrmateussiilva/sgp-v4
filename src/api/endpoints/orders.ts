import { apiClient } from '../client';
import {
    ApiPedido,
    OrderWithItems,
    PaginatedOrders,
    OrderStatus,
    CreateOrderRequest,
    UpdateOrderRequest,
    UpdateOrderMetadataRequest,
    UpdateOrderStatusRequest,
    UpdateOrderItemRequest,
    OrderFicha,
    DashboardSummary,
    OrderAuditLogEntry,
} from '../types';
import {
    mapPedidoFromApi,
    buildPedidoCreatePayload,
    buildPedidoUpdatePayload,
    buildMetadataPayload,
    buildStatusPayload,
    mapOrderToFicha,
    buildItemPayloadFromRequest,
} from '../mappers';
import { logger } from '../../utils/logger';
import { trackAction } from '../../services/telemetryService';
import { normalizeItemFieldsByTipo } from '../../utils/order-item-display';
import { ordersSocket } from '../../lib/realtimeOrders';
import { useAuthStore } from '../../store/authStore';
import { setAuthToken } from '../client';
import { toCurrencyString } from '../utils';
import {
    scheduleOrderEvent,
    cancelScheduledStageEvent,
    cancelAllScheduledOrderEvents,
} from '../../services/actionEngine';
import { reposicoesApi } from './reposicoes';
import { ProductionStageKey } from '../../types/actions';

// Cache constants
const ORDER_BY_ID_CACHE_TTL_MS = 2_000;
const DEFAULT_PAGE_SIZE = 20;

interface TimedCache<T> {
    data: T;
    timestamp: number;
}

const isCacheFresh = <T>(cache: TimedCache<T> | null, ttlMs: number): cache is TimedCache<T> => {
    if (!cache) {
        return false;
    }
    return Date.now() - cache.timestamp < ttlMs;
};

const createCacheEntry = <T>(data: T): TimedCache<T> => ({
    data,
    timestamp: Date.now(),
});

// Cache simples por ID com limite de tamanho (LRU básico)
const MAX_CACHE_SIZE = 100;
const ordersByIdCache: Map<number, TimedCache<OrderWithItems>> = new Map();

const setCacheWithLimit = (orderId: number, order: OrderWithItems): void => {
    // LRU básico: remove o mais antigo se exceder limite
    if (ordersByIdCache.size >= MAX_CACHE_SIZE) {
        const oldestKey = ordersByIdCache.keys().next().value;
        if (oldestKey !== undefined) {
            ordersByIdCache.delete(oldestKey);
        }
    }
    ordersByIdCache.set(orderId, createCacheEntry(order));
};

export const clearOrderCache = (orderId: number): void => {
    ordersByIdCache.delete(orderId);
    logger.debug(`[clearOrderCache] Cache invalidado para pedido ${orderId}`);
};

export const clearAllOrderCache = (): void => {
    ordersByIdCache.clear();
    logger.debug('[clearAllOrderCache] Todo cache de pedidos invalidado');
};

let lastAppliedToken: string | null = null;

const requireSessionToken = (): string => {
    const token = useAuthStore.getState().sessionToken;
    if (!token) {
        lastAppliedToken = null;
        throw new Error('Sessão expirada. Faça login novamente.');
    }
    if (token !== lastAppliedToken) {
        setAuthToken(token);
        lastAppliedToken = token;
    }
    return token;
};

// Status mapping for API
const STATUS_MAP: Record<OrderStatus, string> = {
    [OrderStatus.Pendente]: 'pendente',
    [OrderStatus.EmProcessamento]: 'em_producao',
    [OrderStatus.Concluido]: 'pronto',
    [OrderStatus.Cancelado]: 'cancelado',
};

export interface ExtraOrderQueryFilters {
    overdue?: boolean;
    vendedor?: string;
    designer?: string;
    cidade_cliente?: string;
    forma_envio?: string;
    etapas?: string[];
    updated_since?: string;
}

interface FetchOrdersParams {
    skip?: number;
    limit?: number;
    status?: string;
    cliente?: string;
    data_inicio?: string;
    data_fim?: string;
    tipo_producao?: string;
    is_pronto?: boolean;
    date_mode?: string;
    overdue?: boolean;
    vendedor?: string;
    designer?: string;
    cidade_cliente?: string;
    forma_envio?: string;
    etapas?: string[];
    updated_since?: string;
}

function serializeOrdersParams(params: Record<string, unknown>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null || value === '') continue;
        if (Array.isArray(value)) {
            for (const item of value) {
                if (item !== undefined && item !== null && item !== '') {
                    search.append(key, String(item));
                }
            }
        } else {
            search.append(key, String(value));
        }
    }
    return search.toString();
}

const inFlightRequests = new Map<string, Promise<PaginatedOrders>>();
const inFlightOrderById = new Map<number, Promise<OrderWithItems>>();

const fetchOrderByIdDeduped = (orderId: number): Promise<OrderWithItems> => {
    const existing = inFlightOrderById.get(orderId);
    if (existing) {
        logger.debug(`[getOrderById] Reaproveitando requisição em andamento para pedido ${orderId}`);
        return existing;
    }

    const promise = (async () => {
        try {
            const response = await apiClient.get<ApiPedido>(`/pedidos/${orderId}`);
            const mappedOrder = mapPedidoFromApi(response.data);
            setCacheWithLimit(orderId, mappedOrder);
            return mappedOrder;
        } finally {
            inFlightOrderById.delete(orderId);
        }
    })();

    inFlightOrderById.set(orderId, promise);
    return promise;
};

function extractOrdersArray(data: unknown): ApiPedido[] {
    if (!data) return [];
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            return [];
        }
    }
    if (Array.isArray(data)) {
        return data as ApiPedido[];
    }
    if (typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.pedidos)) return obj.pedidos as ApiPedido[];
        if (Array.isArray(obj.items)) return obj.items as ApiPedido[];
        if (Array.isArray(obj.orders)) return obj.orders as ApiPedido[];
        if (Array.isArray(obj.data)) return obj.data as ApiPedido[];
    }
    return [];
}

const fetchOrdersPaginated = async (
    page: number = 1,
    pageSize: number = DEFAULT_PAGE_SIZE,
    status?: OrderStatus,
    cliente?: string,
    data_inicio?: string,
    data_fim?: string,
    tipo_producao?: string,
    is_pronto?: boolean,
    date_mode?: string,
    extraFilters?: ExtraOrderQueryFilters
): Promise<PaginatedOrders> => {
    requireSessionToken();

    const safePageSize = Math.min(Math.max(1, Math.trunc(pageSize)), FULL_FETCH_PAGE_SIZE);
    const skip = (page - 1) * safePageSize;
    // Busca um item a mais para detectar próxima página sem jamais extrapolar FULL_FETCH_PAGE_SIZE (1000)
    const limit = Math.min(safePageSize + 1, FULL_FETCH_PAGE_SIZE);

    const params: FetchOrdersParams = { skip, limit };

    if (status) {
        params.status = STATUS_MAP[status] || status;
    }
    if (cliente) {
        params.cliente = cliente;
    }
    if (data_inicio) {
        params.data_inicio = data_inicio;
    }
    if (data_fim) {
        params.data_fim = data_fim;
    }
    if (tipo_producao) {
        params.tipo_producao = tipo_producao;
    }
    if (is_pronto !== undefined) {
        params.is_pronto = is_pronto;
    }
    if (date_mode) {
        params.date_mode = date_mode;
    }
    if (extraFilters?.overdue !== undefined) {
        params.overdue = extraFilters.overdue;
    }
    if (extraFilters?.vendedor) {
        params.vendedor = extraFilters.vendedor;
    }
    if (extraFilters?.designer) {
        params.designer = extraFilters.designer;
    }
    if (extraFilters?.cidade_cliente) {
        params.cidade_cliente = extraFilters.cidade_cliente;
    }
    if (extraFilters?.forma_envio) {
        params.forma_envio = extraFilters.forma_envio;
    }
    if (extraFilters?.etapas && extraFilters.etapas.length > 0) {
        params.etapas = extraFilters.etapas;
    }
    if (extraFilters?.updated_since) {
        params.updated_since = extraFilters.updated_since;
    }

    const cacheKey = JSON.stringify(params);
    const existing = inFlightRequests.get(cacheKey);
    if (existing) {
        logger.debug('[fetchOrdersPaginated] Reaproveitando requisição idêntica em andamento:', cacheKey);
        return existing;
    }

    const promise = (async () => {
        try {
            const response = await apiClient.get<unknown>('/pedidos/', {
                params,
                paramsSerializer: (p) => serializeOrdersParams(p as Record<string, unknown>),
            });
            const allData = extractOrdersArray(response.data).map(mapPedidoFromApi);

            // Verifica se há mais páginas (quando limit === safePageSize no teto de 1000, página cheia indica possível próxima)
            const hasNextPage =
                limit > safePageSize
                    ? allData.length > safePageSize
                    : allData.length >= safePageSize;
            const paginatedData = allData.slice(0, safePageSize);

            let total: number;
            let totalPages: number;

            const rawObj = (response.data && typeof response.data === 'object' && !Array.isArray(response.data)) ? (response.data as Record<string, unknown>) : null;
            if (rawObj && typeof rawObj.total === 'number') {
                total = rawObj.total;
                totalPages = Math.max(1, Math.ceil(total / safePageSize));
            } else if (!hasNextPage) {
                total = skip + paginatedData.length;
                totalPages = Math.max(1, Math.ceil(total / safePageSize));
            } else {
                total = skip + safePageSize + safePageSize;
                totalPages = Math.ceil(total / safePageSize);
            }

            return {
                orders: paginatedData,
                total,
                page,
                page_size: safePageSize,
                total_pages: totalPages,
            };
        } finally {
            inFlightRequests.delete(cacheKey);
        }
    })();

    inFlightRequests.set(cacheKey, promise);
    return promise;
};

const LIGHT_LIST_LIMIT = 500;
const FULL_FETCH_PAGE_SIZE = 1000;
const MAX_FULL_FETCH_PAGES = 25;

export interface GetOrdersFilters {
    status?: OrderStatus;
    cliente?: string;
    data_inicio?: string;
    data_fim?: string;
    date_mode?: string;
    tipo_producao?: string;
    is_pronto?: boolean;
}

export interface OrdersListFilters {
    page?: number;
    page_size?: number;
    status?: OrderStatus;
    cliente?: string;
    date_from?: string;
    date_to?: string;
    tipo_producao?: string;
}

export interface EnviosReportOptions {
    page?: number;
    pageSize?: number;
    status?: OrderStatus;
    cliente?: string;
}

// Exporting the API object
export interface SgeConsumoStatus {
    pedido_id: number;
    referencia?: string;
    status:
        | 'nao_enviado'
        | 'enviado'
        | 'duplicado'
        | 'erro_saldo'
        | 'erro_rede'
        | 'erro_validacao'
        | 'erro_config'
        | 'sem_mapeamento'
        | string;
    http_status?: number | null;
    codigo_erro?: string | null;
    mensagem?: string | null;
    pedido_cancelado?: boolean;
    alerta_estorno?: boolean;
    itens?: Array<{ produto_id: number; quantidade: string }>;
    movimentacao_ids?: number[];
    tentativas?: number;
    updated_at?: string | null;
}

export interface OmieNotaFiscalStatus {
    pedido_id: number;
    codigo_integracao?: string;
    omie_cliente_id?: number | null;
    omie_pedido_id?: number | null;
    omie_numero_pedido?: string | null;
    status: 'nao_emitida' | 'pedido_criado' | 'faturada' | 'erro_omie' | 'erro_rede' | 'erro_validacao' | string;
    numero_nf?: string | null;
    chave_nfe?: string | null;
    link_danfe?: string | null;
    link_xml?: string | null;
    mensagem?: string | null;
    updated_at?: string | null;
    omie_configured?: boolean;
}

export interface OmieProduto {
    codigo_produto: number;
    codigo: string;
    descricao: string;
    ncm: string;
    cfop: string;
    unidade: string;
}

export interface OmieProdutosResponse {
    omie_configured: boolean;
    offline: boolean;
    produtos: OmieProduto[];
    erro?: string;
}

export interface OmieNotaFiscalPreview {
    nf: OmieNotaFiscalStatus;
    pedido_numero: string;
    cliente_fiscal: {
        cliente_id?: number | null;
        nome: string;
        cpf_cnpj?: string | null;
        email?: string | null;
        cep?: string | null;
        cidade?: string | null;
        estado?: string | null;
        endereco?: string | null;
        numero?: string | null;
        bairro?: string | null;
        inscricao_estadual?: string | null;
        telefone?: string | null;
    };
    itens: Array<{
        descricao: string;
        quantidade: number;
        valor_unitario: number;
        ncm: string;
        cfop: string;
        dados_adicionais_item?: string;
        tipo_producao?: string | null;
        codigo_produto?: number | null;
    }>;
    valor_frete: number;
    transporte?: {
        codigo_transportadora?: number | null;
        modalidade: string;
        quantidade_volumes: number;
        especie_volumes: string;
        peso_bruto?: number;
        peso_liquido?: number;
        forma_envio_pedido?: string;
    };
    dados_adicionais_nf: string;
    numero_pedido_cliente?: string;
    auto_faturar_default: boolean;
    campos_faltantes: string[];
}

export interface OmieEmitirNfPayload {
    faturar?: boolean;
    cliente_fiscal?: OmieNotaFiscalPreview['cliente_fiscal'];
    itens?: OmieNotaFiscalPreview['itens'];
    valor_frete?: number;
    transporte?: OmieNotaFiscalPreview['transporte'];
    dados_adicionais_nf?: string;
    numero_pedido_cliente?: string;
}

export const ordersApi = {
    getOrders: async (filters?: GetOrdersFilters): Promise<OrderWithItems[]> => {
        requireSessionToken();
        const allOrders: OrderWithItems[] = [];

        for (let pageIndex = 0; pageIndex < MAX_FULL_FETCH_PAGES; pageIndex++) {
            const params: FetchOrdersParams = {
                skip: pageIndex * FULL_FETCH_PAGE_SIZE,
                limit: FULL_FETCH_PAGE_SIZE,
            };

            if (filters?.status) {
                params.status = STATUS_MAP[filters.status] || filters.status;
            }
            if (filters?.cliente) {
                params.cliente = filters.cliente;
            }
            if (filters?.data_inicio) {
                params.data_inicio = filters.data_inicio;
            }
            if (filters?.data_fim) {
                params.data_fim = filters.data_fim;
            }
            if (filters?.date_mode) {
                params.date_mode = filters.date_mode;
            }
            if (filters?.tipo_producao) {
                params.tipo_producao = filters.tipo_producao;
            }
            if (filters?.is_pronto !== undefined) {
                params.is_pronto = filters.is_pronto;
            }

            const response = await apiClient.get<unknown>('/pedidos/', { params });
            const chunk = extractOrdersArray(response.data).map(mapPedidoFromApi);
            allOrders.push(...chunk);

            if (chunk.length < FULL_FETCH_PAGE_SIZE) {
                break;
            }
        }

        return allOrders;
    },

    /**
     * Busca incremental de pedidos alterados desde `updatedSince` (ISO 8601 UTC),
     * usada na reconciliação pós-reconexão do WebSocket.
     */
    getOrdersUpdatedSince: async (
        updatedSince: string,
        limit: number = 200
    ): Promise<OrderWithItems[]> => {
        requireSessionToken();
        const trimmed = updatedSince.trim();
        if (!trimmed) {
            return [];
        }
        const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), FULL_FETCH_PAGE_SIZE);
        const params: FetchOrdersParams = {
            skip: 0,
            limit: safeLimit,
            updated_since: trimmed,
        };
        const response = await apiClient.get<unknown>('/pedidos/', {
            params,
            paramsSerializer: (p) => serializeOrdersParams(p as Record<string, unknown>),
        });
        const orders = extractOrdersArray(response.data).map(mapPedidoFromApi);
        for (const order of orders) {
            setCacheWithLimit(order.id, order);
        }
        return orders;
    },

    getOrdersPaginated: async (
        page: number = 1,
        pageSize: number = DEFAULT_PAGE_SIZE,
        status?: OrderStatus,
        cliente?: string,
        data_inicio?: string,
        data_fim?: string,
        tipo_producao?: string,
        is_pronto?: boolean,
        date_mode?: string,
        extraFilters?: ExtraOrderQueryFilters
    ): Promise<PaginatedOrders> => {
        return await fetchOrdersPaginated(
            page,
            pageSize,
            status,
            cliente,
            data_inicio,
            data_fim,
            tipo_producao,
            is_pronto,
            date_mode,
            extraFilters
        );
    },

    /** Até 500 pedidos pendentes (is_pronto = false), sem paginação para o chamador. */
    getPendingOrdersLight: async (): Promise<OrderWithItems[]> => {
        const paginated = await ordersApi.getOrdersPaginated(
            1, LIGHT_LIST_LIMIT, undefined, undefined, undefined, undefined, undefined, false
        );
        return paginated.orders;
    },

    /** Até 500 pedidos prontos (is_pronto = true), sem paginação para o chamador. */
    getReadyOrdersLight: async (): Promise<OrderWithItems[]> => {
        const paginated = await ordersApi.getOrdersPaginated(
            1, LIGHT_LIST_LIMIT, undefined, undefined, undefined, undefined, undefined, true
        );
        return paginated.orders;
    },

    getPendingOrdersPaginated: async (page?: number, pageSize?: number): Promise<PaginatedOrders> =>
        ordersApi.getOrdersPaginated(page, pageSize, OrderStatus.Pendente),

    getReadyOrdersPaginated: async (
        page?: number,
        pageSize?: number,
        status?: OrderStatus,
        cliente?: string,
        date_from?: string,
        date_to?: string,
        tipo_producao?: string
    ): Promise<PaginatedOrders> =>
        ordersApi.getOrdersPaginated(page, pageSize, status, cliente, date_from, date_to, tipo_producao, true),

    /** Versão com objeto de filtros de `getOrdersPaginated`. */
    getOrdersWithFilters: async (filters: OrdersListFilters): Promise<PaginatedOrders> =>
        ordersApi.getOrdersPaginated(
            filters.page,
            filters.page_size,
            filters.status,
            filters.cliente,
            filters.date_from,
            filters.date_to,
            filters.tipo_producao
        ),

    /** Pedidos de um intervalo de datas para o relatório de envios. */
    getRelatorioEnviosPedidos: async (
        start: string,
        end?: string,
        options?: EnviosReportOptions
    ): Promise<OrderWithItems[]> => {
        const paginated = await ordersApi.getOrdersPaginated(
            options?.page, options?.pageSize, options?.status, options?.cliente, start, end
        );
        return paginated.orders;
    },

    deleteAllOrders: async (): Promise<boolean> => {
        await apiClient.delete('/pedidos/all');
        return true;
    },

    resetOrderIds: async (): Promise<boolean> => {
        await apiClient.post('/pedidos/reset-ids');
        return true;
    },

    getOrderById: async (orderId: number): Promise<OrderWithItems> => {
        requireSessionToken();

        const cached = ordersByIdCache.get(orderId);
        if (cached && isCacheFresh(cached, ORDER_BY_ID_CACHE_TTL_MS)) {
            logger.debug(`[getOrderById] Cache hit para pedido ${orderId}`);
            return cached.data;
        }

        return fetchOrderByIdDeduped(orderId);
    },
    getOrderByIdFresh: async (orderId: number): Promise<OrderWithItems> => {
        requireSessionToken();
        return fetchOrderByIdDeduped(orderId);
    },

    getOrdersByDeliveryDateRange: async (
        startDate: string,
        endDate?: string
    ): Promise<OrderWithItems[]> => {
        requireSessionToken();

        const params: FetchOrdersParams = {
            data_inicio: startDate,
            data_fim: endDate || startDate,
            limit: 1000, // Limite razoável para relatórios
        };

        const response = await apiClient.get<unknown>('/pedidos/', { params });
        return extractOrdersArray(response.data).map(mapPedidoFromApi);
    },

    createOrder: async (request: CreateOrderRequest): Promise<OrderWithItems> => {
        requireSessionToken();
        const payload = buildPedidoCreatePayload(request);

        // Log detalhado para diagnóstico de erro 422 (apenas em DEV para evitar JSON.stringify síncrono em produção)
        if (import.meta.env.DEV) {
            logger.debug('[api.createOrder] Payload completo:', JSON.stringify(payload, null, 2));
            logger.debug('[api.createOrder] Request original:', JSON.stringify(request, null, 2));
        }

        const response = await apiClient.post<ApiPedido>('/pedidos/', payload);
        const order = mapPedidoFromApi(response.data);

        clearOrderCache(order.id);
        setCacheWithLimit(order.id, order);
        inFlightRequests.clear();

        scheduleOrderEvent({
            trigger: 'order_created',
            order,
        });
        trackAction('pedido_criar', 'order', {
            order_id: order.id,
            items_count: order.items?.length ?? 0,
        }, true);

        return order;
    },

    updateOrder: async (request: UpdateOrderRequest): Promise<OrderWithItems> => {
        requireSessionToken();
        const payload = buildPedidoUpdatePayload(request);

        // Log detalhado para diagnóstico de erro 422 (apenas em DEV para evitar JSON.stringify síncrono em produção)
        if (import.meta.env.DEV) {
            logger.debug('[api.updateOrder] Payload completo:', JSON.stringify(payload, null, 2));
            logger.debug('[api.updateOrder] Request original:', JSON.stringify(request, null, 2));
        }

        const response = await apiClient.patch<ApiPedido>(`/pedidos/${request.id}`, payload);
        const order = mapPedidoFromApi(response.data);

        clearOrderCache(order.id);
        setCacheWithLimit(order.id, order);
        inFlightRequests.clear();

        scheduleOrderEvent({
            trigger: 'order_updated',
            order,
        });
        trackAction('pedido_editar', 'order', {
            order_id: order.id,
        }, true);

        return order;
    },

    updateOrderMetadata: async (request: UpdateOrderMetadataRequest): Promise<OrderWithItems> => {
        requireSessionToken();
        const payload = buildMetadataPayload(request);
        const response = await apiClient.patch<ApiPedido>(`/pedidos/${request.id}`, payload);
        const order = mapPedidoFromApi(response.data);

        clearOrderCache(order.id);
        setCacheWithLimit(order.id, order);
        inFlightRequests.clear();

        return order;
    },

    updateOrderStatus: async (request: UpdateOrderStatusRequest): Promise<OrderWithItems> => {
        requireSessionToken();
        const payload = buildStatusPayload(request);
        const isFinanceiroUpdate = request._isFinanceiroUpdate === true;
        if (!isFinanceiroUpdate) {
            delete payload.financeiro;
            delete payload.financeiro_aprovado;
            delete payload.status_financeiro;
            delete payload.financeiroStatus;
        }

        const response = await apiClient.patch<ApiPedido>(`/pedidos/${request.id}`, payload);
        const updatedOrder = mapPedidoFromApi(response.data);

        clearOrderCache(updatedOrder.id);
        setCacheWithLimit(updatedOrder.id, updatedOrder);
        inFlightRequests.clear();

        const stageKeys: ProductionStageKey[] = [
            'financeiro',
            'conferencia',
            'sublimacao',
            'costura',
            'expedicao',
            'pronto',
        ];

        let changedStages: ProductionStageKey[] = [];
        if (request._changedStage !== undefined) {
            // Quando vem do clique de uma etapa específica na tabela/modal, dispara APENAS se foi marcada (true)
            if (request._changedValue === true) {
                const clickedStage = request._changedStage as ProductionStageKey;
                if (stageKeys.includes(clickedStage)) {
                    changedStages.push(clickedStage);
                }
                if (clickedStage !== 'pronto' && request.pronto === true) {
                    changedStages.push('pronto');
                }
            } else if (request._changedValue === false) {
                // Se desmarcou a etapa antes do delay de 6s terminar, cancela o timer pendente imediatamente
                cancelScheduledStageEvent(updatedOrder.id, request._changedStage);
                if (request.pronto === false) {
                    cancelScheduledStageEvent(updatedOrder.id, 'pronto');
                }
            }
        } else {
            changedStages = stageKeys.filter((k) => request[k] === true);
        }

        if (changedStages.length > 0) {
            scheduleOrderEvent({
                trigger: 'stage_changed',
                order: updatedOrder,
                changedStages,
            });
        } else if (request._changedStage === undefined && request.status !== undefined) {
            scheduleOrderEvent({
                trigger: 'status_changed',
                order: updatedOrder,
            });
        }

        return updatedOrder;
    },


    deleteOrder: async (orderId: number): Promise<boolean> => {
        requireSessionToken();
        cancelAllScheduledOrderEvents(orderId);
        await apiClient.delete(`/pedidos/${orderId}`);

        clearOrderCache(orderId);
        inFlightRequests.clear();

        try {
            ordersSocket.broadcastOrderDeleted(orderId);
        } catch (error) {
            logger.warn('[api.deleteOrder] Erro ao enviar broadcast WebSocket:', error);
        }
        trackAction('pedido_excluir', 'order', { order_id: orderId }, true);

        return true;
    },

    getOrderFicha: async (orderId: number): Promise<OrderFicha> => {
        const order = await ordersApi.getOrderById(orderId);
        return mapOrderToFicha(order);
    },

    updateOrderItem: async (itemId: number, data: Partial<UpdateOrderItemRequest> & { pedido_id?: number }): Promise<boolean> => {
        requireSessionToken();
        const payload = buildItemPayloadFromRequest(data);
        if (data?.pedido_id != null) {
            payload.pedido_id = data.pedido_id;
        }
        await apiClient.patch(`/pedidos/pedido-itens/${itemId}`, payload);
        return true;
    },

    /**
     * Duplica um pedido existente, criando uma cópia com novo número
     */
    duplicateOrder: async (
        orderId: number,
        options?: {
            resetStatus?: boolean;
            newDataEntrada?: string;
            data_entrada?: string;
            data_entrega?: string;
        }
    ): Promise<OrderWithItems> => {
        requireSessionToken();

        // Busca o pedido original
        const original = await ordersApi.getOrderById(orderId);

        // Prepara os itens para o novo pedido (remove IDs)
        const newItems = original.items.map((item) => ({
            item_name: item.item_name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            tipo_producao: item.tipo_producao,
            descricao: item.descricao,
            largura: item.largura,
            altura: item.altura,
            metro_quadrado: item.metro_quadrado,
            vendedor: item.vendedor,
            designer: item.designer,
            tecido: item.tecido,
            overloque: item.overloque,
            elastico: item.elastico,
            tipo_acabamento: item.tipo_acabamento,
            quantidade_ilhos: item.quantidade_ilhos,
            espaco_ilhos: item.espaco_ilhos,
            valor_ilhos: item.valor_ilhos,
            quantidade_cordinha: item.quantidade_cordinha,
            espaco_cordinha: item.espaco_cordinha,
            valor_cordinha: item.valor_cordinha,
            observacao: item.observacao,
            imagem: item.imagem,
            legenda_imagem: item.legenda_imagem,
            quantidade_paineis: item.quantidade_paineis,
            valor_painel: item.valor_painel,
            valores_adicionais: item.valores_adicionais,
            valor_unitario: item.valor_unitario,
            emenda: item.emenda,
            emenda_qtd: item.emenda_qtd,
            terceirizado: item.terceirizado,
            acabamento_lona: item.acabamento_lona,
            valor_lona: item.valor_lona,
            quantidade_lona: item.quantidade_lona,
            outros_valores_lona: item.outros_valores_lona,
            tipo_adesivo: item.tipo_adesivo,
            valor_adesivo: item.valor_adesivo,
            quantidade_adesivo: item.quantidade_adesivo,
            outros_valores_adesivo: item.outros_valores_adesivo,
            ziper: item.ziper,
            cordinha_extra: item.cordinha_extra,
            alcinha: item.alcinha,
            toalha_pronta: item.toalha_pronta,
            acabamento_totem: item.acabamento_totem,
            acabamento_totem_outro: item.acabamento_totem_outro,
            valor_totem: item.valor_totem,
            quantidade_totem: item.quantidade_totem,
            outros_valores_totem: item.outros_valores_totem,
            composicao_tecidos: item.composicao_tecidos,
            rip_maquina: item.rip_maquina,
            data_impressao: undefined,
            perfil_cor: item.perfil_cor,
            tecido_fornecedor: item.tecido_fornecedor,
        }));

        newItems.forEach((item) => normalizeItemFieldsByTipo(item as Record<string, unknown>, item.tipo_producao ?? ''));

        // Cria o novo pedido
        const createRequest: CreateOrderRequest = {
            cliente: original.cliente || original.customer_name,
            cidade_cliente: original.cidade_cliente || original.address,
            estado_cliente: original.estado_cliente,
            telefone_cliente: original.telefone_cliente,
            data_entrada: options?.data_entrada || options?.newDataEntrada || new Date().toISOString().split('T')[0],
            data_entrega: options?.data_entrega || original.data_entrega,
            forma_envio: original.forma_envio,
            forma_pagamento_id: original.forma_pagamento_id,
            prioridade: original.prioridade,
            observacao: original.observacao ? `[Cópia do pedido #${original.numero || original.id}] ${original.observacao}` : `Cópia do pedido #${original.numero || original.id}`,
            status: options?.resetStatus ? OrderStatus.Pendente : original.status,
            valor_frete: typeof original.valor_frete === 'string' ? parseFloat(original.valor_frete) : original.valor_frete,
            items: newItems,
        };

        const newOrder = await ordersApi.createOrder(createRequest);
        logger.info(`[duplicateOrder] Pedido ${orderId} duplicado como ${newOrder.id}`);

        return newOrder;
    },

    /**
     * Cria uma ficha de reposição baseada em um pedido existente
     * Reseta o status para Pendente e usa a data atual como data de entrada
     */
    createReplacementOrder: async (
        orderId: number,
        options?: {
            data_entrega?: string;
            zeroValues?: boolean;
            motivo?: string;
            selectedItemIndices?: number[];
            selectedItemIds?: number[];
        }
    ): Promise<OrderWithItems> => {
        requireSessionToken();

        // Busca o pedido original
        const original = await ordersApi.getOrderById(orderId);
        const trimmedMotivo = (options?.motivo || '').trim()
            || (options?.zeroValues ? 'Reposição cortesia (valores zerados)' : 'Reposição com valores originais');

        let sourceItems = original.items;
        if (Array.isArray(options?.selectedItemIds) && options.selectedItemIds.length > 0) {
            const idSet = new Set(options.selectedItemIds);
            const filtered = original.items.filter((it) => idSet.has(it.id));
            if (filtered.length > 0) {
                sourceItems = filtered;
            }
        } else if (Array.isArray(options?.selectedItemIndices) && options.selectedItemIndices.length > 0) {
            const idxSet = new Set(options.selectedItemIndices);
            const filtered = original.items.filter((_, idx) => idxSet.has(idx));
            if (filtered.length > 0) {
                sourceItems = filtered;
            }
        }

        // Prepara os itens para o novo pedido (remove IDs e limpa data_impressao antiga)
        const newItems = sourceItems.map((item) => ({
            item_name: item.item_name,
            quantity: item.quantity,
            unit_price: options?.zeroValues ? 0 : item.unit_price,
            tipo_producao: item.tipo_producao,
            descricao: item.descricao,
            largura: item.largura,
            altura: item.altura,
            metro_quadrado: item.metro_quadrado,
            vendedor: item.vendedor,
            designer: item.designer,
            tecido: item.tecido,
            overloque: item.overloque,
            elastico: item.elastico,
            tipo_acabamento: item.tipo_acabamento,
            quantidade_ilhos: item.quantidade_ilhos,
            espaco_ilhos: item.espaco_ilhos,
            valor_ilhos: options?.zeroValues ? '0.00' : item.valor_ilhos,
            quantidade_cordinha: item.quantidade_cordinha,
            espaco_cordinha: item.espaco_cordinha,
            valor_cordinha: options?.zeroValues ? '0.00' : item.valor_cordinha,
            observacao: item.observacao,
            imagem: item.imagem,
            legenda_imagem: item.legenda_imagem,
            quantidade_paineis: item.quantidade_paineis,
            valor_painel: options?.zeroValues ? '0.00' : item.valor_painel,
            valores_adicionais: options?.zeroValues ? '0.00' : item.valores_adicionais,
            valor_unitario: options?.zeroValues ? '0.00' : item.valor_unitario,
            emenda: item.emenda,
            emenda_qtd: item.emenda_qtd,
            terceirizado: item.terceirizado,
            acabamento_lona: item.acabamento_lona,
            valor_lona: options?.zeroValues ? '0.00' : item.valor_lona,
            quantidade_lona: item.quantidade_lona,
            outros_valores_lona: options?.zeroValues ? '0.00' : item.outros_valores_lona,
            tipo_adesivo: item.tipo_adesivo,
            valor_adesivo: options?.zeroValues ? '0.00' : item.valor_adesivo,
            quantidade_adesivo: item.quantidade_adesivo,
            outros_valores_adesivo: options?.zeroValues ? '0.00' : item.outros_valores_adesivo,
            ziper: item.ziper,
            cordinha_extra: item.cordinha_extra,
            alcinha: item.alcinha,
            toalha_pronta: item.toalha_pronta,
            acabamento_totem: item.acabamento_totem,
            acabamento_totem_outro: item.acabamento_totem_outro,
            valor_totem: options?.zeroValues ? '0.00' : item.valor_totem,
            quantidade_totem: item.quantidade_totem,
            outros_valores_totem: options?.zeroValues ? '0.00' : item.outros_valores_totem,
            composicao_tecidos: item.composicao_tecidos,
            rip_maquina: item.rip_maquina,
            data_impressao: undefined,
            perfil_cor: item.perfil_cor,
            tecido_fornecedor: item.tecido_fornecedor,
        }));

        // Cria o novo pedido de reposição
        const createRequest: CreateOrderRequest = {
            cliente: original.cliente || original.customer_name,
            cidade_cliente: original.cidade_cliente || original.address,
            estado_cliente: original.estado_cliente,
            telefone_cliente: original.telefone_cliente,
            data_entrada: new Date().toISOString().split('T')[0], // Data atual
            data_entrega: options?.data_entrega || original.data_entrega,
            forma_envio: original.forma_envio,
            forma_pagamento_id: original.forma_pagamento_id,
            prioridade: original.prioridade,
            observacao: `[REPOSIÇÃO${options?.zeroValues ? ' CORTESIA' : ''}] Baseado no pedido #${original.numero || original.id} | Motivo: ${trimmedMotivo}${original.observacao ? ' - ' + original.observacao : ''}`,
            status: OrderStatus.Pendente, // Sempre resetado para Pendente
            valor_frete: options?.zeroValues ? 0 : (typeof original.valor_frete === 'string' ? parseFloat(original.valor_frete) : original.valor_frete),
            items: newItems,
        };

        const newOrder = await ordersApi.createOrder(createRequest);
        logger.info(`[createReplacementOrder] Ficha de reposição criada para pedido ${orderId} como ${newOrder.id}`);

        // Registra o vínculo oficial em /reposicoes (idempotente por replacement_order_id)
        try {
            const deliveryDate = (createRequest.data_entrega || '').slice(0, 10) || null;
            await reposicoesApi.createReposicao({
                order_id: orderId,
                replacement_order_id: newOrder.id,
                zero_values: Boolean(options?.zeroValues),
                motivo: trimmedMotivo,
                prioridade: original.prioridade === 'ALTA' ? 'ALTA' : 'NORMAL',
                data_entrega_prevista: deliveryDate,
                observacao: createRequest.observacao,
            });
        } catch (linkError) {
            logger.warn(
                `[createReplacementOrder] Ficha #${newOrder.id} criada, mas falhou ao registrar vínculo em /reposicoes:`,
                linkError
            );
        }

        return newOrder;
    },

    getTotalOrdersCount: async (filters: {
        status?: OrderStatus;
        cliente?: string;
        data_inicio?: string;
        data_fim?: string;
        date_mode?: string;
        is_pronto?: boolean;
    } = {}): Promise<number> => {
        requireSessionToken();
        const response = await apiClient.get<{ total: number }>('/pedidos/total', { params: filters });
        return response.data?.total ?? 0;
    },

    getDashboardSummary: async (): Promise<DashboardSummary> => {
        requireSessionToken();
        const response = await apiClient.get<DashboardSummary>('/pedidos/summary');
        return response.data;
    },

    getOrderHistory: async (orderId: number): Promise<OrderAuditLogEntry[]> => {
        requireSessionToken();
        const response = await apiClient.get<OrderAuditLogEntry[]>(`/pedidos/${orderId}/historico`);
        return Array.isArray(response.data) ? response.data : [];
    },

    getSgeConsumoStatus: async (orderId: number): Promise<SgeConsumoStatus> => {
        requireSessionToken();
        const response = await apiClient.get<SgeConsumoStatus>(`/pedidos/${orderId}/sge-consumo`);
        return response.data;
    },

    resendSgeConsumo: async (orderId: number): Promise<SgeConsumoStatus> => {
        requireSessionToken();
        const response = await apiClient.post<SgeConsumoStatus>(`/pedidos/${orderId}/sge-consumo`);
        return response.data;
    },

    getOmieNfStatus: async (orderId: number): Promise<OmieNotaFiscalStatus> => {
        requireSessionToken();
        const response = await apiClient.get<OmieNotaFiscalStatus>(`/pedidos/${orderId}/omie-nf`);
        return response.data;
    },

    getOmieNfPreview: async (orderId: number): Promise<OmieNotaFiscalPreview> => {
        requireSessionToken();
        const response = await apiClient.get<OmieNotaFiscalPreview>(`/pedidos/${orderId}/omie-nf/preview`);
        return response.data;
    },

    getOmieNfDanfePdf: async (orderId: number): Promise<Blob> => {
        requireSessionToken();
        const response = await apiClient.get<Blob>(`/pedidos/${orderId}/omie-nf/danfe`, {
            responseType: 'blob',
            timeout: 30000,
        });
        return response.data;
    },

    getOmieNfPermissoes: async (): Promise<{ allowed_setores: string[]; can_emitir_nf: boolean }> => {
        requireSessionToken();
        const response = await apiClient.get<{ allowed_setores: string[]; can_emitir_nf: boolean }>('/pedidos/omie/permissoes');
        return response.data;
    },

    updateOmieNfPermissoes: async (allowed_setores: string[]): Promise<{ allowed_setores: string[] }> => {
        requireSessionToken();
        const response = await apiClient.patch<{ allowed_setores: string[] }>('/pedidos/omie/permissoes', {
            allowed_setores,
        });
        return response.data;
    },

    getOmieProdutos: async (): Promise<OmieProdutosResponse> => {
        requireSessionToken();
        const response = await apiClient.get<OmieProdutosResponse>('/pedidos/omie/produtos');
        return response.data;
    },

    emitirOmieNf: async (
        orderId: number,
        payloadOrFaturar?: boolean | OmieEmitirNfPayload
    ): Promise<OmieNotaFiscalStatus> => {
        requireSessionToken();
        const body =
            typeof payloadOrFaturar === 'boolean'
                ? { faturar: payloadOrFaturar }
                : payloadOrFaturar;
        const response = await apiClient.post<OmieNotaFiscalStatus>(
            `/pedidos/${orderId}/omie-nf`,
            body
        );
        return response.data;
    },

    consultarOmieNf: async (orderId: number): Promise<OmieNotaFiscalStatus> => {
        requireSessionToken();
        const response = await apiClient.post<OmieNotaFiscalStatus>(`/pedidos/${orderId}/omie-nf/consultar`);
        return response.data;
    },

    batchUpdateStatus: async (
        orderIds: number[],
        status: OrderStatus,
        options?: { expedicao?: boolean }
    ): Promise<{ count: number; status: string }> => {
        requireSessionToken();
        const apiStatus = STATUS_MAP[status] || status;
        const payload: Record<string, unknown> = {
            id_pedidos: orderIds,
            status: apiStatus,
        };
        if (typeof options?.expedicao === 'boolean') {
            payload.expedicao = options.expedicao;
        }
        const response = await apiClient.post<{ count: number; status: string }>('/pedidos/batch-status', payload);

        // Invalida cache para todos os pedidos afetados
        orderIds.forEach(id => clearOrderCache(id));

        return response.data;
    },

    /**
     * Desfaz a expedição de vários pedidos. O servidor restaura etapas, 'pronto' e status
     * que existiam antes de expedir (estado guardado em pedidos.pre_expedicao).
     */
    batchUndoExpedition: async (orderIds: number[]): Promise<{ count: number }> => {
        requireSessionToken();
        const response = await apiClient.post<{ count: number }>('/pedidos/batch-desfazer-expedicao', {
            id_pedidos: orderIds,
        });
        orderIds.forEach(id => clearOrderCache(id));
        return response.data;
    },

    // ─── Rascunhos ────────────────────────────────────────────────────────────

    /**
     * Salva o formulário atual como rascunho (sem validações obrigatórias).
     * O rascunho fica armazenado no banco mas fora do fluxo de produção.
     */
    salvarRascunho: async (request: Partial<CreateOrderRequest>): Promise<OrderWithItems> => {
        requireSessionToken();

        const payload = {
            cliente: request.cliente || '',
            cidade_cliente: request.cidade_cliente || '',
            estado_cliente: request.estado_cliente || '',
            telefone_cliente: request.telefone_cliente || '',
            data_entrada: request.data_entrada || new Date().toISOString().split('T')[0],
            data_entrega: request.data_entrega || null,
            forma_envio: request.forma_envio || '',
            prioridade: request.prioridade || 'NORMAL',
            observacao: request.observacao || '',
            status: 'pendente',
            valor_frete: request.valor_frete ?? 0,
            items: request.items ?? [],
            rascunho: true,
        };

        logger.debug('[api.salvarRascunho] Payload:', payload);
        // Endpoint dedicado para rascunho — sem ambiguidade de validação
        const response = await apiClient.post<ApiPedido>('/pedidos/rascunho', payload);
        const order = mapPedidoFromApi(response.data);
        return order;
    },


    /**
     * Atualiza um rascunho existente sem validações obrigatórias.
     */
    atualizarRascunho: async (id: number, request: Partial<CreateOrderRequest>): Promise<OrderWithItems> => {
        requireSessionToken();

        const payload: Record<string, unknown> = {
            rascunho: true,
        };

        if (request.cliente !== undefined) payload.cliente = request.cliente;
        if (request.cidade_cliente !== undefined) payload.cidade_cliente = request.cidade_cliente;
        if (request.estado_cliente !== undefined) payload.estado_cliente = request.estado_cliente;
        if (request.telefone_cliente !== undefined) payload.telefone_cliente = request.telefone_cliente;
        if (request.data_entrada !== undefined) payload.data_entrada = request.data_entrada;
        if (request.data_entrega !== undefined) payload.data_entrega = request.data_entrega;
        if (request.forma_envio !== undefined) payload.forma_envio = request.forma_envio;
        if (request.forma_pagamento_id !== undefined) payload.forma_pagamento_id = request.forma_pagamento_id;
        if (request.prioridade !== undefined) payload.prioridade = request.prioridade;
        if (request.observacao !== undefined) payload.observacao = request.observacao;
        if (request.valor_frete !== undefined) payload.valor_frete = toCurrencyString(request.valor_frete);
        if (request.items !== undefined) payload.items = request.items;

        const response = await apiClient.patch<ApiPedido>(`/pedidos/${id}`, payload);
        const order = mapPedidoFromApi(response.data);
        clearOrderCache(id);
        setCacheWithLimit(id, order);
        inFlightRequests.clear();
        return order;
    },

    /**
     * Lista todos os rascunhos salvos.
     */
    listarRascunhos: async (): Promise<OrderWithItems[]> => {
        requireSessionToken();
        const response = await apiClient.get<unknown>('/pedidos/rascunhos');
        return extractOrdersArray(response.data).map(mapPedidoFromApi);
    },

    promoverRascunho: async (id: number): Promise<OrderWithItems> => {
        requireSessionToken();
        const response = await apiClient.post<ApiPedido>(`/pedidos/${id}/promover`);
        const order = mapPedidoFromApi(response.data);
        clearOrderCache(id);
        setCacheWithLimit(id, order);
        inFlightRequests.clear();

        scheduleOrderEvent({
            trigger: 'order_created',
            order,
        });
        trackAction('pedido_criar', 'order', {
            order_id: order.id,
            items_count: order.items?.length ?? 0,
        }, true);

        return order;
    },
};

