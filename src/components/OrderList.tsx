import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Edit,

  FileText,
  Printer,
  Search,
  ArrowUp,
  ArrowDown,
  X,
  Filter,
  CheckSquare,
  Inbox,

  ChevronDown,
  ChevronUp,
  Calendar,

  Clock,


  ChevronRight,
  Table2,
  RefreshCw,
  Zap,
  Keyboard,
  DollarSign,
  Scissors,
  Truck,
  ClipboardCheck,
  MoreVertical,
  Eye,
  MapPin,
} from 'lucide-react';
import { api } from '../services/api';
import { ordersSocket } from '@/lib/realtimeOrders';
import { getCachedResourcesCatalogs } from '../api/endpoints/resources';
import { logger } from '@/utils/logger';
import { useOrderStore } from '../store/orderStore';
import { useModalStore } from '@/store/useModalStore';
import { OrderModalsProvider } from './modals/OrderModalsProvider';
import { PrintPreviewModal } from './PrintPreviewModal';
import { ShortcutsHelp } from './ShortcutsHelp';
import { useAuthStore } from '../store/authStore';
import { OrderWithItems } from '../types';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/hooks/useUser';
import { useOrderAutoSync } from '../hooks/useOrderEvents';
import { useFilterWorker } from '../hooks/useFilterWorker';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { SmoothTableWrapper } from './SmoothTableWrapper';
import { buildStatusUpdatePayload } from '@/utils/orderStatusUtils';
import { OrderTableRow } from './OrderTableRow';
import { OmieNotaFiscalModal } from './modals/OmieNotaFiscalModal';

import { OrderProductionPipeline } from './OrderProductionPipeline';
// import { OrderContextPanel } from './OrderContextPanel'; // Painel lateral desabilitado
import { formatDateForDisplay, } from '@/utils/date';
import { useKeyboardShortcuts, KeyboardShortcut } from '@/hooks/useKeyboardShortcuts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { isTauri } from '@/utils/isTauri';
import { generateMultipleOrdersPdfBlob } from '@/utils/printOrderServiceForm';

import { cn } from '@/lib/utils';

// Tipos de produção padrão como fallback caso a API não esteja disponível
const TIPOS_PRODUCAO_DEFAULT = [
  { value: 'painel', label: 'Tecido' },
  { value: 'generica', label: 'Produção Genérica' },
  { value: 'totem', label: 'Totem' },
  { value: 'lona', label: 'Lona' },
  { value: 'adesivo', label: 'Adesivo' },
  { value: 'canga', label: 'Canga' },
  { value: 'impressao_3d', label: 'Impressão 3D' },
  { value: 'almofada', label: 'Almofada' },
  { value: 'bolsinha', label: 'Bolsinha' },
  { value: 'mesa_babado', label: 'Mesa de Babado' },
];

// Helper puro para calcular urgência do pedido
const calcOrderUrgency = (dataEntrega: string | null | undefined) => {
  if (!dataEntrega) return { type: 'no-date', days: null };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let deliveryDate: Date;
  const dateMatch = dataEntrega.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (dateMatch) {
    const [, y, m, d] = dateMatch.map(Number);
    deliveryDate = new Date(y, m - 1, d);
  } else {
    deliveryDate = new Date(dataEntrega);
  }

  deliveryDate.setHours(0, 0, 0, 0);

  const diffTime = deliveryDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { type: 'overdue', days: Math.abs(diffDays) };
  } else if (diffDays === 0) {
    return { type: 'today', days: 0 };
  } else if (diffDays === 1) {
    return { type: 'tomorrow', days: 1 };
  } else if (diffDays <= 3) {
    return { type: 'soon', days: diffDays };
  } else {
    return { type: 'ok', days: diffDays };
  }
};

export default function OrderList() {
  const navigate = useNavigate();
  const isPwa = !isTauri();
  const isMobile = isPwa && typeof window !== 'undefined' && window.innerWidth < 768;
  const orders = useOrderStore((state) => state.orders);
  const setOrders = useOrderStore((state) => state.setOrders);
  const removeOrder = useOrderStore((state) => state.removeOrder);
  const setSelectedOrder = useOrderStore((state) => state.setSelectedOrder);
  const updateOrder = useOrderStore((state) => state.updateOrder);
  const orderListCache = useOrderStore((state) => state.orderListCache);
  const setOrderListCache = useOrderStore((state) => state.setOrderListCache);
  const logout = useAuthStore((state) => state.logout);
  const { isAdmin, setor } = useUser();
  const isImpressaoUser = setor === 'impressao';

  // Permissões por setor para checkboxes de produção
  const canToggleConferencia = isAdmin || setor === 'admin' || setor === 'financeiro' || setor === 'conferencia';
  const canToggleImpressao = isAdmin || setor === 'admin' || setor === 'financeiro' || setor === 'impressao';

  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState(() => orderListCache.searchTerm);
  const [activeSearchTerm, setActiveSearchTerm] = useState(() => orderListCache.activeSearchTerm);
  const [productionStatusFilter, setProductionStatusFilter] = useState<'all' | 'pending' | 'ready' | 'delayed' | 'drafts'>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        if (params.get('overdue') === 'true') return 'delayed';
        const urlStatus = params.get('status');
        if (urlStatus === 'pending' || urlStatus === 'ready' || urlStatus === 'all' || urlStatus === 'delayed' || urlStatus === 'drafts') {
          return urlStatus;
        }
      }
      if (orderListCache.productionStatusFilter) {
        return orderListCache.productionStatusFilter;
      }
      const saved = sessionStorage.getItem('sgp_production_status_filter');
      if (saved === 'all' || saved === 'pending' || saved === 'ready' || saved === 'delayed' || saved === 'drafts') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'pending';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('sgp_production_status_filter', productionStatusFilter);
    } catch {
      // ignore
    }
  }, [productionStatusFilter]);
  const [dateFrom, setDateFrom] = useState(() => orderListCache.dateFrom);
  const [dateTo, setDateTo] = useState(() => orderListCache.dateTo);

  // Estados para ordenação
  const [sortColumn, setSortColumn] = useState<string | null>(() => orderListCache.sortColumn);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(() => orderListCache.sortDirection);

  // Estados para filtros avançados
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(() => orderListCache.selectedStatuses);
  const [selectedVendedor, setSelectedVendedor] = useState<string>(() => orderListCache.selectedVendedor);
  const [selectedDesigner, setSelectedDesigner] = useState<string>(() => orderListCache.selectedDesigner);
  const [selectedCidade, setSelectedCidade] = useState<string>(() => orderListCache.selectedCidade);
  const [selectedFormaEnvio, setSelectedFormaEnvio] = useState<string>(() => orderListCache.selectedFormaEnvio);
  const [selectedTipoProducao, setSelectedTipoProducao] = useState<string>(() => orderListCache.selectedTipoProducao);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(() => orderListCache.advancedFiltersOpen);

  // Dados para filtros inicializados sincronicamente do cache em memória se disponíveis
  const initialCatalogs = useMemo(() => getCachedResourcesCatalogs(), []);
  const [vendedores, setVendedores] = useState<Array<{ id: number; nome: string }>>(() => initialCatalogs.vendedores ?? []);
  const [designers, setDesigners] = useState<Array<{ id: number; nome: string }>>(() => initialCatalogs.designers ?? []);
  const [cidades, setCidades] = useState<string[]>([]);
  const [formasEnvio, setFormasEnvio] = useState<
    Array<{ id: number; nome: string; valor: number }>
  >(() => initialCatalogs.formasEnvio ?? []);
  const [tiposProducao, setTiposProducao] = useState<Array<{ value: string; label: string }>>(() => initialCatalogs.tiposProducao ?? []);

  const uniqueVendedores = useMemo(() => {
    const seen = new Set<string>();
    return vendedores.filter((v) => {
      const nome = v.nome?.trim();
      if (!nome || seen.has(nome)) return false;
      seen.add(nome);
      return true;
    });
  }, [vendedores]);

  const uniqueDesigners = useMemo(() => {
    const seen = new Set<string>();
    return designers.filter((d) => {
      const nome = d.nome?.trim();
      if (!nome || seen.has(nome)) return false;
      seen.add(nome);
      return true;
    });
  }, [designers]);

  const uniqueFormasEnvio = useMemo(() => {
    const seen = new Set<string>();
    return formasEnvio.filter((f) => {
      const nome = f.nome?.trim();
      if (!nome || seen.has(nome)) return false;
      seen.add(nome);
      return true;
    });
  }, [formasEnvio]);
  const openDeleteModal = useModalStore((state) => state.openDeleteModal);
  const openDuplicateModal = useModalStore((state) => state.openDuplicateModal);
  const openReplacementModal = useModalStore((state) => state.openReplacementModal);
  const openStatusConfirmModal = useModalStore((state) => state.openStatusConfirmModal);
  const openViewModal = useModalStore((state) => state.openViewModal);
  const [selectedOrderIdsForPrint, setSelectedOrderIdsForPrint] = useState<number[]>([]);
  const [page, setPage] = useState(() => orderListCache.page);
  const [rowsPerPage, setRowsPerPage] = useState(() => orderListCache.rowsPerPage);
  const [totalPages, setTotalPages] = useState(() => orderListCache.totalPages);
  const [totalOrders, setTotalOrders] = useState(() => orderListCache.totalOrders);
  // Alternância entre tabela e pipeline de produção (persistido no sessionStorage)
  const [viewMode, setViewMode] = useState<'table' | 'pipeline'>(() => {
    try {
      const saved = sessionStorage.getItem('sgp_view_mode');
      if (saved === 'table' || saved === 'pipeline') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'table';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('sgp_view_mode', viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);
  // state removed

  // Estados para navegação por teclado (painel lateral desabilitado)
  const [isBulkPreviewOpen, setIsBulkPreviewOpen] = useState(false);
  const [isBulkGenerating, setIsBulkGenerating] = useState(false);
  const [bulkPdfBlob, setBulkPdfBlob] = useState<Blob | null>(null);
  const [bulkPdfFilename, setBulkPdfFilename] = useState('');
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [selectedOrderIndex, setSelectedOrderIndex] = useState<number | null>(null);
  const selectedOrder = useOrderStore((state) => state.selectedOrder);
  const [printedOrderIds, setPrintedOrderIds] = useState<Set<number>>(() => new Set(orderListCache.printedOrderIds));
  const [draftsCount, setDraftsCount] = useState<number | null>(() => orderListCache.draftsCount);
  const [summaryCidades, setSummaryCidades] = useState<string[]>([]);
  const [tabTotals, setTabTotals] = useState<{
    pending?: number;
    ready?: number;
    all?: number;
    delayed?: number;
    drafts?: number;
  }>(() => orderListCache.tabTotals);

  // Persistir estado de filtros, paginação e totais na store em memória para navegação instantânea
  useEffect(() => {
    setOrderListCache({
      searchTerm,
      activeSearchTerm,
      productionStatusFilter,
      dateFrom,
      dateTo,
      sortColumn,
      sortDirection,
      selectedStatuses,
      selectedVendedor,
      selectedDesigner,
      selectedCidade,
      selectedFormaEnvio,
      selectedTipoProducao,
      advancedFiltersOpen,
      page,
      rowsPerPage,
      totalPages,
      totalOrders,
      tabTotals,
      draftsCount,
      printedOrderIds: Array.from(printedOrderIds),
    });
  }, [
    searchTerm,
    activeSearchTerm,
    productionStatusFilter,
    dateFrom,
    dateTo,
    sortColumn,
    sortDirection,
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    selectedFormaEnvio,
    selectedTipoProducao,
    advancedFiltersOpen,
    page,
    rowsPerPage,
    totalPages,
    totalOrders,
    tabTotals,
    draftsCount,
    printedOrderIds,
    setOrderListCache,
  ]);

  // Carrega contagens iniciais e lista global de cidades via /pedidos/summary (1 requisição leve).
  // Mantém fallback legado caso o servidor não retorne tab_counts.
  useEffect(() => {
    let active = true;

    const loadSummaryCounts = async () => {
      if (typeof api.getDashboardSummary === 'function') {
        try {
          const summary = await api.getDashboardSummary();
          if (!active) return;

          if (Array.isArray(summary?.cidades) && summary.cidades.length > 0) {
            setSummaryCidades(summary.cidades);
          }

          if (summary?.tab_counts) {
            setDraftsCount(summary.tab_counts.drafts);
            setTabTotals({
              all: summary.tab_counts.all,
              pending: summary.tab_counts.pending,
              delayed: summary.tab_counts.delayed,
              ready: summary.tab_counts.ready,
              drafts: summary.tab_counts.drafts,
            });
            return;
          }
        } catch {
          // fallback legado abaixo
        }
      }

      if (!active) return;

      api.listarRascunhos().then((drafts) => {
        if (active) {
          const len = drafts.length || 0;
          setDraftsCount(len);
          setTabTotals((prev) => ({ ...prev, drafts: len }));
        }
      }).catch(() => {});

      if (typeof api.getOrdersPaginated === 'function') {
        api.getOrdersPaginated(1, 1, undefined, undefined, undefined, undefined, undefined, true)
          .then((res) => {
            if (active && res && typeof res.total === 'number') {
              setTabTotals((prev) => ({ ...prev, ready: res.total }));
            }
          })
          .catch(() => {});
      }

      api.getPendingOrdersLight().then((pendingList) => {
        if (active && Array.isArray(pendingList)) {
          const pCount = pendingList.filter((o) => !o.pronto && !o.rascunho).length;
          const dCount = pendingList.filter((o) => {
            const isOverdue = calcOrderUrgency(o.data_entrega ?? null).type === 'overdue';
            return isOverdue && !o.pronto && !o.rascunho;
          }).length;
          setTabTotals((prev) => ({
            ...prev,
            pending: pCount,
            delayed: dCount,
          }));
        }
      }).catch(() => {});
    };

    void loadSummaryCounts();

    return () => { active = false; };
  }, []);

  // Contadores das tabs: permanecem ESTÁVEIS nos totais reais da categoria
  // NÃO sofrem mutação quando o usuário busca clientes ou aplica filtros locais
  const filterCounts = useMemo(() => {
    const drafts = tabTotals.drafts ?? draftsCount ?? orders.filter((o) => o.rascunho).length;
    const pending = tabTotals.pending ?? orders.filter((o) => !o.pronto && !o.rascunho).length;
    const delayed = tabTotals.delayed ?? orders.filter((o) => {
      const isOverdue = calcOrderUrgency(o.data_entrega ?? null).type === 'overdue';
      return isOverdue && !o.pronto && !o.rascunho;
    }).length;
    const ready = tabTotals.ready ?? orders.filter((o) => o.pronto && !o.rascunho).length;
    const all = tabTotals.all ?? (
      (tabTotals.ready !== undefined && tabTotals.pending !== undefined)
        ? tabTotals.ready + tabTotals.pending
        : (totalOrders || orders.length)
    );

    return { drafts, pending, ready, delayed, all };
  }, [tabTotals, draftsCount, orders, totalOrders]);

  // Tipos de produção detectados dinamicamente nos dados carregados
  const derivedTiposProducao = useMemo(() => {
    const typesMap = new Map<string, string>();

    // 0. Incluir tipos padrão (fallback fixo)
    TIPOS_PRODUCAO_DEFAULT.forEach(t => {
      typesMap.set(t.value.toLowerCase(), t.label);
    });

    // 1. Incluir tipos vindos da API de recursos
    tiposProducao.forEach(t => {
      if (t.value) typesMap.set(t.value.toLowerCase(), t.label);
    });

    // 2. Fallback: extrair tipos dos pedidos atualmente na lista
    orders.forEach(order => {
      order.items?.forEach(item => {
        if (item.tipo_producao) {
          const val = item.tipo_producao.toLowerCase().trim();
          if (val && !typesMap.has(val)) {
            // Capitaliza o label para ficar bonito
            const label = val.charAt(0).toUpperCase() + val.slice(1);
            typesMap.set(val, label);
          }
        }
      });
    });

    return Array.from(typesMap.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [tiposProducao, orders]);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const { toast } = useToast();
  const closeStatusConfirmModal = useCallback(() => {
    ({ show: false, pedidoId: 0, campo: '', novoValor: false, nomeSetor: '' });
  }, []);

  const isAnyDialogOpen = useModalStore(state => state.isAnyModalOpen()) || isBulkPreviewOpen;

  // REMOVIDO: subscribeToOrderEvents duplicado
  // useOrderAutoSync já gerencia todas as atualizações via WebSocket
  // Não precisamos de uma segunda assinatura que cria conexões duplicadas

  // Carregar dados para filtros (vendedores + designers + formas de envio)
  useEffect(() => {
    let isMounted = true;
    const loadFilterData = async () => {
      try {
        const [vendedoresData, designersData, formasEnvioData, tiposProducaoData] = await Promise.all([
          api.getVendedoresAtivos(),
          api.getDesignersAtivos(),
          api.getFormasEnvioAtivas(),
          api.getTiposProducaoAtivos(),
        ]);
        if (!isMounted) {
          return;
        }
        setVendedores(vendedoresData);
        setDesigners(designersData);
        setFormasEnvio(formasEnvioData);
        setTiposProducao(tiposProducaoData);
      } catch (error) {
        if (isMounted) {
          logger.error('Erro ao carregar dados para filtros:', error);
        }
      }
    };

    loadFilterData();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const mergedCidades = Array.from(
      new Set([
        ...summaryCidades.map((cidade) => cidade.trim()).filter(Boolean),
        ...orders
          .map((order) => order.cidade_cliente?.trim())
          .filter((cidade): cidade is string => Boolean(cidade)),
      ])
    ).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    setCidades(mergedCidades);
  }, [orders, summaryCidades]);

  const extractErrorMessage = (error: unknown): string => {
    if (error instanceof Error) {
      return error.message;
    }
    if (typeof error === 'string') {
      return error;
    }
    if (error && typeof error === 'object' && 'message' in error) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') {
        return message;
      }
    }
    return '';
  };

  const isSessionError = (message: string) => {
    if (!message) {
      return false;
    }
    const normalized = message.toLowerCase();
    return normalized.includes('sessão inválida') || normalized.includes('sessão expirada');
  };

  const prevFilterRef = useRef(productionStatusFilter);
  const prevServerQueryKeyRef = useRef<string>(orderListCache.lastServerQueryKey);

  const loadOrders = useCallback(async (forceRefresh: boolean = false) => {
    const hasSearch = Boolean(activeSearchTerm && activeSearchTerm.trim().length > 0);
    // Filtros avançados agora são enviados diretamente aos índices do backend (m007)
    const hasClientSideOnlyFilters =
      selectedStatuses.length > 0 ||
      Boolean(selectedVendedor) ||
      Boolean(selectedDesigner) ||
      Boolean(selectedCidade) ||
      Boolean(selectedFormaEnvio) ||
      Boolean(selectedTipoProducao);

    const serverExtraFilters = hasClientSideOnlyFilters
      ? {
          vendedor: selectedVendedor || undefined,
          designer: selectedDesigner || undefined,
          cidade_cliente: selectedCidade || undefined,
          forma_envio: selectedFormaEnvio || undefined,
          etapas: selectedStatuses.length > 0 ? selectedStatuses : undefined,
        }
      : undefined;

    const isFrontendPaginated =
      hasClientSideOnlyFilters ||
      productionStatusFilter === 'pending' ||
      productionStatusFilter === 'delayed' ||
      productionStatusFilter === 'drafts';

    const serverQueryKey = JSON.stringify({
      productionStatusFilter,
      dateFrom,
      dateTo,
      activeSearchTerm: activeSearchTerm || undefined,
      hasClientSideOnlyFilters,
      selectedStatuses,
      selectedVendedor: selectedVendedor || undefined,
      selectedDesigner: selectedDesigner || undefined,
      selectedCidade: selectedCidade || undefined,
      selectedFormaEnvio: selectedFormaEnvio || undefined,
      selectedTipoProducao: selectedTipoProducao || undefined,
      page: isFrontendPaginated ? 1 : page,
      rowsPerPage: isFrontendPaginated ? undefined : rowsPerPage,
    });

    const currentStoreState = useOrderStore.getState();
    const currentOrders = currentStoreState.orders;
    const isSameQuery = serverQueryKey === prevServerQueryKeyRef.current && currentOrders.length > 0;
    const isCacheFresh = Date.now() - currentStoreState.orderListCache.lastFetchTime < 15000;

    // Se a query pro backend for EXATAMENTE a mesma, já temos dados e o cache é recente (< 15s), evita requisição
    if (!forceRefresh && isSameQuery && isCacheFresh) {
      logger.debug('[OrderList] Renderização 0ms via cache em memória (dados recentes)');
      return;
    }
    prevServerQueryKeyRef.current = serverQueryKey;

    const isChangingTab = prevFilterRef.current !== productionStatusFilter;
    if (isChangingTab) {
      setLoading(true);
      prevFilterRef.current = productionStatusFilter;
    } else if (currentOrders.length === 0) {
      setLoading(true);
    }
    try {
      const currentPage = page;
      const currentPageSize = rowsPerPage;

      if (productionStatusFilter === 'all') {
        if (hasClientSideOnlyFilters) {
          const paginatedData = await api.getOrdersPaginatedForTable(
            1,
            200,
            undefined, // status - todos
            activeSearchTerm || undefined,
            dateFrom || undefined,
            dateTo || undefined,
            selectedTipoProducao || undefined,
            undefined,
            undefined,
            serverExtraFilters
          );
          setOrders(paginatedData.orders);
          setTotalPages(Math.ceil(paginatedData.orders.length / currentPageSize) || 1);
          setTotalOrders(paginatedData.total || paginatedData.orders.length);
        } else {
          const paginatedData = await api.getOrdersPaginatedForTable(
            currentPage + 1,
            currentPageSize,
            undefined, // status - todos
            activeSearchTerm || undefined,
            dateFrom || undefined,
            dateTo || undefined
          );
          setOrders(paginatedData.orders);
          setTotalPages(paginatedData.total_pages);
          setTotalOrders(paginatedData.total);
          if (!hasSearch && !dateFrom && !dateTo && !hasClientSideOnlyFilters) {
            setTabTotals((prev) => ({ ...prev, all: paginatedData.total }));
          }
        }
      } else if (productionStatusFilter === 'pending' || productionStatusFilter === 'delayed') {
        let all;
        if (hasSearch || hasClientSideOnlyFilters || dateFrom || dateTo) {
          const paginated = await api.getOrdersPaginatedForTable(
            1,
            200,
            undefined, // status
            activeSearchTerm || undefined, // cliente / ID
            dateFrom || undefined,
            dateTo || undefined,
            selectedTipoProducao || undefined,
            false, // is_pronto = false
            undefined,
            {
              ...serverExtraFilters,
              ...(productionStatusFilter === 'delayed' ? { overdue: true } : {}),
            }
          );
          all = paginated.orders;
        } else {
          all = await api.getPendingOrdersLight();
          const pendingCount = all.filter((o) => !o.pronto && !o.rascunho).length;
          const delayedCount = all.filter((o) => {
            const isOverdue = calcOrderUrgency(o.data_entrega ?? null).type === 'overdue';
            return isOverdue && !o.pronto && !o.rascunho;
          }).length;
          setTabTotals((prev) => ({
            ...prev,
            pending: pendingCount,
            delayed: delayedCount,
          }));
        }
        logger.debug('[OrderList] carregamento de pedidos pendentes/atrasados concluído:', {
          ordersLength: all.length,
        });
        setOrders(all);
        setTotalPages(Math.ceil(all.length / currentPageSize) || 1);
        setTotalOrders(all.length);
      } else if (dateFrom || dateTo) {
        if (hasClientSideOnlyFilters) {
          const paginatedData = await api.getOrdersPaginatedForTable(
            1,
            200,
            undefined, // status
            activeSearchTerm || undefined, // cliente
            dateFrom || undefined, // data_inicio
            dateTo || undefined, // data_fim
            selectedTipoProducao || undefined,
            undefined,
            undefined,
            serverExtraFilters
          );
          setOrders(paginatedData.orders);
          setTotalPages(Math.ceil(paginatedData.orders.length / currentPageSize) || 1);
          setTotalOrders(paginatedData.total || paginatedData.orders.length);
        } else {
          const paginatedData = await api.getOrdersPaginatedForTable(
            currentPage + 1,
            currentPageSize,
            undefined,
            activeSearchTerm || undefined,
            dateFrom || undefined,
            dateTo || undefined
          );
          setOrders(paginatedData.orders);
          setTotalPages(paginatedData.total_pages);
          setTotalOrders(paginatedData.total);
        }
      } else if (productionStatusFilter === 'ready') {
        if (hasClientSideOnlyFilters) {
          const paginatedData = await api.getOrdersPaginatedForTable(
            1,
            200,
            undefined, // status
            activeSearchTerm || undefined, // cliente
            dateFrom || undefined, // data_inicio
            dateTo || undefined, // data_fim
            selectedTipoProducao || undefined,
            true, // is_pronto = true
            undefined,
            serverExtraFilters
          );
          setOrders(paginatedData.orders);
          setTotalPages(Math.ceil(paginatedData.orders.length / currentPageSize) || 1);
          setTotalOrders(paginatedData.total || paginatedData.orders.length);
        } else {
          const paginatedData = await api.getOrdersPaginatedForTable(
            currentPage + 1,
            currentPageSize,
            undefined,
            activeSearchTerm || undefined,
            dateFrom || undefined,
            dateTo || undefined,
            undefined,
            true // is_pronto = true
          );
          setOrders(paginatedData.orders);
          setTotalPages(paginatedData.total_pages);
          setTotalOrders(paginatedData.total);
          if (!hasSearch && !dateFrom && !dateTo && !hasClientSideOnlyFilters) {
            setTabTotals((prev) => ({ ...prev, ready: paginatedData.total }));
          }
        }
      } else if (productionStatusFilter === 'drafts') {
        const drafts = await api.listarRascunhos();
        const draftsMarked = drafts.map((d) => ({ ...d, rascunho: true }));
        setOrders(draftsMarked);
        setDraftsCount(draftsMarked.length);
        setTabTotals((prev) => ({ ...prev, drafts: draftsMarked.length }));
        setTotalPages(Math.ceil(draftsMarked.length / currentPageSize) || 1);
        setTotalOrders(draftsMarked.length);
      }

      setOrderListCache({
        lastServerQueryKey: serverQueryKey,
        lastFetchTime: Date.now(),
      });

      // Carregar logs de impressão em segundo plano para badges (não bloqueia a renderização)
      api.getAllLogs(200).then((logs) => {
        const printedIds = new Set(logs.map((log) => log.pedido_id));
        setPrintedOrderIds(printedIds);
      }).catch((logErr) => {
        logger.error('[OrderList] Erro ao carregar logs para badges:', logErr);
      });
    } catch (error) {
      const message = extractErrorMessage(error);
      if (isSessionError(message)) {
        toast({
          title: 'Sessão expirada',
          description: 'Faça login novamente para continuar.',
          variant: 'destructive',
        });
        logger.error('Session error while loading orders:', error);
        logout();
        navigate('/login', { replace: true });
      } else {
        toast({
          title: 'Erro',
          description: 'Não foi possível carregar os pedidos.',
          variant: 'destructive',
        });
        logger.error('Error loading orders:', error);
      }
    } finally {
      setLoading(false);
    }
  }, [
    dateFrom,
    dateTo,
    page,
    rowsPerPage,
    productionStatusFilter,
    activeSearchTerm, // Usar activeSearchTerm (busca só após clicar no botão)
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    selectedFormaEnvio,
    selectedTipoProducao,
    setOrderListCache,
    toast,
    logout,
    navigate,
  ]);

  // Configurar sincronização automática via eventos (DEPOIS de loadOrders estar definido)
  useOrderAutoSync({
    orders,
    setOrders,
    removeOrder,
    updateOrder,
    loadOrders,
  });

  // Auto-refresh suave (fallback) a cada 30s apenas quando o WebSocket não estiver conectado.
  // Não executa enquanto modais estiverem abertos para evitar qualquer sensação de "piscada".
  useAutoRefresh(async () => {
    if (isAnyDialogOpen || ordersSocket.getCurrentStatus().isConnected) {
      return;
    }
    await loadOrders(true);
  }, 30000);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // Escutar evento global de atualização suave (Ctrl+R)
  useEffect(() => {
    const handleSoftRefresh = () => {
      loadOrders(true);
    };
    window.addEventListener('sgp:soft-refresh', handleSoftRefresh);
    return () => window.removeEventListener('sgp:soft-refresh', handleSoftRefresh);
  }, [loadOrders]);

  // Recarregar pedidos APENAS quando o modal de visualização transicionar de aberto para fechado
  const viewModalOpen = useModalStore((state) => state.viewModalOpen);
  const wasViewModalOpenRef = useRef(viewModalOpen);
  useEffect(() => {
    if (wasViewModalOpenRef.current && !viewModalOpen) {
      const timeoutId = setTimeout(() => {
        logger.debug('[OrderList] Modal fechado, revalidando pedidos silenciosamente...');
        loadOrders(true);
      }, 100);
      wasViewModalOpenRef.current = viewModalOpen;
      return () => clearTimeout(timeoutId);
    }
    wasViewModalOpenRef.current = viewModalOpen;
  }, [viewModalOpen, loadOrders]);

  // Revalidar pedidos silenciosamente quando a aba/janela ganha foco
  useEffect(() => {
    const handleFocus = () => {
      logger.debug('[OrderList] Foco na janela detectado, revalidando lista silenciosamente...');
      loadOrders();
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [loadOrders]);

  // Resetar para página 0 apenas quando filtros mudarem após a montagem inicial (preserva página restaurada do cache)
  const hasMountedFilterEffectRef = useRef(false);
  useEffect(() => {
    if (!hasMountedFilterEffectRef.current) {
      hasMountedFilterEffectRef.current = true;
      return;
    }
    setPage(0);
  }, [
    productionStatusFilter,
    dateFrom,
    dateTo,
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    activeSearchTerm,
    rowsPerPage,
  ]);

  const handleEdit = (order: OrderWithItems) => {
    // Navegar para a página de edição completa usando a nova rota
    // Como o Dashboard está em /dashboard/*, precisamos incluir o prefixo
    navigate(`/dashboard/pedido/editar/${order.id}`);
  };

  const handleViewOrder = (order: OrderWithItems) => {
    openViewModal(order);
  };

  const handleDeleteClick = (orderId: number) => {
    openDeleteModal(orderId);
  };

  const handleDuplicateClick = (order: OrderWithItems) => {
    openDuplicateModal(order);
  };

  const [omieNfOrder, setOmieNfOrder] = useState<OrderWithItems | null>(null);
  const [canEmitirNf, setCanEmitirNf] = useState<boolean>(Boolean(isAdmin));

  useEffect(() => {
    let active = true;
    if (isAdmin) {
      setCanEmitirNf(true);
    }
    if (typeof api.getOmieNfPermissoes === 'function') {
      api
        .getOmieNfPermissoes()
        .then((res) => {
          if (active && typeof res?.can_emitir_nf === 'boolean') {
            setCanEmitirNf(res.can_emitir_nf);
          }
        })
        .catch(() => {
          if (active) setCanEmitirNf(Boolean(isAdmin));
        });
    }
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const handleCreateReplacementClick = (order: OrderWithItems) => {
    openReplacementModal(order);
  };

  const handleEmitirNfClick = (order: OrderWithItems) => {
    setOmieNfOrder(order);
  };

  // Função para lidar com ordenação
  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  // Função para obter ícone de ordenação
  const getSortIcon = (column: string) => {
    if (sortColumn !== column) {
      return null;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 ml-1" />
    ) : (
      <ArrowDown className="h-3 w-3 ml-1" />
    );
  };

  // Função para executar busca
  const handleSearch = () => {
    logger.debug('[OrderList] handleSearch chamado com termo:', searchTerm);
    setActiveSearchTerm(searchTerm.trim());
    setPage(0); // Resetar para primeira página
  };

  // Busca automática suave com debounce (450ms)
  useEffect(() => {
    const handler = setTimeout(() => {
      const trimmed = searchTerm.trim();
      // Não dispara busca no backend com apenas 1 caractere para evitar sobrecarga de digitação
      if (trimmed.length === 0 || trimmed.length >= 2) {
        if (trimmed !== activeSearchTerm) {
          setActiveSearchTerm(trimmed);
          setPage(0);
        }
      }
    }, 450);
    return () => clearTimeout(handler);
  }, [searchTerm, activeSearchTerm]);

  // Função para limpar todos os filtros
  const clearAllFilters = () => {
    setSelectedStatuses([]);
    setSelectedVendedor('');
    setSelectedDesigner('');
    setSelectedCidade('');
    setSelectedFormaEnvio('');
    setSearchTerm('');
    setActiveSearchTerm('');
    setDateFrom('');
    setDateTo('');
    setProductionStatusFilter('pending');
  };

  // Formatar data para exibição
  const formatDateFilter = (date: string) => {
    if (!date) return '';
    const [year, month, day] = date.split('-');
    return `${day}/${month}/${year}`;
  };

  // Verificar se um pedido é de reposição
  const isReplacementOrder = (order: OrderWithItems): boolean => {
    return (
      order.observacao?.includes('[REPOSIÇÃO]') ||
      order.observacao?.includes('[REPOSICAO]') ||
      false
    );
  };

  // Remover zeros à esquerda do número do pedido
  const formatOrderNumber = (numero: string | number | null | undefined, id: number): string => {
    if (numero) {
      // Converte para string e remove zeros à esquerda, mantém o valor original se for 0
      const numStr = String(numero).replace(/^0+/, '');
      return numStr || '0';
    }
    return String(id);
  };

  // Calcular estado de urgência do pedido baseado na data de entrega
  const getOrderUrgency = useCallback((dataEntrega: string | null | undefined) => calcOrderUrgency(dataEntrega), []);

  // Obter lista de filtros ativos para exibição
  const activeFiltersList = useMemo(() => {
    const filters: Array<{ label: string; onRemove: () => void }> = [];

    if (productionStatusFilter !== 'pending') {
      const statusLabels: Record<string, string> = {
        ready: 'Prontos',
        delayed: 'Atrasados',
        drafts: 'Rascunhos',
        all: 'Todos',
      };
      filters.push({
        label: statusLabels[productionStatusFilter] || 'Todos',
        onRemove: () => setProductionStatusFilter('pending'),
      });
    }

    if (dateFrom || dateTo) {
      const dateLabel =
        dateFrom && dateTo
          ? `${formatDateFilter(dateFrom)} a ${formatDateFilter(dateTo)}`
          : dateFrom
            ? `A partir de ${formatDateFilter(dateFrom)}`
            : `Até ${formatDateFilter(dateTo)}`;
      filters.push({
        label: `Período: ${dateLabel}`,
        onRemove: () => {
          setDateFrom('');
          setDateTo('');
        },
      });
    }

    if (activeSearchTerm) {
      filters.push({
        label: `Busca: "${activeSearchTerm}"`,
        onRemove: () => {
          setActiveSearchTerm('');
          setSearchTerm('');
        },
      });
    }

    selectedStatuses.forEach((status) => {
      const statusLabels: Record<string, string> = {
        financeiro: 'Financeiro',
        conferencia: 'Conferência',
        sublimacao: 'Sublimação',
        costura: 'Costura',
        expedicao: 'Expedição',
        pronto: 'Pronto',
      };
      filters.push({
        label: statusLabels[status] || status,
        onRemove: () => setSelectedStatuses(selectedStatuses.filter((s) => s !== status)),
      });
    });

    if (selectedVendedor) {
      filters.push({
        label: `Vendedor: ${selectedVendedor}`,
        onRemove: () => setSelectedVendedor(''),
      });
    }

    if (selectedDesigner) {
      filters.push({
        label: `Designer: ${selectedDesigner}`,
        onRemove: () => setSelectedDesigner(''),
      });
    }

    if (selectedCidade) {
      filters.push({
        label: `Cidade: ${selectedCidade}`,
        onRemove: () => setSelectedCidade(''),
      });
    }

    if (selectedFormaEnvio) {
      filters.push({
        label: `Forma de Envio: ${selectedFormaEnvio}`,
        onRemove: () => setSelectedFormaEnvio(''),
      });
    }

    return filters;
  }, [
    productionStatusFilter,
    dateFrom,
    dateTo,
    activeSearchTerm,
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    selectedFormaEnvio,
  ]);

  // Contar filtros ativos
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (selectedStatuses.length > 0) count++;
    if (selectedVendedor) count++;
    if (selectedDesigner) count++;
    if (selectedCidade) count++;
    if (selectedFormaEnvio) count++;
    if (activeSearchTerm) count++;
    if (dateFrom || dateTo) count++;
    return count;
  }, [
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    selectedFormaEnvio,
    activeSearchTerm,
    dateFrom,
    dateTo,
  ]);

  // Filtros exclusivos do frontend (designer/vendedor/cidade/status checkbox)
  const hasClientSideOnlyFilters =
    selectedStatuses.length > 0 ||
    Boolean(selectedVendedor) ||
    Boolean(selectedDesigner) ||
    Boolean(selectedCidade) ||
    Boolean(selectedFormaEnvio) ||
    Boolean(selectedTipoProducao);

  // Paginação direta no backend para prontos, todos e datas (apenas pending, delayed e drafts usam paginação local no frontend)
  const isBackendPaginated =
    !hasClientSideOnlyFilters &&
    productionStatusFilter !== 'pending' &&
    productionStatusFilter !== 'delayed' &&
    productionStatusFilter !== 'drafts';

  // Salvaguarda: Se não for admin, forçar visão de tabela
  useEffect(() => {
    if (!isAdmin && viewMode === 'pipeline') {
      setViewMode('table');
    }
  }, [isAdmin, viewMode]);


  const filterConfigs = useMemo(() => ({
    activeSearchTerm,
    isBackendPaginated,
    dateFrom,
    dateTo,
    productionStatusFilter,
    selectedStatuses,
    selectedVendedor,
    selectedDesigner,
    selectedCidade,
    selectedFormaEnvio,
    selectedTipoProducao,
    sortColumn,
    sortDirection,
    isAdmin,
    isImpressaoUser
  }), [
    activeSearchTerm, isBackendPaginated, dateFrom, dateTo, productionStatusFilter,
    selectedStatuses, selectedVendedor, selectedDesigner, selectedCidade,
    selectedFormaEnvio, selectedTipoProducao, sortColumn, sortDirection,
    isAdmin, isImpressaoUser
  ]);

  const { filteredOrders } = useFilterWorker(orders, filterConfigs);

  // Efeito adicional: Log
  useEffect(() => {
    logger.debug('[OrderList] Async Worker Filtering Concluded - length:', filteredOrders?.length || 0);
  }, [filteredOrders]);

  // Calcular total de páginas baseado nos pedidos filtrados
  const totalPagesFiltered = useMemo(() => {
    return Math.ceil(filteredOrders.length / rowsPerPage) || 1;
  }, [filteredOrders.length, rowsPerPage]);

  useEffect(() => {
    if (selectedOrderIdsForPrint.length > 0) {
      const validIds = selectedOrderIdsForPrint.filter((id) =>
        filteredOrders.some((order) => order.id === id)
      );
      if (validIds.length !== selectedOrderIdsForPrint.length) {
        setSelectedOrderIdsForPrint(validIds);
      }
    }
  }, [filteredOrders, selectedOrderIdsForPrint]);

  useEffect(() => {
    const maxPage = isBackendPaginated ? totalPages - 1 : totalPagesFiltered - 1;
    if (page > maxPage) {
      setPage(Math.max(0, maxPage));
    }
  }, [
    totalPages,
    totalPagesFiltered,
    page,
    dateFrom,
    dateTo,
    productionStatusFilter,
    isBackendPaginated,
  ]);

  // Para pedidos com filtros de data, pendentes, prontos e 'all' com paginação, usar dados do backend
  // A paginação já foi feita no backend, então retornar os pedidos diretamente
  const paginatedOrders = useMemo(() => {
    logger.debug('[OrderList] paginatedOrders - orders.length:', orders.length);
    logger.debug('[OrderList] paginatedOrders - filteredOrders.length:', filteredOrders.length);
    logger.debug('[OrderList] paginatedOrders - isBackendPaginated:', isBackendPaginated);
    logger.debug('[OrderList] paginatedOrders - page:', page, 'rowsPerPage:', rowsPerPage);

    if (isBackendPaginated) {
      // Mesmo com paginação do backend, aplicar ordenação local se houver
      if (sortColumn) {
        let sorted = [...orders];
        sorted = sorted.sort((a, b) => {
          let aValue: string | number | boolean = '';
          let bValue: string | number | boolean = '';

          switch (sortColumn) {
            case 'id':
              aValue = a.id;
              bValue = b.id;
              break;
            case 'cliente':
              aValue = (a.cliente || a.customer_name || '').toLowerCase();
              bValue = (b.cliente || b.customer_name || '').toLowerCase();
              break;
            case 'data_entrega':
              aValue = a.data_entrega ? new Date(a.data_entrega).getTime() : 0;
              bValue = b.data_entrega ? new Date(b.data_entrega).getTime() : 0;
              break;
            case 'prioridade':
              aValue = a.prioridade === 'ALTA' ? 1 : 0;
              bValue = b.prioridade === 'ALTA' ? 1 : 0;
              break;
            case 'cidade':
              aValue = (a.cidade_cliente || '').toLowerCase();
              bValue = (b.cidade_cliente || '').toLowerCase();
              break;
            default:
              return 0;
          }

          if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1;
          if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1;
          return 0;
        });
        const result = sorted;
        logger.debug('[OrderList] paginatedOrders - resultado (backend com sort):', result.length);
        return result;
      }

      if (isAdmin) {
        // Ordenação padrão para admin na página atual do backend
        const result = [...orders].sort((a, b) => {
          // 1. Financeiro (false primeiro)
          if (a.financeiro !== b.financeiro) {
            return a.financeiro ? 1 : -1;
          }
          // 2. Prioridade (ALTA primeiro)
          if (a.prioridade !== b.prioridade) {
            return a.prioridade === 'ALTA' ? -1 : 1;
          }
          // 3. ID (descendente)
          return (b.id || 0) - (a.id || 0);
        });
        logger.debug(
          '[OrderList] paginatedOrders - resultado (backend com priority sort):',
          result.length
        );
        return result;
      }

      if (isImpressaoUser) {
        // Usuário impressao: na página atual, pedidos sem Impressão primeiro, depois prioridade ALTA, depois ID desc
        const result = [...orders].sort((a, b) => {
          const aPendente = a.sublimacao !== true;
          const bPendente = b.sublimacao !== true;
          if (aPendente !== bPendente) {
            return aPendente ? -1 : 1;
          }
          if (a.prioridade !== b.prioridade) {
            return a.prioridade === 'ALTA' ? -1 : 1;
          }
          return (b.id || 0) - (a.id || 0);
        });
        logger.debug(
          '[OrderList] paginatedOrders - resultado (backend impressao sort):',
          result.length
        );
        return result;
      }

      const result = orders; // orders já vem paginado do backend
      logger.debug('[OrderList] paginatedOrders - resultado (backend):', result.length);
      return result;
    }
    // Paginação local (permite filtros avançados funcionarem em pending/ready/all quando necessário)
    const startIndex = page * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;
    const result = filteredOrders.slice(startIndex, endIndex);
    logger.debug(
      '[OrderList] paginatedOrders - resultado (frontend):',
      result.length,
      'slice:',
      startIndex,
      '-',
      endIndex
    );
    return result;
  }, [
    orders,
    filteredOrders,
    page,
    rowsPerPage,
    isBackendPaginated,
    sortColumn,
    sortDirection,
    isAdmin,
    isImpressaoUser,
  ]);

  // Handlers para painel lateral - DESABILITADO
  // const handleOpenContextPanel = (order: OrderWithItems) => {
  //   setSelectedOrder(order);
  //   setContextPanelOpen(true);
  //   const index = paginatedOrders.findIndex(o => o.id === order.id);
  //   if (index >= 0) {
  //     setSelectedOrderIndex(index);
  //   }
  // };

  // const handleCloseContextPanel = () => {
  //   setContextPanelOpen(false);
  //   setSelectedOrderIndex(null);
  // };

  // Navegação por teclado (setas)
  const handleNavigateUp = useCallback(() => {
    if (paginatedOrders.length === 0) return;

    const currentIndex = selectedOrderIndex ?? 0;
    const newIndex = currentIndex > 0 ? currentIndex - 1 : paginatedOrders.length - 1;
    setSelectedOrderIndex(newIndex);

    const order = paginatedOrders[newIndex];
    if (order) {
      setSelectedOrder(order);
    }
  }, [paginatedOrders, selectedOrderIndex, setSelectedOrder]);

  const handleNavigateDown = useCallback(() => {
    if (paginatedOrders.length === 0) return;

    const currentIndex = selectedOrderIndex ?? -1;
    const newIndex = currentIndex < paginatedOrders.length - 1 ? currentIndex + 1 : 0;
    setSelectedOrderIndex(newIndex);

    const order = paginatedOrders[newIndex];
    if (order) {
      setSelectedOrder(order);
    }
  }, [paginatedOrders, selectedOrderIndex, setSelectedOrder]);
  const handlePrintSelected = async () => {
    if (selectedOrderIdsForPrint.length === 0) {
      return;
    }

    const ordersToPrint = orders.filter((order) => selectedOrderIdsForPrint.includes(order.id));

    if (ordersToPrint.length === 0) {
      toast({
        title: 'Aviso',
        description: 'Não foi possível localizar os pedidos selecionados.',
        variant: 'warning',
      });
      setSelectedOrderIdsForPrint([]);
      return;
    }

    await printSelectedOrders(ordersToPrint);
  };

  const handlePrintIndividual = async (orderId: number) => {
    const orderToPrint = orders.find((o) => o.id === orderId);
    if (orderToPrint) {
      await printSelectedOrders([orderToPrint]);
    }
  };

  const printSelectedOrders = async (ordersToPrint: OrderWithItems[]) => {
    try {
      logger.info(`[OrderList] Iniciando impressão em lote para ${ordersToPrint.length} pedidos`);
      setIsBulkGenerating(true);
      toast({
        title: 'Preparando impressão',
        description: 'Gerando preview dos pedidos selecionados...',
      });

      const { blob, filename } = await generateMultipleOrdersPdfBlob(ordersToPrint);

      setBulkPdfBlob(blob);
      setBulkPdfFilename(filename);
      setIsBulkPreviewOpen(true);

      toast({
        title: 'Preview gerado',
        description: 'A pré-visualização está pronta.',
      });
    } catch (error) {
      logger.error('Erro ao gerar preview em lote:', error);
      toast({
        title: 'Erro',
        description: 'Não foi possível gerar a pré-visualização.',
        variant: 'destructive',
      });
    } finally {
      setIsBulkGenerating(false);
    }
  };

  // Atalhos de teclado - precisa estar depois de todos os handlers
  const shortcuts: KeyboardShortcut[] = useMemo(
    () => [
      {
        key: 'n',
        ctrl: true,
        action: () => navigate('/dashboard/pedido/novo'),
        description: 'Novo pedido',
      },
      {
        key: 'f',
        ctrl: true,
        action: () => searchInputRef.current?.focus(),
        description: 'Focar busca',
      },
      {
        key: '/',
        action: () => searchInputRef.current?.focus(),
        description: 'Focar busca',
      },
      {
        key: 'ArrowUp',
        action: () => {
          // Verificação em tempo real: não navegar se houver dialog aberto
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          handleNavigateUp();
        },
        description: 'Navegar para cima',
      },
      {
        key: 'ArrowDown',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          handleNavigateDown();
        },
        description: 'Navegar para baixo',
      },
      {
        key: 'v',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          if (selectedOrder) {
            handleViewOrder(selectedOrder);
          }
        },
        description: 'Visualizar pedido',
        enabled: selectedOrder !== null,
      },
      {
        key: 'Enter',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          if (selectedOrder) {
            handleViewOrder(selectedOrder);
          }
        },
        description: 'Confirmar modal / visualizar pedido',
        enabled: selectedOrder !== null,
      },
      {
        key: 'e',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          if (selectedOrder) {
            handleEdit(selectedOrder);
          }
        },
        description: 'Editar pedido',
        enabled: selectedOrder !== null,
      },
      {
        key: 'd',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          if (selectedOrder && isAdmin) {
            handleDeleteClick(selectedOrder.id);
          }
        },
        description: 'Deletar pedido',
        enabled: selectedOrder !== null && isAdmin,
      },
      {
        key: 'p',
        action: () => {
          if (selectedOrder) {
            setSelectedOrderIdsForPrint([selectedOrder.id]);
            setTimeout(() => handlePrintSelected(), 100);
          }
        },
        description: 'Imprimir ficha',
        enabled: selectedOrder !== null,
      },
      {
        key: '/',
        action: () => {
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        },
        description: 'Focar na busca de pedidos',
      },
      {
        key: 'Escape',
        action: () => {
          // Painel lateral desabilitado
          // if (contextPanelOpen) {
          //   handleCloseContextPanel();
          // } else
          if (shortcutsModalOpen) {
            setShortcutsModalOpen(false);
          } else {
            useModalStore.getState().closeAllModals();
          }
        },
        description: 'Fechar modal',
      },
      {
        key: '?',
        action: () => setShortcutsModalOpen(true),
        description: 'Ver atalhos',
      },
    ],
    [
      navigate,
      shortcutsModalOpen,
      closeStatusConfirmModal,
      handleNavigateUp,
      handleNavigateDown,
      selectedOrder,
      isAnyDialogOpen,
      isAdmin,
      handleEdit,
      handleDeleteClick,
      handleViewOrder,
      handlePrintSelected,
      setSelectedOrderIdsForPrint,
    ]
  );

  useKeyboardShortcuts(shortcuts);

  const toggleStageHeaderFilter = useCallback((statusValue: string) => {
    setSelectedStatuses((prev) =>
      prev.includes(statusValue)
        ? prev.filter((s) => s !== statusValue)
        : [...prev, statusValue]
    );
    setPage(0);
  }, []);

  const getLocalIsoDate = useCallback((offsetDays = 0): string => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const applyQuickDateRange = useCallback(
    (preset: 'today' | 'tomorrow' | 'week') => {
      const todayIso = getLocalIsoDate(0);
      const tomorrowIso = getLocalIsoDate(1);
      const weekIso = getLocalIsoDate(7);

      const targetFrom = preset === 'tomorrow' ? tomorrowIso : todayIso;
      const targetTo =
        preset === 'today' ? todayIso : preset === 'tomorrow' ? tomorrowIso : weekIso;

      if (dateFrom === targetFrom && dateTo === targetTo) {
        setDateFrom('');
        setDateTo('');
      } else {
        setDateFrom(targetFrom);
        setDateTo(targetTo);
      }
      setPage(0);
    },
    [dateFrom, dateTo, getLocalIsoDate]
  );

  const [isBulkUpdatingStatus, setIsBulkUpdatingStatus] = useState(false);

  const handleBulkStageUpdate = useCallback(
    async (
      field: 'financeiro' | 'conferencia' | 'sublimacao' | 'costura' | 'expedicao',
      label: string
    ) => {
      if (field === 'financeiro' && !isAdmin) {
        toast({
          title: 'Acesso negado',
          description: 'Somente administradores podem liberar o Financeiro.',
          variant: 'destructive',
        });
        return;
      }

      const targetOrders = paginatedOrders.filter((o) =>
        selectedOrderIdsForPrint.includes(o.id)
      );
      if (targetOrders.length === 0) return;

      const eligibleOrders = targetOrders.filter((o) => {
        if (Boolean(o[field])) return false; // Já concluído
        if (field !== 'financeiro' && !o.financeiro) return false; // Requer liberação financeira
        return true;
      });

      if (eligibleOrders.length === 0) {
        toast({
          title: 'Nenhum pedido elegível',
          description:
            field !== 'financeiro'
              ? `Os pedidos selecionados já estão com ${label} concluído ou aguardam liberação do Financeiro.`
              : `Todos os pedidos selecionados já estão com ${label} liberado.`,
        });
        return;
      }

      setIsBulkUpdatingStatus(true);
      try {
        const results = await Promise.allSettled(
          eligibleOrders.map(async (order) => {
            const payload = buildStatusUpdatePayload(order, field, true);
            const updated = await api.updateOrderStatus(payload);
            updateOrder(updated);
            return updated;
          })
        );

        const successCount = results.filter((r) => r.status === 'fulfilled').length;
        const failCount = results.length - successCount;

        if (successCount > 0) {
          toast({
            title: `${label} atualizado em lote`,
            description: `${successCount} pedido(s) marcado(s) como concluído(s) em ${label}${
              failCount > 0 ? ` (${failCount} falha(s))` : '.'
            }`,
            variant: 'success',
          });
        } else {
          toast({
            title: 'Erro ao atualizar em lote',
            description: 'Não foi possível atualizar os pedidos selecionados.',
            variant: 'destructive',
          });
        }
      } finally {
        setIsBulkUpdatingStatus(false);
      }
    },
    [isAdmin, paginatedOrders, selectedOrderIdsForPrint, toast, updateOrder]
  );

  const handleStatusClick = (pedidoId: number, campo: string, valorAtual: boolean, nomeSetor: string) => {
    if (campo === 'financeiro' && !isAdmin) {
      toast({ title: 'Acesso negado', description: 'Somente administradores podem executar esta ação.', variant: 'destructive' });
      return;
    }
    openStatusConfirmModal({
      pedidoId,
      campo,
      novoValor: !valorAtual,
      nomeSetor
    });
  };

  const handleKanbanStatusChange = async (orderId: number, newStatus: string) => {
    const targetOrder = orders.find((order) => order.id === orderId);
    if (!targetOrder) return;

    // Mapear nomes de status para campos
    const statusLabels: Record<string, string> = {
      financeiro: 'Financeiro',
      conferencia: 'Conferência',
      sublimacao: 'Sublimação',
      costura: 'Costura',
      expedicao: 'Expedição',
      pronto: 'Pronto',
    };

    // Ordem dos status (do primeiro ao último)
    const statusOrder = [
      'financeiro',
      'conferencia',
      'sublimacao',
      'costura',
      'expedicao',
      'pronto',
    ];
    const newStatusIndex = statusOrder.indexOf(newStatus);

    // Se está movendo para uma coluna mais avançada, garantir que todos os status anteriores também sejam marcados
    // Construir payload baseado no status atual e novo status
    const payload = buildStatusUpdatePayload(targetOrder, newStatus, true);

    // Garantir que todos os status anteriores ao novo status também estejam marcados
    for (let i = 0; i < newStatusIndex; i++) {
      const prevStatus = statusOrder[i];
      if (prevStatus === 'financeiro') {
        payload.financeiro = true;
      } else if (prevStatus === 'conferencia') {
        payload.conferencia = true;
      } else if (prevStatus === 'sublimacao') {
        payload.sublimacao = true;
      } else if (prevStatus === 'costura') {
        payload.costura = true;
      } else if (prevStatus === 'expedicao') {
        payload.expedicao = true;
      }
    }

    try {
      const updatedOrder = await api.updateOrderStatus(payload);
      updateOrder(updatedOrder);
      if (payload.financeiro === true) {
        // Timestamp gerenciado pelo backend
      }
      toast({
        title: 'Status atualizado',
        description: `Pedido movido para ${statusLabels[newStatus] || newStatus}`,
        variant: 'success',
      });
    } catch (error: unknown) {
      const err = error as any;
      const errorMessage =
        err?.response?.data?.detail || err?.message || 'Não foi possível atualizar o status.';
      toast({
        title: 'Erro',
        description: errorMessage,
        variant: 'destructive',
      });
    }
  };

  // Se estiver no modo pipeline, renderizar layout de fluxo de produção

  // Modo tabela - layout original
  return (
    <>
      <div
        className={`flex flex-col h-full ${viewMode === 'pipeline' ? 'w-full overflow-hidden bg-background animate-in fade-in duration-300' : 'space-y-4 min-h-screen'}`}
      >
        {viewMode === 'pipeline' ? (
          <>
            {/* Header minimalista e sólido */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between px-6 py-4 gap-4 border-b border-border/60 bg-background sticky top-0 z-20">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                  <div className="h-6 w-1 bg-primary rounded-full" />
                  Pedidos
                </h1>
                <p className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider pl-3">
                  Status de Produção — Visão em Pipeline
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="flex items-center gap-2 flex-1 md:flex-initial">
                  <div className="relative group flex-1 md:w-64">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                    <Input
                      placeholder="Pesquisar no pipeline..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSearch();
                      }}
                      className="pl-9 h-9 text-xs bg-muted/30 border-border/40 focus:bg-background transition-all"
                    />
                  </div>
                  <Select
                    value={productionStatusFilter}
                    onValueChange={(value) => setProductionStatusFilter(value as 'pending' | 'ready' | 'all')}
                  >
                    <SelectTrigger className="h-9 text-xs w-[130px] bg-muted/30 border-border/40">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pendentes</SelectItem>
                      <SelectItem value="ready">Prontos</SelectItem>
                      <SelectItem value="all">Todos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="h-6 w-px bg-border/40 mx-1 hidden sm:block" />

                {/* Alternância de Visualização - Apenas para Admins */}
                {isAdmin && (
                  <div className="flex items-center gap-1.5 bg-muted/30 p-1 rounded-lg border border-border/40 shadow-inner">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewMode('table')}
                      className="h-7 px-2.5 text-xs transition-all text-muted-foreground hover:text-foreground hover:bg-background/50"
                    >
                      <Table2 className="h-3.5 w-3.5 mr-1.5" />
                      Tabela
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setViewMode('pipeline')}
                      className="h-7 px-2.5 text-xs transition-all bg-background shadow-sm text-primary"
                    >
                      <div className="flex flex-row gap-0.5 items-center mr-1.5 grayscale opacity-50">
                        <div className="h-2 w-2 rounded-full bg-current" />
                        <ChevronRight className="h-2 w-2" />
                        <div className="h-2 w-2 rounded-full bg-current" />
                      </div>
                      Pipeline
                    </Button>
                  </div>
                )}

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 w-9 p-0"
                      onClick={() => setShortcutsModalOpen(true)}
                      aria-label="Ver atalhos de teclado"
                    >
                      <Keyboard className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Atalhos de teclado (?)</TooltipContent>
                </Tooltip>
                {!isPwa && (
                  <Button
                    size="sm"
                    className="h-9 px-4 text-xs font-semibold gap-2 shadow-sm shadow-primary/20"
                    onClick={() => navigate('/dashboard/pedido/novo')}
                  >
                    <FileText className="h-4 w-4" />
                    Novo Pedido
                  </Button>
                )}
              </div>
            </div>

            {/* Área do Pipeline - ocupa todo o espaço restante sem scroll externo */}
            <div className="flex-1 overflow-hidden p-6 bg-muted/5">
              <OrderProductionPipeline
                orders={filteredOrders}
                onStatusChange={handleKanbanStatusChange}
                onEdit={handleEdit}
                onViewOrder={handleViewOrder}
                onDelete={handleDeleteClick}
                onDuplicate={handleDuplicateClick}
                isAdmin={isAdmin}
                loading={loading}
              />
            </div>
          </>
        ) : (
          <>
            {/* Header com alternância de visualização */}
            <div className="flex items-center justify-between py-2 mb-2 px-2 sm:px-0">
              <div className="flex flex-col">
                <h1 className="text-xl md:text-2xl font-bold text-foreground">Pedidos</h1>
                <p className="hidden sm:block text-sm text-muted-foreground">
                  Visualize e gerencie todos os pedidos do sistema
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-9 w-9 md:h-10 md:w-10"
                      onClick={() => setShortcutsModalOpen(true)}
                      aria-label="Ver atalhos de teclado"
                    >
                      <Keyboard className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Atalhos de teclado (?)</TooltipContent>
                </Tooltip>

                {/* Botão de Atualizar - útil no mobile PWA */}
                {isPwa && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 md:h-10 md:w-10"
                    onClick={() => loadOrders()}
                    disabled={loading}
                    aria-label="Atualizar pedidos"
                  >
                    <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
                  </Button>
                )}

                {isAdmin && (
                  <div className="flex items-center gap-1 bg-muted/50 p-1 rounded-lg border border-border/50 shadow-sm">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setViewMode('table')}
                      className={cn(
                        "h-8 px-2 md:px-3",
                        "bg-background shadow-sm text-primary"
                      )}
                    >
                      <Table2 className="h-4 w-4 sm:mr-2" />
                      <span className="hidden sm:inline">Tabela</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setViewMode('pipeline')}
                      className={cn(
                        "h-8 px-2 md:px-3",
                        "text-muted-foreground"
                      )}
                    >
                      <div className="flex flex-row gap-0.5 items-center sm:mr-1.5">
                        <div className="h-2 w-2 rounded-full bg-current" />
                        <ChevronRight className="h-2 w-2 hidden sm:block" />
                        <div className="h-2 w-2 rounded-full bg-current hidden sm:block" />
                      </div>
                      <span className="hidden sm:inline">Pipeline</span>
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Dialog de Filtros Avançados - Mobile Only */}
            {isMobile && (
              <Dialog open={advancedFiltersOpen} onOpenChange={setAdvancedFiltersOpen}>
                <DialogContent className="sm:max-w-[425px] h-[90vh] flex flex-col p-0 gap-0">
                  <DialogHeader className="p-6 pb-2 border-b">
                    <DialogTitle className="text-xl">Filtros Avançados</DialogTitle>
                    <DialogDescription>
                      Refine sua busca por pedidos
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    {/* Datas de Entrega */}
                    <div className="space-y-3">
                      <Label className="text-sm font-semibold flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-primary" />
                        Data de Entrega
                      </Label>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="date-from-mobile" className="text-xs text-muted-foreground">Início</Label>
                          <Input
                            id="date-from-mobile"
                            type="date"
                            value={dateFrom}
                            onChange={(e) => setDateFrom(e.target.value)}
                            className="h-10"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="date-to-mobile" className="text-xs text-muted-foreground">Fim</Label>
                          <Input
                            id="date-to-mobile"
                            type="date"
                            value={dateTo}
                            onChange={(e) => setDateTo(e.target.value)}
                            className="h-10"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="h-px bg-border" />

                    {/* Status de Produção */}
                    <div className="space-y-3">
                      <Label className="text-sm font-semibold flex items-center gap-2">
                        <div className="h-4 w-4 rounded-full border-2 border-primary" />
                        Status de Produção
                      </Label>
                      <div className="grid grid-cols-2 gap-y-3 gap-x-4">
                        {[
                          { value: 'financeiro', label: 'Financeiro' },
                          { value: 'conferencia', label: 'Conferência' },
                          { value: 'sublimacao', label: 'Sublimação' },
                          { value: 'costura', label: 'Costura' },
                          { value: 'expedicao', label: 'Expedição' },
                          { value: 'pronto', label: 'Pronto' },
                        ].map((status) => (
                          <div key={status.value} className="flex items-center space-x-2.5">
                            <Checkbox
                              id={`status-mobile-${status.value}`}
                              checked={selectedStatuses.includes(status.value)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedStatuses([...selectedStatuses, status.value]);
                                } else {
                                  setSelectedStatuses(
                                    selectedStatuses.filter((s) => s !== status.value)
                                  );
                                }
                              }}
                              className="h-5 w-5"
                            />
                            <Label
                              htmlFor={`status-mobile-${status.value}`}
                              className="text-sm font-medium leading-none cursor-pointer"
                            >
                              {status.label}
                            </Label>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="h-px bg-border" />

                    {/* Filtros de Pessoas e Local */}
                    <div className="space-y-4 pt-1">
                      <div className="space-y-2">
                        <Label htmlFor="vendedor-mobile" className="text-sm font-semibold">Vendedor</Label>
                        <Select
                          value={selectedVendedor || 'all'}
                          onValueChange={(value) => setSelectedVendedor(value === 'all' ? '' : value)}
                        >
                          <SelectTrigger id="vendedor-mobile" className="h-11">
                            <SelectValue placeholder="Todos os vendedores" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todos</SelectItem>
                            {uniqueVendedores.map((v) => (
                              <SelectItem key={v.id} value={v.nome}>{v.nome}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="designer-mobile" className="text-sm font-semibold">Designer</Label>
                        <Select
                          value={selectedDesigner || 'all'}
                          onValueChange={(value) => setSelectedDesigner(value === 'all' ? '' : value)}
                        >
                          <SelectTrigger id="designer-mobile" className="h-11">
                            <SelectValue placeholder="Todos os designers" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todos</SelectItem>
                            {uniqueDesigners.map((d) => (
                              <SelectItem key={d.id} value={d.nome}>{d.nome}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="cidade-mobile" className="text-sm font-semibold">Cidade</Label>
                        <Select
                          value={selectedCidade || 'all'}
                          onValueChange={(value) => setSelectedCidade(value === 'all' ? '' : value)}
                        >
                          <SelectTrigger id="cidade-mobile" className="h-11">
                            <SelectValue placeholder="Todas as cidades" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todas</SelectItem>
                            {cidades.filter((c) => c && c.trim()).map((cidade) => (
                              <SelectItem key={cidade} value={cidade}>{cidade}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="forma-envio-mobile" className="text-sm font-semibold">Forma de Envio</Label>
                        <Select
                          value={selectedFormaEnvio || 'all'}
                          onValueChange={(value) => setSelectedFormaEnvio(value === 'all' ? '' : value)}
                        >
                          <SelectTrigger id="forma-envio-mobile" className="h-11">
                            <SelectValue placeholder="Todas as formas de envio" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todas</SelectItem>
                            {uniqueFormasEnvio.map((forma) => (
                              <SelectItem key={forma.id} value={forma.nome}>{forma.nome}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="tipo-producao-mobile" className="text-sm font-semibold">Tipo de Produção</Label>
                        <Select
                          value={selectedTipoProducao || 'all'}
                          onValueChange={(value) => setSelectedTipoProducao(value === 'all' ? '' : value)}
                        >
                          <SelectTrigger id="tipo-producao-mobile" className="h-11">
                            <SelectValue placeholder="Todos os tipos" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Todos</SelectItem>
                            {derivedTiposProducao.map((t) => (
                              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                  <DialogFooter className="p-4 border-t bg-muted/20">
                    <div className="flex items-center justify-between w-full gap-3">
                      <Button
                        variant="ghost"
                        className="text-muted-foreground font-semibold"
                        onClick={() => {
                          clearAllFilters();
                          setAdvancedFiltersOpen(false);
                        }}
                      >
                        Limpar Tudo
                      </Button>
                      <Button
                        className="flex-1 font-bold h-12 rounded-xl shadow-md"
                        onClick={() => setAdvancedFiltersOpen(false)}
                      >
                        Aplicar Filtros
                      </Button>
                    </div>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {/* Barra de Filtros Principais - Desktop e Mobile PWA */}
            {isMobile ? (
              <div className="flex flex-col gap-3 mb-3">
                {/* Apenas a linha de busca fica sticky (compacta ~52px) */}
                <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md py-2 px-1 border-b shadow-sm flex gap-2 w-full items-center">
                  <div className="flex-1 relative group">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground transition-colors group-focus-within:text-primary" />
                    <Input
                      placeholder="Nome, ID ou número"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                      className="pl-10 h-10 bg-muted/40 border-none rounded-full focus-visible:ring-1 focus-visible:ring-primary shadow-none text-xs"
                    />
                    {searchTerm && (
                      <button
                        onClick={() => {
                          setSearchTerm('');
                          handleSearch();
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-muted rounded-full"
                        aria-label="Limpar busca"
                      >
                        <X className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Button
                      variant="outline"
                      size="icon"
                      className={cn(
                        "h-10 w-10 rounded-full border shadow-sm shrink-0",
                        (dateFrom || dateTo || activeFiltersCount > 0) && "border-primary bg-primary/5"
                      )}
                      onClick={() => setAdvancedFiltersOpen(true)}
                      aria-label="Filtros avançados"
                    >
                      <Filter className={cn("h-4 w-4", (dateFrom || dateTo || activeFiltersCount > 0) && "text-primary fill-primary/10")} />
                    </Button>
                    {activeFiltersCount > 0 && (
                      <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground border-2 border-background">
                        {activeFiltersCount}
                      </span>
                    )}
                  </div>
                </div>

                {/* Fluxo Normal: Contagem e Status Chips (Sem Scrollbar Visível) */}
                <div className="flex items-center justify-between px-1 pt-1">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                    <div className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                    {loading ? 'Buscando...' : `${filteredOrders.length} ${filteredOrders.length === 1 ? 'pedido' : 'pedidos'}`}
                  </span>
                </div>

                {/* Status Chips - Mobile Only com scrollbar ocultada */}
                <div className="flex overflow-x-auto pb-1 gap-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1">
                  {[
                    { id: 'pending', label: 'Pendentes', count: filterCounts.pending },
                    { id: 'delayed', label: 'Atrasados 🔴', count: filterCounts.delayed },
                    { id: 'ready', label: 'Prontos', count: filterCounts.ready },
                    { id: 'all', label: 'Todos', count: filterCounts.all },
                    { id: 'drafts', label: '📝 Rascunhos', count: filterCounts.drafts },
                  ].map((chip) => (
                    <button
                      key={chip.id}
                      onClick={() => setProductionStatusFilter(chip.id as any)}
                      className={cn(
                        "whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-bold transition-all border shadow-sm active:scale-95 flex items-center gap-1.5 shrink-0",
                        productionStatusFilter === chip.id
                          ? chip.id === 'drafts'
                            ? "bg-amber-500 text-white border-amber-500 ring-2 ring-amber-500/20"
                            : "bg-primary text-primary-foreground border-primary ring-2 ring-primary/20"
                          : "bg-background text-muted-foreground border-border hover:bg-muted"
                      )}
                    >
                      <span>{chip.label}</span>
                      <span className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none",
                        productionStatusFilter === chip.id
                          ? "bg-white/25 text-white"
                          : "bg-muted text-muted-foreground"
                      )}>
                        {chip.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <Card className={cn('border shadow-sm', isPwa && 'pwa-card')}>
                <CardContent className="p-4 sm:p-5">
                  <div className="flex flex-col gap-3.5">
                    {/* Linha 1: Status Tabs Rápidos & Contador */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border/60">
                      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
                        {[
                          { id: 'pending', label: 'Pendentes', count: filterCounts.pending, dot: 'bg-amber-500' },
                          { id: 'delayed', label: 'Atrasados', count: filterCounts.delayed, dot: 'bg-red-500', alert: true },
                          { id: 'ready', label: 'Prontos', count: filterCounts.ready, dot: 'bg-green-500' },
                          { id: 'all', label: 'Todos', count: filterCounts.all, dot: 'bg-slate-400' },
                          { id: 'drafts', label: 'Rascunhos', count: filterCounts.drafts, icon: '📝' },
                        ].map((chip) => {
                          const isActive = productionStatusFilter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setProductionStatusFilter(chip.id as any)}
                              className={cn(
                                "flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 border",
                                isActive
                                  ? chip.alert
                                    ? "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800 shadow-sm"
                                    : "bg-primary text-primary-foreground border-primary shadow-sm"
                                  : chip.alert && chip.count > 0
                                  ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/40 hover:bg-red-500/15"
                                  : "bg-background text-muted-foreground border-border/80 hover:bg-muted/70 hover:text-foreground"
                              )}
                            >
                              {chip.dot && <span className={cn("h-2 w-2 rounded-full shrink-0", chip.dot, chip.alert && chip.count > 0 && "animate-pulse")} />}
                              {chip.icon && <span className="text-xs">{chip.icon}</span>}
                              <span>{chip.label}</span>
                              <span className={cn(
                                "px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none",
                                isActive
                                  ? chip.alert
                                    ? "bg-red-200 dark:bg-red-900 text-red-900 dark:text-red-100"
                                    : "bg-white/25 text-white"
                                  : chip.alert && chip.count > 0
                                  ? "bg-red-500 text-white"
                                  : "bg-muted text-muted-foreground"
                              )}>
                                {chip.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                          {loading ? 'Buscando...' : `${filteredOrders.length} ${filteredOrders.length === 1 ? 'pedido' : 'pedidos'}`}
                        </span>
                      </div>
                    </div>

                    {/* Linha 2: Busca Unificada, Datas e Botão de Filtros */}
                    <div className="flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
                      <div className="flex-1 relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                        <Input
                          placeholder="Buscar por cliente, ID ou nº do pedido..."
                          ref={searchInputRef}
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSearch();
                            }
                          }}
                          className={cn('pl-9 pr-12 h-10', isPwa && 'min-h-[44px]')}
                        />
                        {searchTerm ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchTerm('');
                              setActiveSearchTerm('');
                              setPage(0);
                              searchInputRef.current?.focus();
                            }}
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-muted rounded-full text-muted-foreground hover:text-foreground transition-colors"
                            aria-label="Limpar busca"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        ) : (
                          <kbd
                            title="Pressione / para focar na busca"
                            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border border-border bg-muted/70 px-1.5 font-mono text-[10px] font-semibold text-muted-foreground"
                          >
                            /
                          </kbd>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <div className="hidden xl:flex items-center gap-1 bg-slate-100/80 dark:bg-muted/40 p-1 rounded-lg border border-slate-200 dark:border-border/60 shrink-0">
                          {([
                            { id: 'today', label: 'Hoje', from: getLocalIsoDate(0), to: getLocalIsoDate(0) },
                            { id: 'tomorrow', label: 'Amanhã', from: getLocalIsoDate(1), to: getLocalIsoDate(1) },
                            { id: 'week', label: '7 dias', from: getLocalIsoDate(0), to: getLocalIsoDate(7) },
                          ] as const).map((preset) => {
                            const isActive = dateFrom === preset.from && dateTo === preset.to;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => applyQuickDateRange(preset.id)}
                                className={cn(
                                  'px-2 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap',
                                  isActive
                                    ? 'bg-primary text-primary-foreground shadow-2xs'
                                    : 'text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground hover:bg-white/80 dark:hover:bg-background/60'
                                )}
                                title={`Filtrar entregas: ${preset.label}`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="w-36 sm:w-40 relative">
                          <Calendar className="absolute left-2.5 top-1/2 transform -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                          <Input
                            type="date"
                            value={dateFrom}
                            onChange={(e) => setDateFrom(e.target.value)}
                            className="pl-8 h-10 text-xs"
                            title="Data inicial de entrega"
                          />
                        </div>
                        <span className="text-xs text-muted-foreground">até</span>
                        <div className="w-36 sm:w-40 relative">
                          <Calendar className="absolute left-2.5 top-1/2 transform -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                          <Input
                            type="date"
                            value={dateTo}
                            onChange={(e) => setDateTo(e.target.value)}
                            className="pl-8 h-10 text-xs"
                            title="Data final de entrega"
                          />
                        </div>

                        <Button
                          type="button"
                          variant={advancedFiltersOpen || activeFiltersCount > 0 ? "secondary" : "outline"}
                          size="sm"
                          onClick={() => setAdvancedFiltersOpen(!advancedFiltersOpen)}
                          className={cn(
                            "h-10 px-3 gap-1.5 text-xs font-semibold shrink-0 border",
                            activeFiltersCount > 0 && "border-primary text-primary"
                          )}
                          aria-label="Filtros adicionais"
                        >
                          <Filter className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Filtros Adicionais</span>
                          {activeFiltersCount > 0 && (
                            <Badge variant="default" className="h-4 px-1.5 text-[10px] leading-none">
                              {activeFiltersCount}
                            </Badge>
                          )}
                          {advancedFiltersOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 ml-0.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 ml-0.5" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Linha 3: Filtros Ativos (quando houver filtros aplicados) */}
                    {activeFiltersList.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-border/50">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-foreground">Filtros ativos:</span>
                          {activeFiltersList.map((filter, index) => (
                            <Badge
                              key={index}
                              variant="secondary"
                              className="gap-1.5 px-2.5 py-0.5 text-xs font-medium"
                            >
                              <span>{filter.label}</span>
                              <button
                                onClick={filter.onRemove}
                                className="ml-1 hover:bg-secondary-foreground/20 rounded-full p-0.5 transition-colors"
                                aria-label={`Remover filtro ${filter.label}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={clearAllFilters}
                          className="h-7 text-xs gap-1.5 font-medium text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3 w-3" />
                          Limpar todos os filtros
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Conteúdo da Seção de Filtros Adicionais - Desktop Only */}
            {!isMobile && advancedFiltersOpen && (
              <div className="mt-2 p-4 bg-muted/30 rounded-lg space-y-4 border border-border/50 shadow-inner">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Status de Produção */}
                  <div className="space-y-2">
                    <Label className="text-sm font-semibold">Status de Produção</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { value: 'financeiro', label: 'Financeiro' },
                        { value: 'conferencia', label: 'Conferência' },
                        { value: 'sublimacao', label: 'Sublimação' },
                        { value: 'costura', label: 'Costura' },
                        { value: 'expedicao', label: 'Expedição' },
                        { value: 'pronto', label: 'Pronto' },
                      ].map((status) => (
                        <div key={status.value} className="flex items-center space-x-2">
                          <Checkbox
                            id={`status-desktop-${status.value}`}
                            checked={selectedStatuses.includes(status.value)}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedStatuses([...selectedStatuses, status.value]);
                              } else {
                                setSelectedStatuses(
                                  selectedStatuses.filter((s) => s !== status.value)
                                );
                              }
                            }}
                          />
                          <Label
                            htmlFor={`status-desktop-${status.value}`}
                            className="text-sm font-normal cursor-pointer"
                          >
                            {status.label}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Filtros Secundários */}
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="vendedor-filter-desktop" className="text-sm font-semibold">Vendedor</Label>
                      <Select
                        value={selectedVendedor || 'all'}
                        onValueChange={(value) => setSelectedVendedor(value === 'all' ? '' : value)}
                      >
                        <SelectTrigger id="vendedor-filter-desktop" className="h-9">
                          <SelectValue placeholder="Todos os vendedores" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {uniqueVendedores.map((v) => (
                            <SelectItem key={v.id} value={v.nome}>{v.nome}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="designer-filter-desktop" className="text-sm font-semibold">Designer</Label>
                      <Select
                        value={selectedDesigner || 'all'}
                        onValueChange={(value) => setSelectedDesigner(value === 'all' ? '' : value)}
                      >
                        <SelectTrigger id="designer-filter-desktop" className="h-9">
                          <SelectValue placeholder="Todos os designers" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {uniqueDesigners.map((d) => (
                            <SelectItem key={d.id} value={d.nome}>{d.nome}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="cidade-filter-desktop" className="text-sm font-semibold">Cidade</Label>
                      <Select
                        value={selectedCidade || 'all'}
                        onValueChange={(value) => setSelectedCidade(value === 'all' ? '' : value)}
                      >
                        <SelectTrigger id="cidade-filter-desktop" className="h-9">
                          <SelectValue placeholder="Todas as cidades" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas</SelectItem>
                          {cidades.filter((c) => c && c.trim()).map((cidade) => (
                            <SelectItem key={cidade} value={cidade}>{cidade}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="forma-envio-filter-desktop" className="text-sm font-semibold">Forma de Envio</Label>
                      <Select
                        value={selectedFormaEnvio || 'all'}
                        onValueChange={(value) => setSelectedFormaEnvio(value === 'all' ? '' : value)}
                      >
                        <SelectTrigger id="forma-envio-filter-desktop" className="h-9">
                          <SelectValue placeholder="Todas as formas de envio" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas</SelectItem>
                          {uniqueFormasEnvio.map((forma) => (
                            <SelectItem key={forma.id} value={forma.nome}>{forma.nome}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="tipo-producao-filter-desktop" className="text-sm font-semibold">Tipo de Produção</Label>
                      <Select
                        value={selectedTipoProducao || 'all'}
                        onValueChange={(value) => setSelectedTipoProducao(value === 'all' ? '' : value)}
                      >
                        <SelectTrigger id="tipo-producao-filter-desktop" className="h-9">
                          <SelectValue placeholder="Todos os tipos" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {derivedTiposProducao.map((t) => (
                            <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Barra de Seleção de Pedidos para Ações em Lote */}
            {
              selectedOrderIdsForPrint.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-blue-50/90 dark:bg-primary/10 border border-blue-200 dark:border-primary/30 rounded-lg shadow-2xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="h-4 w-4 text-primary" />
                    <span className="text-sm font-bold text-slate-900 dark:text-foreground">
                      {selectedOrderIdsForPrint.length} pedido(s) selecionado(s)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isBulkUpdatingStatus}
                          className="gap-1.5 font-semibold border border-slate-300 dark:border-border bg-white dark:bg-secondary hover:bg-slate-100"
                        >
                          <ClipboardCheck className="h-4 w-4 text-primary" />
                          {isBulkUpdatingStatus ? 'Atualizando...' : 'Concluir Etapa'}
                          <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        {isAdmin && (
                          <DropdownMenuItem
                            onClick={() => handleBulkStageUpdate('financeiro', 'Financeiro')}
                            className="gap-2 cursor-pointer font-medium"
                          >
                            <DollarSign className="h-4 w-4 text-emerald-600" />
                            <span>Liberar Financeiro</span>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={() => handleBulkStageUpdate('conferencia', 'Conferência')}
                          className="gap-2 cursor-pointer font-medium"
                        >
                          <ClipboardCheck className="h-4 w-4 text-orange-500" />
                          <span>Concluir Conferência</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleBulkStageUpdate('sublimacao', 'Impressão')}
                          className="gap-2 cursor-pointer font-medium"
                        >
                          <Printer className="h-4 w-4 text-purple-600" />
                          <span>Concluir Impressão</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleBulkStageUpdate('costura', 'Costura')}
                          className="gap-2 cursor-pointer font-medium"
                        >
                          <Scissors className="h-4 w-4 text-blue-600" />
                          <span>Concluir Costura</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleBulkStageUpdate('expedicao', 'Expedição')}
                          className="gap-2 cursor-pointer font-medium"
                        >
                          <Truck className="h-4 w-4 text-amber-600" />
                          <span>Concluir Expedição</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handlePrintSelected}
                      disabled={isBulkGenerating}
                    >
                      <Printer
                        className={`h-4 w-4 mr-1 ${isBulkGenerating ? 'animate-pulse' : ''}`}
                      />
                      {isBulkGenerating ? 'Gerando...' : 'Imprimir Selecionados'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedOrderIdsForPrint([])}
                      className="bg-white dark:bg-background"
                    >
                      <X className="h-4 w-4 mr-1" />
                      Limpar
                    </Button>
                  </div>
                </div>
              )
            }

            <Card
              className={cn('flex-1 flex flex-col min-h-0 flex-grow', isPwa && 'pwa-card border-0')}
            >
              <CardContent className="p-0 flex-1 flex flex-col min-h-0">
                <div className="overflow-y-auto flex-1 min-h-0 overflow-x-auto relative scrollbar-thin scrollbar-thumb-muted-foreground/20 scrollbar-track-transparent">
                  {/* Indicador de loading sutil */}
                  {loading && paginatedOrders.length > 0 && (
                    <div className="absolute top-0 left-0 right-0 h-1 bg-primary/20 z-20 overflow-hidden">
                      <div
                        className="h-full bg-primary animate-pulse"
                        style={{ width: '40%', animation: 'loading 1.5s ease-in-out infinite' }}
                      />
                    </div>
                  )}

                  {/* Mobile: layout em cards - Desktop: tabela */}
                  {isMobile ? (
                    <div className="p-4 space-y-3">
                      {loading && paginatedOrders.length === 0 ? (
                        Array.from({ length: 5 }).map((_, i) => (
                          <Card key={`skeleton-${i}`} className="p-4 space-y-4 border-none shadow-md">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Skeleton className="h-4 w-12" />
                                <div className="h-4 w-[1px] bg-border mx-1" />
                                <Skeleton className="h-5 w-16 rounded-full" />
                              </div>
                              <Skeleton className="h-8 w-8 rounded-full" />
                            </div>
                            <div className="space-y-2">
                              <Skeleton className="h-5 w-2/3" />
                              <div className="flex gap-3">
                                <Skeleton className="h-3 w-20" />
                                <Skeleton className="h-3 w-20" />
                              </div>
                            </div>
                            <div className="space-y-3 pt-1">
                              <div className="flex gap-1.5">
                                {[1, 2, 3, 4, 5].map((s) => (
                                  <Skeleton key={s} className="h-4 w-8 rounded-md" />
                                ))}
                              </div>
                              <div className="space-y-1">
                                <div className="flex justify-between">
                                  <Skeleton className="h-3 w-12" />
                                  <Skeleton className="h-3 w-8" />
                                </div>
                                <Skeleton className="h-1.5 w-full rounded-full" />
                              </div>
                            </div>
                          </Card>
                        ))
                      ) : paginatedOrders.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-4 py-20 px-6 text-center animate-in fade-in zoom-in duration-500">
                          <div className="relative">
                            <div className="absolute inset-0 bg-primary/10 blur-3xl rounded-full" />
                            <Inbox className="h-16 w-16 text-muted-foreground/40 relative z-10" />
                          </div>
                          <div className="space-y-1 relative z-10">
                            <h3 className="text-xl font-black text-foreground">Xiiii, nada por aqui!</h3>
                            <p className="text-sm text-muted-foreground max-w-[250px] mx-auto font-medium">
                              {activeSearchTerm ||
                                dateFrom ||
                                dateTo ||
                                selectedStatuses.length > 0 ||
                                selectedVendedor ||
                                selectedDesigner ||
                                selectedCidade ||
                                selectedFormaEnvio
                                ? 'Não encontramos nenhum pedido com esses filtros. Que tal dar uma ajustada?'
                                : 'Parece que ainda não há pedidos registrados no sistema.'}
                            </p>
                          </div>
                          {!isPwa && (
                            <Button
                              onClick={() => navigate('/dashboard/pedido/novo')}
                              className="mt-2 rounded-full px-8 font-bold shadow-lg shadow-primary/20"
                            >
                              Criar Primeiro Pedido
                            </Button>
                          )}
                        </div>
                      ) : (
                        paginatedOrders.map((order: OrderWithItems) => {
                          const urgency = getOrderUrgency(order.data_entrega);
                          const isDelayed = urgency.type === 'overdue' && !order.pronto;
                          const isUrgent = urgency.type === 'today' || urgency.type === 'tomorrow';

                          const completionCount = [
                            order.financeiro,
                            order.conferencia,
                            order.sublimacao,
                            order.costura,
                            order.expedicao,
                          ].filter(Boolean).length;
                          const progressPercentage = (completionCount / 5) * 100;

                          return (
                            <div
                              key={order.id}
                              onClick={() => handleViewOrder(order)}
                              role="button"
                              tabIndex={0}
                              className={cn(
                                'relative overflow-hidden transition-all duration-300 border-none shadow-md bg-card active:bg-accent/10 rounded-xl cursor-pointer select-none touch-manipulation',
                                isDelayed && 'ring-2 ring-red-500/50',
                                isUrgent && !order.pronto && 'ring-2 ring-amber-500/50'
                              )}
                            >
                              {/* Faixa de Urgência Superior */}
                              {(isDelayed || isUrgent) && !order.pronto && (
                                <div className={cn(
                                  "h-1 w-full absolute top-0 left-0 z-10",
                                  isDelayed ? "bg-red-500" : "bg-amber-500"
                                )} />
                              )}

                              <div className="p-4 space-y-4">
                                {/* Zona 1: Header do Card */}
                                <div className="flex items-center justify-between gap-2 overflow-hidden relative">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-sm font-black text-primary shrink-0">
                                      #{formatOrderNumber(order.numero, order.id)}
                                    </span>
                                    <div className="h-4 w-[1px] bg-border mx-1" />
                                    <Badge
                                      variant={order.pronto ? "default" : isDelayed ? "destructive" : "secondary"}
                                      className="text-[10px] px-2 py-0 h-5 font-bold whitespace-nowrap"
                                    >
                                      {order.pronto ? 'Pronto' : isDelayed ? 'Atrasado' : 'Produção'}
                                    </Badge>
                                  </div>

                                  {/* Isolamos o menu para não disparar o clique do card */}
                                  <div onClick={(e) => e.stopPropagation()}>
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full -mr-2 relative z-30">
                                          <MoreVertical className="h-4 w-4 text-muted-foreground" />
                                        </Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end" className="w-40 font-bold z-50">
                                        <DropdownMenuItem onClick={() => handleViewOrder(order)} className="gap-2 focus:bg-primary/10">
                                          <Eye className="h-4 w-4" /> Visualizar
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => handleEdit(order)} className="gap-2 focus:bg-primary/10">
                                          <Edit className="h-4 w-4" /> Editar
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onClick={() => handlePrintIndividual(order.id)} className="gap-2 focus:bg-primary/10">
                                          <Printer className="h-4 w-4" /> Imprimir
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  </div>
                                </div>

                                {/* Zona 2: Dados Principais */}
                                <div className="space-y-1">
                                  <h3 className="font-bold text-base text-foreground line-clamp-1 leading-tight">
                                    {order.cliente || order.customer_name}
                                  </h3>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground font-medium">
                                    <div className="flex items-center gap-1">
                                      <Calendar className="h-3 w-3" />
                                      {formatDateForDisplay(order.data_entrega, '-')}
                                    </div>
                                    {order.cidade_cliente && (
                                      <div className="flex items-center gap-1">
                                        <MapPin className="h-3 w-3" />
                                        {order.cidade_cliente}
                                      </div>
                                    )}
                                    {order.forma_envio && (
                                      <div className="flex items-center gap-1">
                                        <Truck className="h-3 w-3" />
                                        {order.forma_envio}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Zona 3: Produção */}
                                <div className="space-y-3 pt-1">
                                  <div className="flex flex-wrap gap-1.5">
                                    {[
                                      { label: 'Fin', active: order.financeiro },
                                      { label: 'Conf', active: order.conferencia },
                                      { label: 'Imp', active: order.sublimacao },
                                      { label: 'Cost', active: order.costura },
                                      { label: 'Exp', active: order.expedicao },
                                    ].map((s) => (
                                      <div
                                        key={s.label}
                                        className={cn(
                                          "px-2 py-0.5 rounded-md text-[9px] font-black uppercase transition-colors border",
                                          s.active
                                            ? "bg-green-500/10 text-green-600 border-green-500/20"
                                            : "bg-muted text-muted-foreground border-transparent"
                                        )}
                                      >
                                        {s.label}
                                      </div>
                                    ))}
                                  </div>

                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[9px] font-bold text-muted-foreground uppercase">
                                      <span>Progresso</span>
                                      <span>{Math.round(progressPercentage)}%</span>
                                    </div>
                                    <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                                      <div
                                        className={cn(
                                          "h-full transition-all duration-500 ease-out",
                                          progressPercentage === 100 ? "bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]" : "bg-primary"
                                        )}
                                        style={{ width: `${progressPercentage}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <SmoothTableWrapper isRefreshing={loading}>
                      <Table className="w-full">
                        <TableHeader className="bg-slate-100/95 dark:bg-muted border-b border-slate-200 dark:border-border">
                          <TableRow className="hover:bg-transparent text-slate-800 dark:text-foreground border-b border-slate-200 dark:border-border">
                            <TableHead className="w-[35px] min-w-[35px] lg:w-[40px] lg:min-w-[40px] xl:w-[45px] xl:min-w-[45px] sticky top-0 left-0 z-40 bg-slate-100 dark:bg-muted border-r border-slate-200 dark:border-border px-1 lg:px-2 shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                              <Checkbox
                                checked={
                                  selectedOrderIdsForPrint.length > 0 &&
                                  selectedOrderIdsForPrint.length === paginatedOrders.length
                                }
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    setSelectedOrderIdsForPrint(paginatedOrders.map((o) => o.id));
                                  } else {
                                    setSelectedOrderIdsForPrint([]);
                                  }
                                }}
                              />
                            </TableHead>
                            <TableHead
                              className="w-[50px] min-w-[50px] lg:w-[65px] lg:min-w-[65px] xl:w-[75px] xl:min-w-[75px] hd:w-[90px] hd:min-w-[90px] sticky top-0 left-[35px] lg:left-[40px] xl:left-[45px] hd:left-[45px] z-40 bg-slate-100 dark:bg-muted border-r border-slate-200 dark:border-border cursor-pointer hover:bg-slate-200/70 dark:hover:bg-muted/80 transition-colors px-1 lg:px-2 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              onClick={() => handleSort('id')}
                            >
                              <div className="flex items-center gap-1 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground">
                                ID
                                {getSortIcon('id')}
                              </div>
                            </TableHead>
                            <TableHead
                              className="min-w-[140px] max-w-[240px] lg:min-w-[180px] lg:max-w-[320px] xl:min-w-[220px] xl:max-w-[380px] sticky top-0 z-30 bg-slate-100 dark:bg-muted cursor-pointer hover:bg-slate-200/70 dark:hover:bg-muted/80 transition-colors px-2 lg:px-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              onClick={() => handleSort('cliente')}
                            >
                              <div className="flex items-center gap-1 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground">
                                Cliente
                                {getSortIcon('cliente')}
                              </div>
                            </TableHead>
                            <TableHead
                              className="hidden md:table-cell min-w-[90px] max-w-[110px] lg:min-w-[100px] lg:max-w-[120px] sticky top-0 z-30 bg-slate-100 dark:bg-muted cursor-pointer hover:bg-slate-200/70 dark:hover:bg-muted/80 transition-colors px-2 lg:px-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              onClick={() => handleSort('data_entrega')}
                            >
                              <div className="flex items-center gap-1 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground">
                                <Calendar className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                                Entrega
                                {getSortIcon('data_entrega')}
                              </div>
                            </TableHead>
                            <TableHead
                              className="hidden hd:table-cell min-w-[70px] max-w-[85px] lg:min-w-[90px] lg:max-w-[110px] xl:min-w-[100px] xl:max-w-[120px] sticky top-0 z-30 bg-slate-100 dark:bg-muted cursor-pointer hover:bg-slate-200/70 dark:hover:bg-muted/80 transition-colors px-1 lg:px-2 xl:px-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              onClick={() => handleSort('prioridade')}
                            >
                              <div className="flex items-center gap-1 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground">
                                <Zap className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                                Prior.
                                {getSortIcon('prioridade')}
                              </div>
                            </TableHead>
                            <TableHead className="hidden md:table-cell text-center whitespace-nowrap sticky top-0 z-30 bg-slate-100 dark:bg-muted min-w-[90px] max-w-[140px] lg:min-w-[110px] lg:max-w-[160px] px-2 lg:px-3 text-[10px] sm:text-xs lg:text-sm font-bold text-slate-800 dark:text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                              <div className="flex items-center justify-center gap-1 font-bold text-slate-800 dark:text-foreground">
                                Cidade/UF
                                {getSortIcon('cidade')}
                              </div>
                            </TableHead>
                            <TableHead
                              onClick={() => toggleStageHeaderFilter('financeiro')}
                              className={cn(
                                'text-center whitespace-nowrap sticky top-0 z-30 min-w-[40px] w-[45px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)] cursor-pointer transition-colors select-none',
                                selectedStatuses.includes('financeiro')
                                  ? 'bg-emerald-100/90 dark:bg-emerald-950/70 ring-1 ring-inset ring-emerald-400/60'
                                  : 'bg-slate-100 dark:bg-muted hover:bg-slate-200/70 dark:hover:bg-muted/80'
                              )}
                            >
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1">
                                      <DollarSign className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Fin.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Financeiro (clique para filtrar)</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead className="hidden sm:table-cell text-center whitespace-nowrap sticky top-0 z-30 bg-slate-100 dark:bg-muted min-w-[45px] w-[50px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1 cursor-default">
                                      <Clock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Lib.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Hora liberação</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead
                              onClick={() => toggleStageHeaderFilter('conferencia')}
                              className={cn(
                                'text-center whitespace-nowrap sticky top-0 z-30 min-w-[40px] w-[45px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)] cursor-pointer transition-colors select-none',
                                selectedStatuses.includes('conferencia')
                                  ? 'bg-orange-100/90 dark:bg-orange-950/70 ring-1 ring-inset ring-orange-400/60'
                                  : 'bg-slate-100 dark:bg-muted hover:bg-slate-200/70 dark:hover:bg-muted/80'
                              )}
                            >
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1">
                                      <ClipboardCheck className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Conf.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Conferência (clique para filtrar)</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead
                              onClick={() => toggleStageHeaderFilter('sublimacao')}
                              className={cn(
                                'text-center whitespace-nowrap sticky top-0 z-30 min-w-[40px] w-[45px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)] cursor-pointer transition-colors select-none',
                                selectedStatuses.includes('sublimacao')
                                  ? 'bg-purple-100/90 dark:bg-purple-950/70 ring-1 ring-inset ring-purple-400/60'
                                  : 'bg-slate-100 dark:bg-muted hover:bg-slate-200/70 dark:hover:bg-muted/80'
                              )}
                            >
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1">
                                      <Printer className="h-3.5 w-3.5 text-purple-700 dark:text-purple-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Imp.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Impressão (clique para filtrar)</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead
                              onClick={() => toggleStageHeaderFilter('costura')}
                              className={cn(
                                'text-center whitespace-nowrap sticky top-0 z-30 min-w-[40px] w-[45px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)] cursor-pointer transition-colors select-none',
                                selectedStatuses.includes('costura')
                                  ? 'bg-blue-100/90 dark:bg-blue-950/70 ring-1 ring-inset ring-blue-400/60'
                                  : 'bg-slate-100 dark:bg-muted hover:bg-slate-200/70 dark:hover:bg-muted/80'
                              )}
                            >
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1">
                                      <Scissors className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Cost.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Costura (clique para filtrar)</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead
                              onClick={() => toggleStageHeaderFilter('expedicao')}
                              className={cn(
                                'text-center whitespace-nowrap sticky top-0 z-30 min-w-[40px] w-[45px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base shadow-[0_1px_2px_rgba(0,0,0,0.06)] cursor-pointer transition-colors select-none',
                                selectedStatuses.includes('expedicao')
                                  ? 'bg-amber-100/90 dark:bg-amber-950/70 ring-1 ring-inset ring-amber-400/60'
                                  : 'bg-slate-100 dark:bg-muted hover:bg-slate-200/70 dark:hover:bg-muted/80'
                              )}
                            >
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div className="flex items-center justify-center gap-1">
                                      <Truck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                      <span className="text-[10px] uppercase font-bold text-slate-700 dark:text-slate-200">Exp.</span>
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent>Expedição (clique para filtrar)</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableHead>
                            <TableHead className="hidden sm:table-cell text-center whitespace-nowrap sticky top-0 z-30 bg-slate-100 dark:bg-muted min-w-[80px] max-w-[100px] lg:min-w-[90px] lg:max-w-[110px] xl:min-w-[100px] xl:max-w-[120px] hd:min-w-[120px] px-1 lg:px-2 xl:px-3 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                              Status
                            </TableHead>
                            <TableHead className="text-right whitespace-nowrap sticky top-0 z-30 bg-slate-100 dark:bg-muted border-l border-slate-200 dark:border-border min-w-[90px] w-[100px] lg:min-w-[100px] lg:w-[110px] px-1 lg:px-2 text-[10px] sm:text-xs lg:text-sm xl:text-base font-bold text-slate-800 dark:text-foreground opacity-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                              Ações
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {loading && paginatedOrders.length === 0 ? (
                            <>
                              {Array.from({ length: 5 }).map((_, index) => (
                                <TableRow key={`skeleton-${index}`}>
                                  <TableCell className="sticky left-0 z-10 bg-background border-r px-1 lg:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4" />
                                  </TableCell>
                                  <TableCell className="sticky left-[35px] lg:left-[40px] xl:left-[45px] hd:left-[45px] z-10 bg-background border-r w-[50px] min-w-[50px] lg:w-[65px] lg:min-w-[65px] xl:w-[75px] xl:min-w-[75px] hd:w-[90px] hd:min-w-[90px] px-1 lg:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-10 lg:w-12 xl:w-14 hd:w-16" />
                                  </TableCell>
                                  <TableCell className="min-w-[80px] max-w-[150px] lg:min-w-[120px] lg:max-w-[200px] xl:min-w-[140px] xl:max-w-[220px] hd:min-w-[160px] px-2 lg:px-3 xl:px-4 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-24 lg:w-32" />
                                  </TableCell>
                                  <TableCell className="hidden lg:table-cell whitespace-nowrap min-w-[85px] max-w-[100px] lg:min-w-[110px] lg:max-w-[130px] xl:min-w-[120px] xl:max-w-[140px] px-1 lg:px-2 xl:px-3">
                                    <Skeleton className="h-4 w-16" />
                                  </TableCell>
                                  <TableCell className="hidden hd:table-cell whitespace-nowrap min-w-[70px] max-w-[85px] lg:min-w-[90px] lg:max-w-[110px] xl:min-w-[100px] xl:max-w-[120px] px-1 lg:px-2 xl:px-3">
                                    <Skeleton className="h-4 w-12 mx-auto" />
                                  </TableCell>
                                  <TableCell className="hidden 2xl:table-cell min-w-[100px] max-w-[130px] lg:min-w-[130px] lg:max-w-[160px] xl:min-w-[150px] xl:max-w-[180px] px-1 lg:px-2 xl:px-3">
                                    <Skeleton className="h-4 w-20" />
                                  </TableCell>
                                  <TableCell className="text-center px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4 mx-auto" />
                                  </TableCell>
                                  <TableCell className="hidden sm:table-cell text-center whitespace-nowrap min-w-[45px] w-[50px] lg:min-w-[45px] lg:w-[45px] xl:min-w-[45px] xl:w-[45px] px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-8 mx-auto" />
                                  </TableCell>
                                  <TableCell className="text-center px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4 mx-auto" />
                                  </TableCell>
                                  <TableCell className="text-center px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4 mx-auto" />
                                  </TableCell>
                                  <TableCell className="text-center px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4 mx-auto" />
                                  </TableCell>
                                  <TableCell className="text-center px-0 lg:px-1 xl:px-2 py-3 lg:py-4">
                                    <Skeleton className="h-4 w-4 mx-auto" />
                                  </TableCell>
                                  <TableCell className="hidden sm:table-cell text-center whitespace-nowrap min-w-[80px] max-w-[100px] lg:min-w-[90px] lg:max-w-[110px] xl:min-w-[100px] xl:max-w-[120px] hd:min-w-[120px] px-1 lg:px-2 xl:px-3 py-3 lg:py-4">
                                    <Skeleton className="h-5 w-20 mx-auto" />
                                  </TableCell>
                                  <TableCell className="text-right bg-background border-l min-w-[90px] w-[100px] lg:min-w-[100px] lg:w-[110px] px-1 lg:px-2 py-3 lg:py-4 opacity-100">
                                    <div className="flex justify-end gap-1">
                                      <Skeleton className="h-8 w-8" />
                                      <Skeleton className="h-8 w-8" />
                                      <Skeleton className="h-8 w-8" />
                                    </div>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </>
                          ) : paginatedOrders.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={14} className="h-40 text-center align-top">
                                <div className="flex flex-col items-center gap-3 py-4">
                                  <Inbox className="h-12 w-12 text-muted-foreground" />
                                  <h3 className="text-lg font-semibold">
                                    Nenhum pedido encontrado
                                  </h3>
                                  <p className="text-sm text-muted-foreground max-w-sm">
                                    {activeSearchTerm ||
                                      dateFrom ||
                                      dateTo ||
                                      selectedStatuses.length > 0 ||
                                      selectedVendedor ||
                                      selectedDesigner ||
                                      selectedCidade ||
                                      selectedFormaEnvio
                                      ? 'Tente ajustar seus filtros de busca.'
                                      : 'Ainda não há pedidos. Crie o primeiro para começar.'}
                                  </p>
                                  {!isPwa && (
                                    <Button
                                      type="button"
                                      onClick={() => navigate('/dashboard/pedido/novo')}
                                      className="mt-1 gap-2"
                                    >
                                      <FileText className="h-4 w-4" />
                                      Novo pedido
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          ) : (
                            paginatedOrders.map((order: OrderWithItems, index: number) => {
                              const isSelected = selectedOrder?.id === order.id;
                              return (
                                <OrderTableRow
                                  key={order.id}
                                  order={order}
                                  index={index}
                                  isSelected={isSelected}
                                  selectedOrderIdsForPrint={selectedOrderIdsForPrint}
                                  setSelectedOrderIdsForPrint={setSelectedOrderIdsForPrint}
                                  printedOrderIds={printedOrderIds}

                                  isAdmin={isAdmin}
                                  isImpressaoUser={isImpressaoUser}
                                  canToggleConferencia={canToggleConferencia}
                                  canToggleImpressao={canToggleImpressao}
                                  formatOrderNumber={formatOrderNumber}
                                  isReplacementOrder={isReplacementOrder}
                                  getOrderUrgency={getOrderUrgency}
                                  handleViewOrder={handleViewOrder}
                                  handleEdit={handleEdit}
                                  handleDuplicateClick={handleDuplicateClick}
                                  handleCreateReplacementClick={handleCreateReplacementClick}
                                  handleEmitirNfClick={handleEmitirNfClick}
                                  canEmitirNf={canEmitirNf}
                                  handleDeleteClick={handleDeleteClick}
                                  handleStatusClick={handleStatusClick}
                                  setSelectedOrder={setSelectedOrder}
                                  setSelectedOrderIndex={setSelectedOrderIndex}
                                />
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </SmoothTableWrapper>
                  )}
                </div>
              </CardContent>
            </Card >

            {
              filteredOrders.length > 0 && (
                <div className="w-full bg-background border-t border-border p-4 mt-auto">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <p className="text-sm text-muted-foreground text-center lg:text-left">
                      {isBackendPaginated
                        ? `Mostrando ${page * rowsPerPage + 1} a ${Math.min((page + 1) * rowsPerPage, totalOrders)} de ${totalOrders} resultados`
                        : `Mostrando ${page * rowsPerPage + 1} a ${Math.min((page + 1) * rowsPerPage, filteredOrders.length)} de ${filteredOrders.length} resultados`}
                    </p>
                    <div className="flex flex-col sm:flex-row items-center gap-3">
                      <Select
                        value={rowsPerPage.toString()}
                        onValueChange={(value) => {
                          setRowsPerPage(Number(value));
                          setPage(0); // Resetar para primeira página ao mudar tamanho
                        }}
                      >
                        <SelectTrigger className="h-9 w-[155px] shrink-0">
                          <SelectValue placeholder="Itens por página" />
                        </SelectTrigger>
                        <SelectContent>
                          {[10, 20, 50, 100, 500].map((size) => (
                            <SelectItem key={size} value={size.toString()}>
                              {size === 500 ? 'Todos' : `${size} por página`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {/* Paginação Mobile Simplificada */}
                      <div className="flex sm:hidden items-center justify-between w-full gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPage(Math.max(0, page - 1))}
                          disabled={page === 0}
                          className="min-h-[44px] px-4 font-semibold text-xs"
                        >
                          Anterior
                        </Button>
                        <span className="text-xs font-bold text-muted-foreground">
                          Página {page + 1} de {isBackendPaginated ? totalPages : totalPagesFiltered}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const maxPage = isBackendPaginated
                              ? totalPages - 1
                              : totalPagesFiltered - 1;
                            setPage(Math.min(maxPage, page + 1));
                          }}
                          disabled={
                            isBackendPaginated
                              ? page >= totalPages - 1
                              : page >= totalPagesFiltered - 1
                          }
                          className="min-h-[44px] px-4 font-semibold text-xs"
                        >
                          Próxima
                        </Button>
                      </div>

                      {/* Paginação Desktop Numerada */}
                      <div className="hidden sm:flex items-center gap-1 flex-wrap justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPage(Math.max(0, page - 1))}
                          disabled={page === 0}
                        >
                          Anterior
                        </Button>
                        <div className="flex items-center gap-1 flex-wrap justify-center max-w-full">
                          {Array.from({
                            length: isBackendPaginated ? totalPages : totalPagesFiltered,
                          }).map((_, index) => (
                            <Button
                              key={index}
                              variant={index === page ? 'default' : 'outline'}
                              size="sm"
                              onClick={() => setPage(index)}
                              className="min-w-[40px]"
                            >
                              {index + 1}
                            </Button>
                          ))}
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const maxPage = isBackendPaginated
                              ? totalPages - 1
                              : totalPagesFiltered - 1;
                            setPage(Math.min(maxPage, page + 1));
                          }}
                          disabled={
                            isBackendPaginated
                              ? page >= totalPages - 1
                              : page >= totalPagesFiltered - 1
                          }
                        >
                          Próxima
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            }
          </>
        )
        }

        {/* Botão flutuante Novo Pedido - Removido no PWA conforme solicitado */}



        {/* Modals restored locally */}
        <PrintPreviewModal
          isOpen={isBulkPreviewOpen}
          onClose={() => setIsBulkPreviewOpen(false)}
          pdfBlob={bulkPdfBlob}
          filename={bulkPdfFilename}
          title="Pré-visualização - Impressão em Lote"
        />

        <ShortcutsHelp
          open={useModalStore.getState().shortcutsModalOpen}
          onOpenChange={(open) => {
            if (open) useModalStore.getState().openShortcutsModal();
            else useModalStore.getState().closeShortcutsModal();
          }}
          shortcuts={shortcuts}
          title="Atalhos — Lista de pedidos"
        />

        {/* Modals unificados via store */}
        <OrderModalsProvider />
        <OmieNotaFiscalModal
          isOpen={Boolean(omieNfOrder)}
          onClose={() => setOmieNfOrder(null)}
          order={omieNfOrder}
          onStatusUpdated={(orderId, st) => {
            setOrders((prev) =>
              prev.map((o) =>
                o.id === orderId
                  ? {
                      ...o,
                      omie_nf_status: st.status,
                      omie_numero_nf: st.numero_nf ?? o.omie_numero_nf,
                      omie_link_danfe: st.link_danfe ?? o.omie_link_danfe,
                      omie_link_xml: st.link_xml ?? o.omie_link_xml,
                    }
                  : o
              )
            );
          }}
        />

        {/* Painel Lateral de Contexto - DESABILITADO */}
        {/* 
      <OrderContextPanel
        order={selectedOrder}
        isOpen={contextPanelOpen}
        onClose={handleCloseContextPanel}
        onEdit={(orderId) => {
          const order = orders.find(o => o.id === orderId);
          if (order) {
            handleEdit(order);
          }
        }}
        onDelete={(orderId) => handleDeleteClick(orderId)}
        onPrint={(orderId) => {
          const order = orders.find(o => o.id === orderId);
          if (order) {
            setSelectedOrderIdsForPrint([orderId]);
            setTimeout(() => handlePrintSelected(), 100);
          }
        }}
        onStatusChange={(orderId, field, value) => {
          const order = orders.find(o => o.id === orderId);
          if (order) {
            const fieldLabels: Record<string, string> = {
              financeiro: 'Financeiro',
              conferencia: 'Conferência',
              sublimacao: 'Sublimação',
              costura: 'Costura',
              expedicao: 'Expedição',
            };
            handleStatusClick(orderId, field, !value, fieldLabels[field] || field);
          }
        }}
        isAdmin={isAdmin}
      />
      */}
      </div >
    </>
  );
}
