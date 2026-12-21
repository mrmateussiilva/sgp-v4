import { apiClient } from '../client';
import {
    MaterialApi,
    MaterialEntity,
    MaterialPayload,
    MaterialStockSummary,
    DesignerApi,
    DesignerEntity,
    DesignerPayload,
    VendedorApi,
    VendedorEntity,
    VendedorPayload,
    FormaEnvioApi,
    FormaEnvioEntity,
    FormaEnvioPayload,
    FormaPagamentoApi,
    FormaPagamentoEntity,
    FormaPagamentoPayload,
    UserApi,
    UserEntity,
    UserCreatePayload,
    UserUpdatePayload,
    TipoProducaoApi,
    TipoProducaoEntity,
    TipoProducaoPayload,
    FichaTemplatesConfig,
    RelatorioTemplatesConfig,
    ReportRequestPayload,
    ReportResponse,
    MaterialStatsResponse,
    MaterialEvolutionResponse,
} from '../types';
import {
    mapMaterialFromApi,
    buildMaterialCreatePayload,
    buildMaterialUpdatePayload,
    mapDesignerFromApi,
    buildDesignerCreatePayload,
    buildDesignerUpdatePayload,
    mapVendedorFromApi,
    buildVendedorCreatePayload,
    buildVendedorUpdatePayload,
    mapFormaEnvioFromApi,
    buildFormaEnvioCreatePayload,
    buildFormaEnvioUpdatePayload,
    mapFormaPagamentoFromApi,
    buildFormaPagamentoCreatePayload,
    buildFormaPagamentoUpdatePayload,
    mapUserFromApi,
    buildUserCreatePayload,
    buildUserUpdatePayload,
    mapTipoProducaoFromApi,
    buildTipoProducaoCreatePayload,
    buildTipoProducaoUpdatePayload,
} from '../mappers';
import { useAuthStore } from '../../store/authStore';
import { setAuthToken } from '../client';
import { logger } from '../../utils/logger';

// Constants
const MATERIAIS_LIST_ENDPOINT = '/materiais/';
const MATERIAIS_ENDPOINT = '/materiais';
const DESIGNERS_LIST_ENDPOINT = '/designers/';
const DESIGNERS_ENDPOINT = '/designers';

// Cache System
interface TimedCache<T> {
    data: T;
    timestamp: number;
}
const RESOURCE_CACHE_TTL_MS = 120_000; // 2 minutos para catálogos estáticos

function safeResourceArray<T>(data: unknown): T[] {
    if (!data) return [];
    if (typeof data === 'string') {
        try {
            data = JSON.parse(data);
        } catch {
            return [];
        }
    }
    if (Array.isArray(data)) return data as T[];
    if (data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.data)) return obj.data as T[];
        if (Array.isArray(obj.items)) return obj.items as T[];
    }
    return [];
}

const isCacheFresh = <T>(cache: TimedCache<T> | null, ttlMs: number = RESOURCE_CACHE_TTL_MS): cache is TimedCache<T> => {
    if (!cache) return false;
    return Date.now() - cache.timestamp < ttlMs;
};

const createCacheEntry = <T>(data: T): TimedCache<T> => ({
    data,
    timestamp: Date.now(),
});

let materiaisCache: TimedCache<MaterialApi[]> | null = null;
let designersCache: TimedCache<DesignerApi[]> | null = null;
let vendedoresCache: TimedCache<Array<{ id: number; nome: string }>> | null = null;
let tiposPagamentoCache: TimedCache<Array<{ id: number; nome: string }>> | null = null;
let formasEnvioCache: TimedCache<Array<{ id: number; nome: string; valor: number }>> | null = null;
let tiposProducaoCache: TimedCache<Array<{ value: string; label: string }>> | null = null;

const clearMateriaisCache = () => { materiaisCache = null; };
const clearDesignersCache = () => { designersCache = null; };
const clearVendedoresCache = () => { vendedoresCache = null; };
const clearTiposPagamentoCache = () => { tiposPagamentoCache = null; };
const clearFormasEnvioCache = () => { formasEnvioCache = null; };
const clearTiposProducaoCache = () => { tiposProducaoCache = null; };

export const clearAllResourcesCache = () => {
    clearMateriaisCache();
    clearDesignersCache();
    clearVendedoresCache();
    clearTiposPagamentoCache();
    clearFormasEnvioCache();
    clearTiposProducaoCache();
};

const extractDesignersAtivos = (designers: DesignerApi[]): Array<{ id: number; nome: string }> => {
    const unique = new Map<string, DesignerApi>();
    designers.forEach((designer) => {
        if (!designer?.ativo) return;
        const nome = designer.nome?.trim();
        if (!nome) return;
        const key = nome.toLowerCase();
        if (!unique.has(key)) {
            unique.set(key, designer);
        }
    });
    return Array.from(unique.values())
        .map((designer) => ({ id: designer.id, nome: designer.nome.trim() }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
};

export const getCachedResourcesCatalogs = () => ({
    vendedores: vendedoresCache?.data ?? null,
    designers: designersCache ? extractDesignersAtivos(designersCache.data) : null,
    formasEnvio: formasEnvioCache?.data ?? null,
    tiposProducao: tiposProducaoCache?.data ?? null,
    formasPagamento: tiposPagamentoCache?.data ?? null,
});

const requireSessionToken = (): string => {
    const token = useAuthStore.getState().sessionToken;
    if (!token) {
        throw new Error('Sessão expirada. Faça login novamente.');
    }
    setAuthToken(token);
    return token;
};

// Internal raw fetchers for caching
const fetchMateriaisRaw = async (): Promise<MaterialApi[]> => {
    requireSessionToken();
    if (isCacheFresh(materiaisCache)) {
        return materiaisCache.data;
    }
    const response = await apiClient.get<MaterialApi[]>(MATERIAIS_LIST_ENDPOINT);
    const data = response.data ?? [];
    materiaisCache = createCacheEntry(data);
    return data;
};

const fetchDesignersRaw = async (): Promise<DesignerApi[]> => {
    requireSessionToken();
    if (isCacheFresh(designersCache)) {
        return designersCache.data;
    }
    const response = await apiClient.get<DesignerApi[]>(DESIGNERS_LIST_ENDPOINT);
    const data = response.data ?? [];
    designersCache = createCacheEntry(data);
    return data;
};

export const resourcesApi = {
    // --- Materiais ---
    getMateriais: async (): Promise<MaterialEntity[]> => {
        const raw = await fetchMateriaisRaw();
        return raw.map(mapMaterialFromApi);
    },

    createMaterial: async (request: MaterialPayload): Promise<MaterialEntity> => {
        requireSessionToken();
        const payload = buildMaterialCreatePayload(request);
        const response = await apiClient.post<MaterialApi>(MATERIAIS_LIST_ENDPOINT, payload);
        const material = mapMaterialFromApi(response.data);
        clearMateriaisCache();
        return material;
    },

    updateMaterial: async (request: MaterialPayload & { id: number }): Promise<MaterialEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildMaterialUpdatePayload(rest);
        const response = await apiClient.patch<MaterialApi>(`${MATERIAIS_ENDPOINT}/${id}`, payload);
        const material = mapMaterialFromApi(response.data);
        clearMateriaisCache();
        return material;
    },

    deleteMaterial: async (materialId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`${MATERIAIS_ENDPOINT}/${materialId}`);
        clearMateriaisCache();
        return true;
    },

    adjustMaterialStock: async (
        materialId: number,
        payload: { delta_metros?: number; novo_estoque?: number; motivo?: string }
    ): Promise<MaterialEntity> => {
        requireSessionToken();
        const response = await apiClient.post<MaterialApi>(
            `${MATERIAIS_ENDPOINT}/${materialId}/ajustar-estoque`,
            payload
        );
        const material = mapMaterialFromApi(response.data);
        clearMateriaisCache();
        return material;
    },

    getMaterialStockSummary: async (): Promise<MaterialStockSummary> => {
        requireSessionToken();
        const response = await apiClient.get<MaterialStockSummary>(`${MATERIAIS_ENDPOINT}/resumo-estoque`);
        return response.data;
    },

    getSgeStatus: async (): Promise<{
        enabled: boolean;
        token_configured: boolean;
        base_url: string;
        materiais_vinculados: number;
        materiais_ativos: number;
        auto_consumo_por_pedido: boolean;
    }> => {
        requireSessionToken();
        const response = await apiClient.get(`${MATERIAIS_ENDPOINT}/sge-status`);
        return response.data;
    },

    updateSgeConfig: async (auto_consumo_por_pedido: boolean): Promise<{ auto_consumo_por_pedido: boolean }> => {
        requireSessionToken();
        const response = await apiClient.patch(`${MATERIAIS_ENDPOINT}/sge-config`, {
            auto_consumo_por_pedido,
        });
        return response.data;
    },

    getSgeFechamentoDia: async (data: string): Promise<{
        data: string;
        total_pedidos_dia: number;
        pedidos_pendentes_count: number;
        pedidos_ja_descontados_count: number;
        pedidos_pendentes: Array<{ id: number; numero: string; cliente: string }>;
        itens: Array<{
            material_id?: number;
            produto_id: number;
            quantidade: string;
            materiais: string[];
            opcoes_sge?: Array<{ produto_id: number; nome: string }>;
        }>;
        pode_descontar: boolean;
    }> => {
        requireSessionToken();
        const response = await apiClient.get(`${MATERIAIS_ENDPOINT}/sge-fechamento-dia`, {
            params: { data },
        });
        return response.data;
    },

    executarSgeFechamentoDia: async (
        data: string,
        escolhas?: Record<number, number>
    ): Promise<{
        ok: boolean;
        referencia: string | null;
        pedidos_processados: number;
        itens: Array<{ produto_id: number; quantidade: string; materiais: string[] }>;
        movimentacao_ids: number[];
        mensagem: string;
    }> => {
        requireSessionToken();
        const response = await apiClient.post(`${MATERIAIS_ENDPOINT}/sge-fechamento-dia`, {
            data,
            ...(escolhas ? { escolhas } : {}),
        });
        return response.data;
    },

    sincronizarSaldosSge: async (): Promise<{
        atualizados: number;
        total_sge: number;
    }> => {
        requireSessionToken();
        const response = await apiClient.post(`${MATERIAIS_ENDPOINT}/sincronizar-saldos-sge`);
        clearMateriaisCache();
        return response.data;
    },

    getSgeHistorico: async (limit = 50): Promise<Array<{
        pedido_id: number;
        pedido_numero: string;
        cliente: string;
        referencia: string;
        status: string;
        mensagem?: string | null;
        codigo_erro?: string | null;
        updated_at?: string | null;
        pedido_cancelado?: boolean;
        alerta_estorno?: boolean;
    }>> => {
        requireSessionToken();
        const response = await apiClient.get(`${MATERIAIS_ENDPOINT}/sge-historico`, {
            params: { limit },
        });
        return response.data?.historico ?? [];
    },

    reenviarPendentesSge: async (): Promise<{
        total_pendentes: number;
        reenviados_ok: number;
        ainda_com_erro: number;
    }> => {
        requireSessionToken();
        const response = await apiClient.post(`${MATERIAIS_ENDPOINT}/sge-reenviar-pendentes`);
        return response.data;
    },

    getSgeProdutos: async (q?: string): Promise<Array<{
        id: number;
        nome: string;
        codigo?: string;
        unidade?: string;
        saldo?: string | number;
        estoque_minimo?: string | number;
        ativo?: boolean;
        tipo_sugerido?: string;
        ja_importado?: boolean;
    }>> => {
        requireSessionToken();
        const response = await apiClient.get(`${MATERIAIS_ENDPOINT}/sge-produtos`, {
            params: q ? { q } : undefined,
        });
        return response.data?.produtos ?? [];
    },

    importarProdutosSge: async (itens?: Array<{ id: number; tipo?: string }>): Promise<{
        criados: number;
        atualizados: number;
        total_sge: number;
    }> => {
        requireSessionToken();
        const response = await apiClient.post(
            `${MATERIAIS_ENDPOINT}/importar-sge`,
            itens ? { itens } : undefined
        );
        clearMateriaisCache();
        return response.data;
    },

    getTecidosAtivos: async (): Promise<string[]> => {
        return resourcesApi.getMateriaisAtivosPorTipo('tecido');
    },

    getFilamentosAtivos: async (): Promise<string[]> => {
        return resourcesApi.getMateriaisAtivosPorTipo('filamento');
    },

    getMateriaisAtivosPorTipo: async (tipo: string): Promise<string[]> => {
        const normalizedTipo = String(tipo ?? '').trim().toLowerCase();
        if (!normalizedTipo) return [];

        const materiais = await fetchMateriaisRaw();
        const unique = new Set<string>();

        materiais.forEach((material) => {
            if (!material?.ativo) return;
            const materialTipo = String(material.tipo ?? '').trim().toLowerCase();
            if (materialTipo !== normalizedTipo) return;
            const nome = String(material.nome ?? '').trim();
            if (!nome) return;
            unique.add(nome);
        });

        return Array.from(unique).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    },

    // --- Designers ---
    getDesigners: async (): Promise<DesignerEntity[]> => {
        const raw = await fetchDesignersRaw();
        return raw.map(mapDesignerFromApi);
    },

    getDesignersAtivos: async (): Promise<Array<{ id: number; nome: string }>> => {
        const designers = await fetchDesignersRaw();
        return extractDesignersAtivos(designers);
    },

    createDesigner: async (request: DesignerPayload): Promise<DesignerEntity> => {
        requireSessionToken();
        const payload = buildDesignerCreatePayload(request);
        const response = await apiClient.post<DesignerApi>(DESIGNERS_LIST_ENDPOINT, payload);
        const designer = mapDesignerFromApi(response.data);
        clearDesignersCache();
        return designer;
    },

    updateDesigner: async (request: DesignerPayload & { id: number }): Promise<DesignerEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildDesignerUpdatePayload(rest);
        const response = await apiClient.patch<DesignerApi>(`${DESIGNERS_ENDPOINT}/${id}`, payload);
        const designer = mapDesignerFromApi(response.data);
        clearDesignersCache();
        return designer;
    },

    deleteDesigner: async (designerId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`${DESIGNERS_ENDPOINT}/${designerId}`);
        clearDesignersCache();
        return true;
    },

    // --- Vendedores ---
    getVendedores: async (): Promise<VendedorEntity[]> => {
        requireSessionToken();
        const response = await apiClient.get<VendedorApi[]>('/vendedores');
        return safeResourceArray<VendedorApi>(response.data).map(mapVendedorFromApi);
    },

    getVendedoresAtivos: async (): Promise<Array<{ id: number; nome: string }>> => {
        requireSessionToken();
        if (isCacheFresh(vendedoresCache)) {
            return vendedoresCache.data;
        }
        const response = await apiClient.get<VendedorApi[]>('/vendedores/ativos');
        const result = safeResourceArray<VendedorApi>(response.data)
            .filter((vendedor) => Boolean(vendedor?.nome))
            .map((vendedor) => ({ id: vendedor.id, nome: vendedor.nome.trim() }))
            .filter((vendedor) => vendedor.nome.length > 0);

        vendedoresCache = createCacheEntry(result);
        return result;
    },

    createVendedor: async (request: VendedorPayload): Promise<VendedorEntity> => {
        requireSessionToken();
        const payload = buildVendedorCreatePayload(request);
        const response = await apiClient.post<VendedorApi>('/vendedores', payload);
        clearVendedoresCache();
        return mapVendedorFromApi(response.data);
    },

    updateVendedor: async (request: VendedorPayload & { id: number }): Promise<VendedorEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildVendedorUpdatePayload(rest);
        const response = await apiClient.patch<VendedorApi>(`/vendedores/${id}`, payload);
        clearVendedoresCache();
        return mapVendedorFromApi(response.data);
    },

    deleteVendedor: async (vendedorId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`/vendedores/${vendedorId}`);
        clearVendedoresCache();
        return true;
    },

    // --- Formas de Envio ---
    getFormasEnvio: async (): Promise<FormaEnvioEntity[]> => {
        requireSessionToken();
        const response = await apiClient.get<FormaEnvioApi[]>('/tipos-envios');
        return safeResourceArray<FormaEnvioApi>(response.data).map(mapFormaEnvioFromApi);
    },

    getFormasEnvioAtivas: async (): Promise<Array<{ id: number; nome: string; valor: number }>> => {
        requireSessionToken();
        if (isCacheFresh(formasEnvioCache)) {
            return formasEnvioCache.data;
        }
        const response = await apiClient.get<FormaEnvioApi[]>('/tipos-envios/ativos');
        const result = safeResourceArray<FormaEnvioApi>(response.data)
            .filter((forma) => Boolean(forma?.nome))
            .map((forma) => ({
                id: forma.id,
                nome: (forma.nome ?? '').trim(),
                valor: Number(forma.valor ?? 0),
            }))
            .filter((forma) => forma.nome.length > 0);

        formasEnvioCache = createCacheEntry(result);
        return result;
    },

    createFormaEnvio: async (request: FormaEnvioPayload): Promise<FormaEnvioEntity> => {
        requireSessionToken();
        const payload = buildFormaEnvioCreatePayload(request);
        const response = await apiClient.post<FormaEnvioApi>('/tipos-envios', payload);
        clearFormasEnvioCache();
        return mapFormaEnvioFromApi(response.data);
    },

    updateFormaEnvio: async (request: FormaEnvioPayload & { id: number }): Promise<FormaEnvioEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildFormaEnvioUpdatePayload(rest);
        const response = await apiClient.patch<FormaEnvioApi>(`/tipos-envios/${id}`, payload);
        clearFormasEnvioCache();
        return mapFormaEnvioFromApi(response.data);
    },

    deleteFormaEnvio: async (formaId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`/tipos-envios/${formaId}`);
        clearFormasEnvioCache();
        return true;
    },

    getOmieTransportadoras: async (): Promise<{
        omie_configured: boolean;
        offline: boolean;
        transportadoras: Array<{
            codigo_transportadora: number;
            nome: string;
            razao_social?: string;
            cnpj?: string;
            cidade?: string;
            estado?: string;
            telefone?: string;
        }>;
        erro?: string;
    }> => {
        requireSessionToken();
        const response = await apiClient.get('/tipos-envios/omie/transportadoras');
        return response.data;
    },

    sincronizarTransportadorasOmie: async (): Promise<{
        ok: boolean;
        total_omie: number;
        criadas: number;
        atualizadas: number;
        ignoradas: number;
    }> => {
        requireSessionToken();
        const response = await apiClient.post('/tipos-envios/sincronizar-omie');
        clearFormasEnvioCache();
        return response.data;
    },

    // --- Formas de Pagamento ---
    getFormasPagamento: async (): Promise<FormaPagamentoEntity[]> => {
        requireSessionToken();
        const response = await apiClient.get<FormaPagamentoApi[]>('/tipos-pagamentos');
        return safeResourceArray<FormaPagamentoApi>(response.data).map(mapFormaPagamentoFromApi);
    },

    getFormasPagamentoAtivas: async (): Promise<Array<{ id: number; nome: string }>> => {
        requireSessionToken();
        if (isCacheFresh(tiposPagamentoCache)) {
            return tiposPagamentoCache.data;
        }
        const response = await apiClient.get<FormaPagamentoApi[]>('/tipos-pagamentos/ativos');
        const result = safeResourceArray<FormaPagamentoApi>(response.data)
            .filter((forma) => Boolean(forma?.nome))
            .map((forma) => ({ id: forma.id, nome: forma.nome }));

        tiposPagamentoCache = createCacheEntry(result);
        return result;
    },

    createFormaPagamento: async (request: FormaPagamentoPayload): Promise<FormaPagamentoEntity> => {
        requireSessionToken();
        const payload = buildFormaPagamentoCreatePayload(request);
        const response = await apiClient.post<FormaPagamentoApi>('/tipos-pagamentos', payload);
        clearTiposPagamentoCache();
        return mapFormaPagamentoFromApi(response.data);
    },

    updateFormaPagamento: async (request: FormaPagamentoPayload & { id: number }): Promise<FormaPagamentoEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildFormaPagamentoUpdatePayload(rest);
        const response = await apiClient.patch<FormaPagamentoApi>(`/tipos-pagamentos/${id}`, payload);
        clearTiposPagamentoCache();
        return mapFormaPagamentoFromApi(response.data);
    },

    deleteFormaPagamento: async (formaId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`/tipos-pagamentos/${formaId}`);
        clearTiposPagamentoCache();
        return true;
    },

    // --- Usuários ---
    getUsers: async (): Promise<UserEntity[]> => {
        requireSessionToken();
        const response = await apiClient.get<UserApi[]>('/users');
        return safeResourceArray<UserApi>(response.data).map(mapUserFromApi);
    },

    createUser: async (request: UserCreatePayload): Promise<UserEntity> => {
        requireSessionToken();
        const payload = buildUserCreatePayload(request);
        const response = await apiClient.post<UserApi>('/users', payload);
        return mapUserFromApi(response.data);
    },

    updateUser: async (request: UserUpdatePayload & { id: number }): Promise<UserEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildUserUpdatePayload(rest);
        const response = await apiClient.patch<UserApi>(`/users/${id}`, payload);
        return mapUserFromApi(response.data);
    },

    deleteUser: async (userId: number): Promise<boolean> => {
        requireSessionToken();
        if (!userId || typeof userId !== 'number' || isNaN(userId) || userId <= 0) {
            throw new Error('ID do usuário inválido');
        }
        const url = `/users/${encodeURIComponent(userId)}`;
        try {
            await apiClient.delete(url);
            return true;
        } catch (error: unknown) {
            logger.error('Erro ao excluir usuário:', error);
            const err = error as { response?: { data?: { detail?: string } }; message?: string };
            if (err?.response?.data?.detail) throw new Error(err.response.data.detail);
            if (err?.message) throw error;
            throw new Error('Erro desconhecido ao excluir usuário');
        }
    },

    // --- Tipos de Produção ---
    getTiposProducao: async (): Promise<TipoProducaoEntity[]> => {
        requireSessionToken();
        const response = await apiClient.get<TipoProducaoApi[]>('/producoes');
        return safeResourceArray<TipoProducaoApi>(response.data).map(mapTipoProducaoFromApi);
    },

    getTiposProducaoAtivos: async (): Promise<Array<{ value: string; label: string }>> => {
        if (isCacheFresh(tiposProducaoCache)) {
            return tiposProducaoCache.data;
        }
        try {
            // Tenta buscar de /producoes/ativos primeiro
            type TipoProducaoAtivoApi = {
                name?: string | null;
                nome?: string | null;
                description?: string | null;
                active?: boolean;
                ativo?: boolean;
            };

            let response;
            try {
                response = await apiClient.get<TipoProducaoAtivoApi[]>('/producoes/ativos');
            } catch (err) {
                // Se falhar (ex: 404), tenta o endpoint base /producoes
                response = await apiClient.get<TipoProducaoAtivoApi[]>('/producoes');
            }

            const data = safeResourceArray<TipoProducaoAtivoApi>(response.data);
            const result = data
                .filter(tipo => {
                    // Aceita active ou ativo (backend pode variar)
                    const isActive = tipo.active !== undefined ? tipo.active : tipo.ativo;
                    return isActive !== false; // Se for undefined (não informado), assume ativo
                })
                .map(tipo => {
                    // Aceita name ou nome
                    const name = tipo.name || tipo.nome || '';
                    return {
                        value: name.toLowerCase().trim(),
                        label: tipo.description || name,
                    };
                })
                .filter(item => item.value.length > 0);

            tiposProducaoCache = createCacheEntry(result);
            return result;
        } catch (error) {
            logger.error('Erro ao buscar tipos de produção ativos:', error);
            return tiposProducaoCache?.data ?? [];
        }
    },

    createTipoProducao: async (request: TipoProducaoPayload): Promise<TipoProducaoEntity> => {
        requireSessionToken();
        const payload = buildTipoProducaoCreatePayload(request);
        const response = await apiClient.post<TipoProducaoApi>('/producoes', payload);
        clearTiposProducaoCache();
        return mapTipoProducaoFromApi(response.data);
    },

    updateTipoProducao: async (request: TipoProducaoPayload & { id: number }): Promise<TipoProducaoEntity> => {
        requireSessionToken();
        const { id, ...rest } = request;
        const payload = buildTipoProducaoUpdatePayload(rest);
        const response = await apiClient.patch<TipoProducaoApi>(`/producoes/${id}`, payload);
        clearTiposProducaoCache();
        return mapTipoProducaoFromApi(response.data);
    },

    deleteTipoProducao: async (tipoId: number): Promise<boolean> => {
        requireSessionToken();
        await apiClient.delete(`/producoes/${tipoId}`);
        clearTiposProducaoCache();
        return true;
    },

    // --- Templates & Relatórios ---
    getFichaTemplates: async (): Promise<FichaTemplatesConfig> => {
        requireSessionToken();
        const response = await apiClient.get<FichaTemplatesConfig>('/fichas/templates');
        return response.data;
    },

    saveFichaTemplates: async (payload: FichaTemplatesConfig): Promise<FichaTemplatesConfig> => {
        requireSessionToken();
        const response = await apiClient.put<FichaTemplatesConfig>('/fichas/templates', payload);
        return response.data;
    },

    saveFichaTemplatesHTML: async (
        htmlContent: { geral: string; resumo: string }
    ): Promise<{ message: string; files: { geral?: string; resumo?: string } }> => {
        requireSessionToken();
        const response = await apiClient.put<{ message: string; files: { geral?: string; resumo?: string } }>(
            '/fichas/templates/html',
            htmlContent
        );
        return response.data;
    },

    getFichaTemplateHTML: async (templateType: 'geral' | 'resumo'): Promise<{ html: string | null; exists: boolean }> => {
        requireSessionToken();
        try {
            // Adicionar timestamp para evitar cache
            const cacheBuster = `?t=${Date.now()}`;
            const response = await apiClient.get<{ html: string | null; exists: boolean }>(
                `/fichas/templates/html/${templateType}/content${cacheBuster}`
            );
            logger.debug(`[api] Template HTML carregado: ${templateType}, exists: ${response.data.exists}, length: ${response.data.html?.length || 0}`);
            return response.data;
        } catch (error: unknown) {
            const err = error as { response?: { status?: number } };
            if (err?.response?.status === 404) {
                return { html: null, exists: false };
            }
            logger.warn('[api] Erro ao buscar template HTML editado:', error);
            return { html: null, exists: false };
        }
    },

    getRelatorioTemplates: async (): Promise<RelatorioTemplatesConfig> => {
        requireSessionToken();
        const response = await apiClient.get<RelatorioTemplatesConfig>('/relatorios/templates');
        return response.data;
    },

    saveRelatorioTemplates: async (payload: RelatorioTemplatesConfig): Promise<RelatorioTemplatesConfig> => {
        requireSessionToken();
        const response = await apiClient.put<RelatorioTemplatesConfig>('/relatorios/templates', payload);
        return response.data;
    },

    generateReport: async (request: ReportRequestPayload): Promise<ReportResponse> => {
        requireSessionToken();
        const params: Record<string, string | undefined> = {
            report_type: request.report_type,
            date_mode: request.date_mode || 'entrada',
        };
        if (request.start_date) params.start_date = request.start_date;
        if (request.end_date) params.end_date = request.end_date;
        if (request.status && request.status !== 'Todos') params.status = request.status;
        if (request.vendedor) params.vendedor = request.vendedor;
        if (request.designer) params.designer = request.designer;
        if (request.cliente) params.cliente = request.cliente;
        if (request.frete_distribution) params.frete_distribution = request.frete_distribution;

        const response = await apiClient.get<ReportResponse>('/relatorios-fechamentos/pedidos/relatorio', { params });
        return response.data;
    },

    getRelatorioSemanal: async (params: {
        start_date?: string;
        end_date?: string;
        date_mode?: string;
        cliente?: string;
    }): Promise<unknown> => {
        requireSessionToken();
        const requestParams = {
            ...params,
            date_mode: params.date_mode || 'entrada',
        };
        const response = await apiClient.get('/relatorios-fechamentos/pedidos/relatorio-semanal', { params: requestParams });
        return response.data;
    },

    getFechamentoStatistics: async (params: {
        start_date?: string;
        end_date?: string;
        status?: string;
        date_mode?: string;
        vendedor?: string;
        designer?: string;
        cliente?: string;
    }): Promise<{
        total_pedidos: number;
        total_items: number;
        total_revenue: number;
        total_frete: number;
        total_servico: number;
        average_ticket: number;
    }> => {
        requireSessionToken();
        const response = await apiClient.get('/relatorios/fechamentos/statistics', { params });
        return response.data;
    },

    getFechamentoTrends: async (params: {
        start_date?: string;
        end_date?: string;
        status?: string;
        date_mode?: string;
        group_by?: 'day' | 'week' | 'month';
    }): Promise<{
        trends: Array<{
            period: string;
            pedidos: number;
            revenue: number;
            frete: number;
            servico: number;
        }>;
    }> => {
        requireSessionToken();
        const response = await apiClient.get('/relatorios/fechamentos/trends', { params });
        return response.data;
    },

    getFechamentoRankings: async (
        category: 'vendedor' | 'designer' | 'cliente' | 'tipo_producao',
        params: {
            start_date?: string;
            end_date?: string;
            status?: string;
            date_mode?: string;
            limit?: number;
        },
    ): Promise<{
        category: string;
        rankings: Array<{
            name: string;
            pedidos: number;
            items: number;
            revenue: number;
        }>;
    }> => {
        requireSessionToken();
        const response = await apiClient.get(`/relatorios/fechamentos/rankings/${category}`, { params });
        return response.data;
    },

    // --- Estatísticas de Materiais ---
    getMaterialStats: async (params: {
        data_inicio?: string;
        data_fim?: string;
        tipo_producao?: string;
    }): Promise<MaterialStatsResponse> => {
        requireSessionToken();
        const response = await apiClient.get<MaterialStatsResponse>('/materiais/stats', { params });
        return response.data;
    },

    getMaterialEvolution: async (params: {
        data_inicio?: string;
        data_fim?: string;
        tipo_producao?: string;
    }): Promise<MaterialEvolutionResponse> => {
        requireSessionToken();
        const response = await apiClient.get<MaterialEvolutionResponse>('/materiais/stats/evolucao', { params });
        return response.data;
    },
};
