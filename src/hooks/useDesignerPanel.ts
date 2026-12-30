import { useState, useEffect, useCallback, useRef } from 'react';
import { designersApi, type StatusArte } from '@/api/endpoints/designers';
import { DesignerArteItem } from '@/types';
import { useToast } from '@/hooks/use-toast';
import { useAuthStore } from '@/store/authStore';
import { trackAction } from '@/services/telemetryService';

const LIMIT = 50;

const formatLocalDate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const getTodayStr = (): string => formatLocalDate(new Date());

export const getDaysAgoStr = (days: number): string => {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return formatLocalDate(d);
};

export function useDesignerPanel() {
    const [designers, setDesigners] = useState<{ id: number; nome: string }[]>([]);
    const [activeDesigner, setActiveDesigner] = useState<string>('');
    const [items, setItems] = useState<DesignerArteItem[]>([]);
    const [selectedItem, setSelectedItem] = useState<DesignerArteItem | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
    const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);

    // Padrão aberto ('') para nunca esconder pedidos atrasados de semanas anteriores
    const [startDate, setStartDate] = useState<string>('');
    const [endDate, setEndDate] = useState<string>('');
    const [offset, setOffset] = useState(0);
    const [hasMore, setHasMore] = useState(true);

    const { toast } = useToast();

    // Referências para manter valores atualizados sem disparar recriação de callbacks estáveis
    const offsetRef = useRef(offset);
    const startDateRef = useRef(startDate);
    const endDateRef = useRef(endDate);
    const itemsRef = useRef(items);
    const isRefreshingRef = useRef(isRefreshing);
    const activeDesignerRef = useRef(activeDesigner);
    const requestSeqRef = useRef(0);
    // Preserva estado otimista apenas enquanto o PATCH daquele item está em andamento.
    const pendingStatusUpdatesRef = useRef<Map<number, StatusArte>>(new Map());

    useEffect(() => { offsetRef.current = offset; }, [offset]);
    useEffect(() => { startDateRef.current = startDate; }, [startDate]);
    useEffect(() => { endDateRef.current = endDate; }, [endDate]);
    useEffect(() => { itemsRef.current = items; }, [items]);
    useEffect(() => { isRefreshingRef.current = isRefreshing; }, [isRefreshing]);
    useEffect(() => { activeDesignerRef.current = activeDesigner; }, [activeDesigner]);

    // Busca inicial de designers ativos
    useEffect(() => {
        let isMounted = true;
        async function fetchDesigners() {
            setIsLoading(true);
            try {
                const activeDesigners = await designersApi.getDesignersAtivos();
                if (isMounted) {
                    setDesigners(activeDesigners);
                    if (activeDesigners.length > 0) {
                        setActiveDesigner(activeDesigners[0].nome);
                    }
                }
            } catch (error) {
                console.error('Erro ao buscar designers:', error);
            } finally {
                if (isMounted) setIsLoading(false);
            }
        }
        fetchDesigners();
        return () => { isMounted = false; };
    }, []);

    // Callback de atualização estável (sem dependência de offset, startDate ou endDate que causam loop)
    const refreshItems = useCallback(async (
        designerName: string,
        isLoadMore = false,
        dateOverrides?: { start?: string; end?: string }
    ) => {
        if (!designerName) return;
        if (isLoadMore && isRefreshingRef.current) return;

        const seq = ++requestSeqRef.current;
        const currentOffset = isLoadMore ? offsetRef.current + LIMIT : 0;
        const sDate = dateOverrides?.start ?? startDateRef.current;
        const eDate = dateOverrides?.end ?? endDateRef.current;

        setIsRefreshing(true);
        try {
            const designerItems = await designersApi.getItensPorDesigner(designerName, {
                start_date: sDate || undefined,
                end_date: eDate || undefined,
                limit: LIMIT,
                offset: currentOffset,
            });

            // Descarta resposta obsoleta se o usuário trocou de aba/filtro enquanto estava em voo
            if (seq !== requestSeqRef.current) return;

            if (isLoadMore) {
                setItems(prev => {
                    const existingIds = new Set(prev.map(i => i.item_id));
                    const filteredNew = designerItems.filter(i => !existingIds.has(i.item_id));
                    return [...prev, ...filteredNew];
                });
                setOffset(currentOffset);
            } else {
                const mergedItems = designerItems.map(item => {
                    const pendingStatus = pendingStatusUpdatesRef.current.get(item.item_id);
                    return pendingStatus ? { ...item, status_arte: pendingStatus } : item;
                });
                setItems(mergedItems);
                setSelectedItem(prev => {
                    if (!prev) return prev;
                    const updated = mergedItems.find(i => i.item_id === prev.item_id);
                    return updated ?? prev;
                });
                setOffset(0);
            }

            setHasMore(designerItems.length === LIMIT);
            setLastUpdated(new Date());
        } catch (error) {
            if (seq !== requestSeqRef.current) return;
            console.error('Erro ao buscar itens do designer:', error);
            toast({
                title: 'Erro ao carregar',
                description: 'Não foi possível buscar as artes.',
                variant: 'destructive'
            });
        } finally {
            if (seq === requestSeqRef.current) {
                setIsRefreshing(false);
            }
        }
    }, [toast]);

    // Busca itens quando activeDesigner muda (limpa lista anterior para não piscar itens de outro designer)
    useEffect(() => {
        if (activeDesigner) {
            setItems([]);
            setSelectedItem(null);
            setOffset(0);
            refreshItems(activeDesigner, false);
        }
    }, [activeDesigner, refreshItems]);

    // Polling a cada 30 segundos (pausa automaticamente quando a janela está em segundo plano)
    useEffect(() => {
        let timer: NodeJS.Timeout | null = null;
        if (autoRefreshEnabled && activeDesigner) {
            timer = setInterval(() => {
                if (typeof document !== 'undefined' && document.hidden) return;
                refreshItems(activeDesigner, false);
            }, 30000);
        }
        return () => {
            if (timer) clearInterval(timer);
        };
    }, [autoRefreshEnabled, activeDesigner, refreshItems]);

    // Atualização otimista com rollback e tratamento de conflito (HTTP 409)
    const toggleStatusArte = useCallback(async (item: DesignerArteItem) => {
        const newStatus: StatusArte = item.status_arte === 'liberado' ? 'aguardando' : 'liberado';
        pendingStatusUpdatesRef.current.set(item.item_id, newStatus);
        
        // Atualiza imediatamente local
        setItems(prev => prev.map(i =>
            i.item_id === item.item_id ? { ...i, status_arte: newStatus } : i
        ));
        
        // Atualiza se estiver aberto no modal
        setSelectedItem(prev => prev?.item_id === item.item_id ? { ...prev, status_arte: newStatus } : prev);

        try {
            await designersApi.patchStatusArte(item.item_id, newStatus);
            trackAction(
                newStatus === 'liberado' ? 'designer_liberar_arte' : 'designer_retornar_arte',
                'designer',
                { order_id: item.order_id, item_id: item.item_id },
                true
            );
            toast({
                title: newStatus === 'liberado' ? 'Arte liberada!' : 'Arte aguardando',
                description: newStatus === 'liberado' ? 'A arte foi movida para a coluna de liberados.' : 'A arte voltou para a fila de espera.',
            });
        } catch (error: unknown) {
            trackAction(
                newStatus === 'liberado' ? 'designer_liberar_arte' : 'designer_retornar_arte',
                'designer',
                { order_id: item.order_id, item_id: item.item_id },
                false
            );
            console.error('Erro ao atualizar status da arte:', error);
            // Rollback em caso de falha
            setItems(prev => prev.map(i =>
                i.item_id === item.item_id ? { ...i, status_arte: item.status_arte } : i
            ));
            setSelectedItem(prev => prev?.item_id === item.item_id ? { ...prev, status_arte: item.status_arte } : prev);

            const response = (error as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
            const statusCode = response?.status;
            const detail = typeof response?.data?.detail === 'string' ? response.data.detail : undefined;

            if (statusCode === 409) {
                toast({
                    title: 'Arte alterada por outro usuário',
                    description: detail || 'A arte mudou. O painel foi atualizado — tente novamente.',
                    variant: 'destructive',
                });
                if (activeDesignerRef.current) {
                    pendingStatusUpdatesRef.current.delete(item.item_id);
                    void refreshItems(activeDesignerRef.current, false);
                }
            } else {
                toast({
                    title: 'Erro ao atualizar',
                    description: detail || 'Não foi possível mudar o status da arte.',
                    variant: 'destructive',
                });
            }
        } finally {
            pendingStatusUpdatesRef.current.delete(item.item_id);
        }
    }, [refreshItems, toast]);

    const handlePostComentario = useCallback(async (itemId: number, texto: string) => {
        const username = useAuthStore.getState().username;
        const autor = username || 'Usuário';

        try {
            const updatedItem = await designersApi.postComentario(itemId, texto, autor);
            setItems(prev => prev.map(i => i.item_id === itemId ? updatedItem : i));
            setSelectedItem(prev => prev?.item_id === itemId ? updatedItem : prev);
            return true;
        } catch (error) {
            console.error('Erro ao postar comentário:', error);
            toast({
                title: 'Erro ao enviar',
                description: 'Não foi possível salvar seu comentário.',
                variant: 'destructive',
            });
            return false;
        }
    }, [toast]);

    return {
        designers,
        activeDesigner,
        setActiveDesigner,
        items,
        setItems,
        selectedItem,
        setSelectedItem,
        isLoading,
        isRefreshing,
        lastUpdated,
        autoRefreshEnabled,
        setAutoRefreshEnabled,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        hasMore,
        refreshItems,
        toggleStatusArte,
        handlePostComentario,
        getTodayStr,
        getDaysAgoStr,
        LIMIT
    };
}
