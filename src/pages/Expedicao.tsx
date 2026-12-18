import { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { OrderWithItems, OrderStatus } from '../types';
import { api } from '../services/api';
import { usePageCacheStore } from '../store/pageCacheStore';
import { useOrderRefresh } from '../hooks/useRealtimeNotifications';
import { useToday } from '../hooks/useToday';
import { useExpedicaoQueue } from '../hooks/useExpedicaoQueue';
import { isNetworkError } from '../utils/expedicaoQueue';
import { useToast } from '@/hooks/use-toast';
import ExpedicaoCard from '../components/ExpedicaoCard';
import ExpedicaoDrawer from '../components/ExpedicaoDrawer';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Checkbox } from '../components/ui/checkbox';
import { ToastAction } from '../components/ui/toast';
import {
  Truck,
  Search,
  CheckCircle2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Layers,
  CheckCheck,
  WifiOff,
} from 'lucide-react';
import { logger } from '@/utils/logger';
import { utcToLocalDateString } from '@/utils/date';

const isCanceledOrder = (order?: OrderWithItems | null): boolean => {
  if (!order) return true;
  const raw = String(order.status ?? '').trim().toLowerCase();
  return order.status === OrderStatus.Cancelado || raw === 'cancelado';
};

// Pedido já concluído na produção (costura ou marcado como pronto)
const isReadyToShip = (order: OrderWithItems): boolean => Boolean(order.pronto || order.costura);

const SEM_FORMA_ENVIO = 'SEM FORMA DE ENVIO';

// Chave única de forma de envio: usada nos chips, no filtro e no agrupamento
const normalizeForma = (order?: OrderWithItems | null): string =>
  (order?.forma_envio || '').trim().toUpperCase() || SEM_FORMA_ENVIO;

// Helpers para garantir datas locais no fuso do usuário (evita problemas de UTC após 21h)
const getLocalDateString = (d = new Date()): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getPastLocalDateString = (daysAgo: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateString(d);
};

const getFutureLocalDateString = (daysAhead: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return getLocalDateString(d);
};

// Intervalo de datas de entrega já carregado do servidor (vazio = sem limite)
interface DateRange {
  start?: string;
  end?: string;
}

const rangeCovers = (loaded: DateRange | null, need: DateRange): boolean => {
  if (!loaded) return false;
  const startOk = !loaded.start || (!!need.start && loaded.start <= need.start);
  const endOk = !loaded.end || (!!need.end && loaded.end >= need.end);
  return startOk && endOk;
};

const parseRangeKey = (key: string): DateRange | null => {
  try {
    const parsed = JSON.parse(key);
    if (parsed && typeof parsed === 'object' && parsed.v === 2) {
      return { start: parsed.start, end: parsed.end };
    }
  } catch {
    // chave antiga/inválida: força nova busca
  }
  return null;
};

// Reaproveita os objetos que não mudaram: evita re-render da lista inteira a cada refresh em segundo plano
const mergeOrders = (prev: OrderWithItems[], next: OrderWithItems[]): OrderWithItems[] => {
  const prevById = new Map(prev.map((o) => [o.id, o]));
  let changed = prev.length !== next.length;
  const merged = next.map((n, i) => {
    const p = prevById.get(n.id);
    if (p && JSON.stringify(p) === JSON.stringify(n)) {
      if (prev[i] !== p) changed = true;
      return p;
    }
    changed = true;
    return n;
  });
  return changed ? merged : prev;
};

export type DatePreset ='fila_hoje' | 'apenas_hoje' | 'semana' | 'todos' | 'customizado';
export type ViewTab = 'todos' | 'atrasados' | 'hoje' | 'expedidos';

export default function Expedicao() {
  const refreshTrigger = useOrderRefresh();
  const { toast } = useToast();

  // Atualiza sozinho na virada do dia (app aberto de um dia para o outro)
  const hojeLocal = useToday();

  const expedicaoCache = usePageCacheStore((state) => state.expedicaoCache);
  const setExpedicaoCache = usePageCacheStore((state) => state.setExpedicaoCache);

  // Preset padrão 'fila_hoje': traz pedidos com entrega até hoje (incluindo atrasados pendentes)
  const [datePreset, setDatePreset] = useState<DatePreset>(() => expedicaoCache.datePreset);
  const [dataInicio, setDataInicio] = useState<string>(() => expedicaoCache.dataInicio);
  const [dataFim, setDataFim] = useState<string>(() => expedicaoCache.dataFim);
  const [searchQuery, setSearchQuery] = useState(() => expedicaoCache.searchQuery);
  // Teclado numérico no celular para digitar o final do número do pedido
  const [numericKeyboard, setNumericKeyboard] = useState(false);
  // Filtro por forma de envio (chips), separado da busca textual
  const [formaFilter, setFormaFilter] = useState<string>(() => expedicaoCache.formaFilter ?? '');
  
  // Abas e sub-filtros operacionais
  const [activeTab, setActiveTab] = useState<ViewTab>(() => expedicaoCache.activeTab);
  const [apenasProntosProducao, setApenasProntosProducao] = useState(() => expedicaoCache.apenasProntosProducao);

  // Estados dos dados e UI
  const [orders, setOrders] = useState<OrderWithItems[]>(() => expedicaoCache.orders);
  const [loading, setLoading] = useState(() => expedicaoCache.orders.length === 0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(() => expedicaoCache.orders.length === 0);

  useEffect(() => {
    setExpedicaoCache({
      datePreset,
      dataInicio,
      dataFim,
      searchQuery,
      formaFilter,
      activeTab,
      apenasProntosProducao,
    });
  }, [
    datePreset,
    dataInicio,
    dataFim,
    searchQuery,
    formaFilter,
    activeTab,
    apenasProntosProducao,
    setExpedicaoCache,
  ]);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);
  const [isExpeditingGroup, setIsExpeditingGroup] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Estados do Drawer de Detalhes
  const [selectedOrder, setSelectedOrder] = useState<OrderWithItems | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isConfirmingExpedition, setIsConfirmingExpedition] = useState(false);

  // Seleção múltipla de cards (expedir/desfazer um subconjunto)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Confirmação ao expedir grupo com pedidos ainda não prontos na produção
  const [groupConfirm, setGroupConfirm] = useState<{
    groupName: string;
    readyIds: number[];
    notReadyOrders: OrderWithItems[];
  } | null>(null);

  // Referências para controlar debounce e chamadas estáveis
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const ordersRef = useRef<OrderWithItems[]>([]);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  // Função para aplicar os limites de datas a partir do preset selecionado
  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const hoje = new Date();
    const hojeStr = getLocalDateString(hoje);

    if (preset === 'fila_hoje') {
      // 60 dias atrás até hoje: garante que todos os atrasados pendentes que precisam sair hoje sejam incluídos
      setDataInicio(getPastLocalDateString(60));
      setDataFim(hojeStr);
    } else if (preset === 'apenas_hoje') {
      setDataInicio(hojeStr);
      setDataFim(hojeStr);
    } else if (preset === 'semana') {
      const diaDaSemana = hoje.getDay();
      const diffParaSegunda = diaDaSemana === 0 ? -6 : 1 - diaDaSemana;
      const segunda = new Date(hoje);
      segunda.setDate(hoje.getDate() + diffParaSegunda);

      const domingo = new Date(segunda);
      domingo.setDate(segunda.getDate() + 6);

      setDataInicio(getLocalDateString(segunda));
      setDataFim(getLocalDateString(domingo));
    } else if (preset === 'todos') {
      setDataInicio('');
      setDataFim('');
    }
  };

  // Faixa que o usuário quer ver (filtro) e faixa que realmente buscamos no servidor.
  // Presets comuns (fila de hoje / hoje / semana) usam uma janela base única e filtram no cliente,
  // então alternar entre eles não dispara nova requisição.
  const needRange = useMemo<DateRange>(
    () =>
      datePreset === 'todos'
        ? {}
        : { start: dataInicio || undefined, end: dataFim || undefined },
    [datePreset, dataInicio, dataFim]
  );

  const fetchRange = useMemo<DateRange>(() => {
    if (datePreset === 'todos') return {};
    if (datePreset === 'customizado') return needRange;
    return { start: getPastLocalDateString(60), end: getFutureLocalDateString(7) };
  }, [datePreset, needRange]);

  const pendingOpsRef = useRef(0);
  const loadedRangeRef = useRef<DateRange | null>(parseRangeKey(expedicaoCache.lastQueryKey));
  const requestSeqRef = useRef(0);

  // Carregar pedidos
  const loadOrders = useCallback(
    async (isBackground = false) => {
      // Com ações ainda guardadas na fila, o servidor não reflete o que já foi feito: não sobrescreve
      if (pendingOpsRef.current > 0 && isBackground) return;

      // Respostas antigas (de um filtro anterior) nunca sobrescrevem uma busca mais nova
      const seq = ++requestSeqRef.current;

      // Só mostra tela de carregamento cheia se for a primeira vez e ainda não tivermos pedidos
      if (!isBackground && ordersRef.current.length === 0) {
        setLoading(true);
      }
      // Atualizações em segundo plano (WebSocket) são silenciosas: sem barra nem spinner
      if (!isBackground) setIsRefreshing(true);

      try {
        const fetchedOrders =
          typeof api.getOrders === 'function'
            ? await api.getOrders({
                data_inicio: fetchRange.start,
                data_fim: fetchRange.end,
                date_mode: 'entrega',
              })
            : (
                await api.getOrdersPaginated(
                  1,
                  1000,
                  undefined,
                  undefined,
                  fetchRange.start,
                  fetchRange.end,
                  undefined,
                  undefined,
                  'entrega'
                )
              ).orders || [];
        if (seq !== requestSeqRef.current) return;

        loadedRangeRef.current = fetchRange;
        setOrders((prev) => mergeOrders(prev, fetchedOrders));
        setExpedicaoCache({
          orders: fetchedOrders,
          lastQueryKey: JSON.stringify({ v: 2, start: fetchRange.start, end: fetchRange.end }),
          lastFetchTime: Date.now(),
        });
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        logger.error('Erro ao buscar pedidos para expedição:', err);
        // Só exibe toast de erro se a tela estiver visível e não for background imperceptível
        if (!isBackground) {
          toast({
            title: 'Erro',
            description: 'Não foi possível carregar os pedidos da expedição.',
            variant: 'destructive',
          });
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
          setIsInitialLoad(false);
        }
      }
    },
    [fetchRange, setExpedicaoCache, toast]
  );

  const loadOrdersRef = useRef(loadOrders);
  useEffect(() => {
    loadOrdersRef.current = loadOrders;
  }, [loadOrders]);

  // Fila offline: ações feitas sem rede ficam guardadas e são reenviadas quando a conexão volta
  const {
    pending: pendingOps,
    isOnline,
    enqueue: enqueueOffline,
    flush: flushOffline,
  } = useExpedicaoQueue((result) => {
    toast({
      title: result.dropped > 0 ? 'Fila enviada com avisos' : 'Conexão restabelecida',
      description:
        result.dropped > 0
          ? 'Algumas ações guardadas não puderam ser aplicadas (o pedido pode ter mudado). Confira a lista.'
          : 'As ações guardadas sem conexão foram enviadas.',
      variant: result.dropped > 0 ? 'destructive' : 'success',
    });
    void loadOrdersRef.current(true);
  });

  // Marca localmente (otimista) o resultado de uma ação guardada na fila
  const applyOfflineLocally = (ids: number[], expedir: boolean) => {
    const idSet = new Set(ids);
    setOrders((prev) =>
      prev.map((o) =>
        idSet.has(o.id)
          ? expedir
            ? { ...o, conferencia: true, sublimacao: true, costura: true, expedicao: true, pronto: true, status: OrderStatus.Concluido }
            : { ...o, expedicao: false }
          : o
      )
    );
  };

  const queueOffline = (ids: number[], expedir: boolean) => {
    enqueueOffline(expedir ? 'expedir' : 'desfazer', ids);
    applyOfflineLocally(ids, expedir);
    toast({
      title: 'Sem conexão: ação guardada',
      description: `${ids.length} pedido(s) ${expedir ? 'serão expedidos' : 'terão a expedição desfeita'} assim que a rede voltar.`,
      variant: 'success',
    });
  };

  useEffect(() => {
    pendingOpsRef.current = pendingOps;
  }, [pendingOps]);

  // Virou o dia com a tela aberta: recalcula o período dos presets e atualiza em segundo plano
  const lastDayRef = useRef(hojeLocal);
  useEffect(() => {
    if (lastDayRef.current === hojeLocal) return;
    lastDayRef.current = hojeLocal;
    if (datePreset !== 'customizado' && datePreset !== 'todos') {
      applyDatePreset(datePreset);
    }
    loadOrdersRef.current(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hojeLocal]);

  // Presets salvos no cache podem estar com datas de outro dia: recalcula ao abrir a tela
  useEffect(() => {
    if (datePreset !== 'customizado' && datePreset !== 'todos') {
      applyDatePreset(datePreset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Carregamento inicial (stale-while-revalidate) e mudanças de filtro de datas.
  // Se o que já está em memória cobre o filtro novo, nada é buscado: o filtro é aplicado no cliente.
  const mountedRef = useRef(false);
  useEffect(() => {
    const isMount = !mountedRef.current;
    mountedRef.current = true;

    if (rangeCovers(loadedRangeRef.current, needRange)) {
      setLoading(false);
      if (!isMount) return;
      const cache = usePageCacheStore.getState().expedicaoCache;
      const isFresh = cache.orders.length > 0 && Date.now() - cache.lastFetchTime < 15000;
      if (!isFresh) loadOrders(true);
      return;
    }

    // Período personalizado: espera o usuário terminar de digitar a data
    const timer = setTimeout(() => loadOrders(false), datePreset === 'customizado' ? 400 : 0);
    return () => clearTimeout(timer);
  }, [loadOrders, needRange, datePreset]);

  // Escutar evento global de atualização suave (Ctrl+R)
  useEffect(() => {
    const handleSoftRefresh = () => {
      loadOrdersRef.current(false);
    };
    window.addEventListener('sgp:soft-refresh', handleSoftRefresh);
    return () => window.removeEventListener('sgp:soft-refresh', handleSoftRefresh);
  }, []);

  // Atualizações em tempo real via WebSocket com Debounce inteligente
  // Não recarrega com tela cheia, mantém os dados visíveis e atualiza suavemente
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  useEffect(() => {
    // Só recarrega quando chega um evento novo (não logo após abrir a tela)
    if (refreshTrigger === lastRefreshTriggerRef.current) return;
    if (isInitialLoad) return;
    lastRefreshTriggerRef.current = refreshTrigger;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      loadOrdersRef.current(true);
    }, 1500);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [refreshTrigger, isInitialLoad]);

  // Pedidos dentro do período selecionado (filtro aplicado no cliente sobre o que já foi carregado)
  const visibleOrders = useMemo(() => {
    const { start, end } = needRange;
    if (!start && !end) return orders || [];
    return (orders || []).filter((o) => {
      const entrega = o?.data_entrega ? o.data_entrega.split('T')[0].split(' ')[0].trim() : '';
      if (!entrega) return false;
      if (start && entrega < start) return false;
      if (end && entrega > end) return false;
      return true;
    });
  }, [orders, needRange]);

  // Busca com baixa prioridade: digitar não trava a lista
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Estatísticas e contadores consolidados
  const stats = useMemo(() => {
    const hojeStr = hojeLocal;

    let totalAguardando = 0;
    let expedidosHoje = 0;
    let expedidosTotal = 0;
    let totalVisiveis = 0;
    let atrasados = 0;
    let aguardandoHoje = 0;
    let prontosParaEmbalar = 0;

    // Contagem por forma de envio
    const formasEnvioMap: Record<string, number> = {};

    visibleOrders.forEach((o) => {
      if (!o || isCanceledOrder(o)) return;
      const entrega = o.data_entrega ? o.data_entrega.split('T')[0] : '';
      const isExpedido = !!o.expedicao;
      totalVisiveis++;

      if (isExpedido) {
        expedidosTotal++;
      } else {
        totalAguardando++;
        if (entrega && entrega < hojeStr) {
          atrasados++;
        } else if (entrega === hojeStr) {
          aguardandoHoje++;
        }

        // Se está concluído na costura ou marcado como pronto geral
        if (isReadyToShip(o)) {
          prontosParaEmbalar++;
        }

        // Agrupar formas de envio pendentes
        const forma = normalizeForma(o);
        formasEnvioMap[forma] = (formasEnvioMap[forma] || 0) + 1;
      }
    });

    // "Expedidos hoje" usa a data em que foi expedido (fuso local), sobre tudo o que está carregado,
    // independente do período de entrega selecionado
    expedidosHoje = (orders || []).filter(
      (o) => o && !isCanceledOrder(o) && !!o.expedicao && utcToLocalDateString(o.data_expedicao) === hojeStr
    ).length;

    return {
      totalAguardando,
      expedidosHoje,
      expedidosTotal,
      totalVisiveis,
      atrasados,
      aguardandoHoje,
      prontosParaEmbalar,
      formasEnvioMap,
    };
  }, [visibleOrders, orders, hojeLocal]);

  // Filtrar e agrupar pedidos
  const groupedOrders = useMemo(() => {
    const hojeStr = hojeLocal;

    const filtered = visibleOrders.filter((order) => {
      if (!order || isCanceledOrder(order)) return false;
      const isExpedido = !!order.expedicao;
      const entrega = order.data_entrega ? order.data_entrega.split('T')[0] : '';
      const isAtrasado = !isExpedido && !!entrega && entrega < hojeStr;
      const isEntregaHoje = entrega === hojeStr;

      // Filtro da aba selecionada
      if (activeTab === 'atrasados' && !isAtrasado) return false;
      if (activeTab === 'hoje' && (!isEntregaHoje || isExpedido)) return false;
      if (activeTab === 'expedidos' && !isExpedido) return false;

      // Aba 'Pendentes' nunca mostra o que já foi expedido
      if (activeTab === 'todos' && isExpedido) return false;

      // Filtro por forma de envio (chips)
      if (formaFilter && normalizeForma(order) !== formaFilter) return false;

      // Filtro de Prontos na Produção
      if (apenasProntosProducao && !isReadyToShip(order)) {
        return false;
      }

      // Busca textual abrangente (cliente, número, cidade, estado, forma de envio)
      if (deferredSearchQuery.trim()) {
        const query = deferredSearchQuery.toLowerCase().trim();
        const clienteName = (order.cliente || order.customer_name || '').toLowerCase();
        const numStr = String(order.numero || order.id || '').toLowerCase();
        const cidade = (order.cidade_cliente || '').toLowerCase();
        const formaEnvio = (order.forma_envio || '').toLowerCase();

        // Só dígitos (ex.: "4" ou "0014"): procura pelo FINAL do número do pedido, como se fala na bancada
        const onlyDigits = /^#?\d+$/.test(query);
        if (onlyDigits) {
          const digits = query.replace('#', '');
          const numNoZeros = numStr.replace(/^0+(?=\d)/, '');
          const endsWithNumber =
            numStr.endsWith(digits) || numNoZeros.endsWith(digits.replace(/^0+(?=\d)/, ''));
          return endsWithNumber || String(order.id) === digits;
        }

        const matchText =
          clienteName.includes(query) ||
          numStr.includes(query) ||
          cidade.includes(query) ||
          formaEnvio.includes(query);

        if (!matchText) return false;
      }

      return true;
    });

    // Agrupamento por forma de envio
    const groups: Record<string, OrderWithItems[]> = {};
    filtered.forEach((order) => {
      const envioKey = normalizeForma(order);
      if (!groups[envioKey]) {
        groups[envioKey] = [];
      }
      groups[envioKey].push(order);
    });

    // Ordenação dos grupos e pedidos internos:
    // Pedidos atrasados primeiro, depois por data de entrega mais próxima
    const sortedGroups: Record<string, OrderWithItems[]> = {};
    Object.keys(groups)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .forEach((key) => {
        sortedGroups[key] = (groups[key] || []).filter(Boolean).sort((a, b) => {
          if (!a || !b) return 0;
          // Atrasados primeiro
          const aAtrasado = !a.expedicao && a.data_entrega && a.data_entrega.split('T')[0] < hojeStr ? 1 : 0;
          const bAtrasado = !b.expedicao && b.data_entrega && b.data_entrega.split('T')[0] < hojeStr ? 1 : 0;
          if (aAtrasado !== bAtrasado) return bAtrasado - aAtrasado;

          // Urgência ALTA primeiro
          const aUrgente = a.prioridade === 'ALTA' ? 1 : 0;
          const bUrgente = b.prioridade === 'ALTA' ? 1 : 0;
          if (aUrgente !== bUrgente) return bUrgente - aUrgente;

          // Data de entrega cronológica
          const dateA = a.data_entrega ? new Date(a.data_entrega).getTime() : 0;
          const dateB = b.data_entrega ? new Date(b.data_entrega).getTime() : 0;
          return dateA - dateB;
        });
      });

    return sortedGroups;
  }, [visibleOrders, deferredSearchQuery, formaFilter, activeTab, apenasProntosProducao, hojeLocal]);

  // Total de pedidos exibidos no momento
  const totalExibidos = useMemo(() => {
    return Object.values(groupedOrders).reduce((acc, list) => acc + list.length, 0);
  }, [groupedOrders]);

  // Ação de Toggle Expedição (Marcar / Desmarcar).
  // O servidor é a fonte da verdade: ao expedir conclui as etapas pendentes e guarda o estado anterior;
  // ao desfazer, restaura esse estado. O cliente só envia a intenção.
  const handleToggleExpedition = async (orderId: number, currentStatus: boolean, isUndo = false) => {
    setUpdatingOrderId(orderId);
    const newStatus = !currentStatus;
    try {
      const order = ordersRef.current.find((o) => o.id === orderId);
      if (!order) return;

      // Já sabemos que está offline: guarda na fila sem tentar (evita falsos alarmes de "API fora do ar")
      if (!navigator.onLine) {
        queueOffline([orderId], newStatus);
        return;
      }

      const updated = await api.updateOrderStatus(
        newStatus
          ? { id: orderId, expedicao: true, pronto: true, status: OrderStatus.Concluido }
          : { id: orderId, expedicao: false }
      );

      // O que o servidor devolveu vence; o estado local só preenche o que faltar na resposta
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                ...(newStatus ? { conferencia: true, sublimacao: true, costura: true } : {}),
                ...updated,
                expedicao: updated.expedicao ?? newStatus,
              }
            : o
        )
      );

      if (!isUndo && newStatus) {
        toast({
          title: 'Pedido expedido!',
          description: `Pedido #${order.numero || order.id} foi marcado como expedido.`,
          variant: 'success',
          duration: 7000,
          action: (
            <ToastAction altText="Desfazer" onClick={() => handleToggleExpedition(orderId, true, true)}>
              Desfazer
            </ToastAction>
          ),
        });
      } else {
        toast({
          title: newStatus ? 'Pedido expedido!' : 'Expedição desfeita!',
          description: `O pedido #${order.numero || order.id} foi atualizado com sucesso.`,
          variant: 'success',
        });
      }
    } catch (err) {
      if (isNetworkError(err)) {
        queueOffline([orderId], newStatus);
        return;
      }
      logger.error('Erro ao atualizar expedição:', err);
      toast({
        title: 'Erro',
        description: 'Não foi possível atualizar o status de expedição.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingOrderId(null);
    }
  };

  // Desfaz a expedição de um lote: o servidor restaura o estado anterior de cada pedido
  const handleDesfazerGrupo = async (ids: number[]) => {
    if (!navigator.onLine) {
      queueOffline(ids, false);
      return;
    }
    try {
      const { count } = await api.batchUndoExpedition(ids);
      await loadOrdersRef.current(true);
      toast({
        title: 'Expedição desfeita!',
        description: `${count} pedido(s) voltaram ao estado anterior.`,
        variant: 'success',
      });
    } catch (err) {
      if (isNetworkError(err)) {
        queueOffline(ids, false);
        return;
      }
      logger.error('Erro ao desfazer expedição do grupo:', err);
      toast({
        title: 'Erro',
        description: 'Não foi possível desfazer a expedição do grupo.',
        variant: 'destructive',
      });
    }
  };

  // Expede um conjunto de pedidos em 1 requisição atômica (/pedidos/batch-status)
  const expedirPedidos = async (groupName: string, ids: number[]) => {
    if (ids.length === 0) return;
    if (!navigator.onLine) {
      queueOffline(ids, true);
      setSelectedIds(new Set());
      return;
    }
    setIsExpeditingGroup(groupName);
    try {
      await api.batchUpdateStatus(ids, OrderStatus.Concluido, { expedicao: true });
      const idSet = new Set(ids);
      setSelectedIds((prev) => new Set([...prev].filter((id) => !idSet.has(id))));
      if ('vibrate' in navigator) {
        try {
          navigator.vibrate([60, 40, 80]);
        } catch {
          // vibração é opcional
        }
      }
      setOrders((prev) =>
        prev.map((o) =>
          idSet.has(o.id)
            ? {
                ...o,
                conferencia: true,
                sublimacao: true,
                costura: true,
                expedicao: true,
                pronto: true,
                status: OrderStatus.Concluido,
              }
            : o
        )
      );
      toast({
        title: 'Grupo expedido!',
        description: `${ids.length} pedidos expedidos em lote com sucesso.`,
        variant: 'success',
        duration: 10000,
        action: (
          <ToastAction altText="Desfazer" onClick={() => handleDesfazerGrupo(ids)}>
            Desfazer
          </ToastAction>
        ),
      });
    } catch (err) {
      if (isNetworkError(err)) {
        queueOffline(ids, true);
        setSelectedIds(new Set());
        return;
      }
      logger.error('Erro ao expedir grupo:', err);
      toast({
        title: 'Erro',
        description: 'Não foi possível expedir todos os pedidos do grupo.',
        variant: 'destructive',
      });
    } finally {
      setIsExpeditingGroup(null);
    }
  };

  // Clique em "Expedir Restantes": se houver pedidos que a produção ainda não concluiu,
  // pede confirmação (expedir força as etapas como concluídas).
  const handleExpedirGrupo = (groupName: string, groupOrdersList: OrderWithItems[]) => {
    const pendentes = groupOrdersList.filter((o) => !o.expedicao && !isCanceledOrder(o));
    if (pendentes.length === 0) return;

    const prontos = pendentes.filter((o) => isReadyToShip(o));
    if (prontos.length === pendentes.length) {
      void expedirPedidos(groupName, pendentes.map((o) => o.id));
      return;
    }
    setGroupConfirm({
      groupName,
      readyIds: prontos.map((o) => o.id),
      notReadyOrders: pendentes.filter((o) => !isReadyToShip(o)),
    });
  };

  const handleConfirmExpeditionFromDrawer = async (orderId: number) => {
    setIsConfirmingExpedition(true);
    await handleToggleExpedition(orderId, false);
    setIsConfirmingExpedition(false);
    setDrawerOpen(false);
  };

  const toggleSelect = useCallback((orderId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  }, []);

  // Seleciona (ou limpa) todos os pedidos do grupo
  const toggleSelectGroup = (list: OrderWithItems[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = list.length > 0 && list.every((o) => next.has(o.id));
      list.forEach((o) => (allSelected ? next.delete(o.id) : next.add(o.id)));
      return next;
    });
  };

  // Só mantém na seleção o que ainda existe na lista carregada
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const existing = new Set(orders.map((o) => o.id));
      const next = new Set([...prev].filter((id) => existing.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [orders]);

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedIds.has(o.id) && !isCanceledOrder(o)),
    [orders, selectedIds]
  );
  const selectedPending = selectedOrders.filter((o) => !o.expedicao);
  const selectedExpedited = selectedOrders.filter((o) => o.expedicao);

  const handleOpenDetails = (order: OrderWithItems) => {
    setSelectedOrder(order);
    setDrawerOpen(true);
  };

  const toggleGroupCollapse = (groupName: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  };

  return (
    <div className="space-y-4 md:space-y-6 max-w-7xl mx-auto px-4 md:px-6 py-4">
      {/* Barra de sincronização sutil (sem flash de tela) */}
      {isRefreshing && orders.length > 0 && (
        <div className="h-1 w-full bg-primary/20 overflow-hidden rounded-full">
          <div className="h-full bg-primary animate-pulse w-full" />
        </div>
      )}

      {/* Aviso de conexão / ações guardadas */}
      {(!isOnline || pendingOps > 0) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-4 py-2.5 text-sm font-semibold text-amber-900 dark:text-amber-200"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            {!isOnline ? 'Sem conexão. ' : 'Conexão instável. '}
            {pendingOps > 0
              ? `${pendingOps} ação(ões) aguardando envio.`
              : 'As ações serão guardadas e enviadas quando a rede voltar.'}
          </span>
          {pendingOps > 0 && isOnline && (
            <Button size="sm" variant="outline" onClick={() => void flushOffline()} className="h-8">
              Enviar agora
            </Button>
          )}
        </div>
      )}

      {/* Header da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <Truck className="h-7 w-7 text-primary" />
            Expedição
          </h1>
          <p className="text-muted-foreground text-sm">
            {totalExibidos} pedido(s) na lista · {stats.expedidosHoje} expedido(s) hoje
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadOrders(false)}
            disabled={isRefreshing}
            className="h-10 px-4 font-semibold text-sm gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`} />
            {isRefreshing ? 'Atualizando...' : 'Atualizar'}
          </Button>
        </div>
      </div>

      {/* Busca, leitor e período */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <Input
            id="searchQuery"
            placeholder="Nº do pedido, cliente ou cidade"
            inputMode={numericKeyboard ? 'numeric' : 'search'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-11 pr-9 h-12 text-base rounded-xl"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground font-bold p-1"
            >
              ✕
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant={numericKeyboard ? 'secondary' : 'outline'}
            aria-pressed={numericKeyboard}
            onClick={() => setNumericKeyboard((v) => !v)}
            className="h-12 px-4 rounded-xl font-bold"
            title="Alternar teclado numérico para buscar pelo número do pedido"
          >
            {numericKeyboard ? 'abc' : '123'}
          </Button>
          <select
            aria-label="Período de entrega"
            value={datePreset}
            onChange={(e) => applyDatePreset(e.target.value as DatePreset)}
            className="h-12 rounded-xl border border-input bg-background px-3 text-sm font-semibold"
          >
            <option value="fila_hoje">Hoje e atrasados</option>
            <option value="apenas_hoje">Só hoje</option>
            <option value="semana">Esta semana</option>
            <option value="todos">Todos os períodos</option>
            <option value="customizado">Escolher datas…</option>
          </select>
        </div>
      </div>

      {datePreset === 'customizado' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="dataInicio" className="text-xs font-semibold text-muted-foreground">
              De
            </Label>
            <Input
              id="dataInicio"
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
              className="h-10 min-w-[140px]"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dataFim" className="text-xs font-semibold text-muted-foreground">
              Até
            </Label>
            <Input
              id="dataFim"
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
              className="h-10 min-w-[140px]"
            />
          </div>
        </div>
      )}

      {/* Abas: único resumo da fila */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist">
          {(
            [
              { id: 'todos', label: 'Pendentes', count: stats.totalAguardando, active: 'bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900', idle: 'bg-muted/60 text-muted-foreground hover:bg-muted' },
              { id: 'atrasados', label: 'Atrasados', count: stats.atrasados, active: 'bg-rose-600 text-white', idle: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100' },
              { id: 'hoje', label: 'Hoje', count: stats.aguardandoHoje, active: 'bg-blue-600 text-white', idle: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 hover:bg-blue-100' },
              { id: 'expedidos', label: 'Expedidos', count: stats.expedidosTotal, active: 'bg-emerald-600 text-white', idle: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 h-10 rounded-lg text-sm font-bold whitespace-nowrap transition-colors ${
                activeTab === tab.id ? tab.active : tab.idle
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 px-3 h-10 rounded-lg border bg-background">
          <Checkbox
            id="apenasProntosProducao"
            checked={apenasProntosProducao}
            onCheckedChange={(checked) => setApenasProntosProducao(checked === true)}
            className="w-4 h-4"
          />
          <Label htmlFor="apenasProntosProducao" className="text-sm font-semibold cursor-pointer select-none">
            Só prontos ({stats.prontosParaEmbalar})
          </Label>
        </div>
      </div>

      {/* Resumo por Formas de Envio (Chips de conferência rápida) */}
      {Object.keys(stats.formasEnvioMap).length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
          <span className="text-muted-foreground font-bold uppercase text-[10px] shrink-0 flex items-center gap-1">
            <Layers className="h-3.5 w-3.5" /> Fila por Envio:
          </span>
          {Object.entries(stats.formasEnvioMap).map(([forma, qtd]) => (
            <button
              key={forma}
              onClick={() => setFormaFilter(forma === formaFilter ? '' : forma)}
              className={`px-2.5 py-1 rounded-lg border font-semibold shrink-0 transition-all ${
                formaFilter === forma
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-muted/50 hover:bg-muted text-foreground border-border/70'
              }`}
            >
              {forma}: <span className="font-extrabold">{qtd}</span>
            </button>
          ))}
          {formaFilter && (
            <button
              onClick={() => setFormaFilter('')}
              className="text-[11px] text-muted-foreground hover:text-foreground underline px-1"
            >
              Limpar filtro
            </button>
          )}
        </div>
      )}

      {/* Listagem de Grupos */}
      <div className={`space-y-6 ${selectedIds.size > 0 ? "pb-44" : "pb-24"} sm:pb-20`}>
        {loading && orders.length === 0 ? (
          <div className="py-20 text-center space-y-4">
            <RefreshCw className="h-8 w-8 animate-spin text-primary mx-auto" />
            <p className="text-sm text-muted-foreground font-semibold">Carregando fila de expedição...</p>
          </div>
        ) : Object.keys(groupedOrders).length === 0 ? (
          <Card className="border border-dashed border-border/80">
            <CardContent className="py-12 text-center space-y-3">
              <Truck className="h-12 w-12 text-slate-400 mx-auto" />
              <h3 className="font-bold text-lg text-foreground">Nenhum pedido na fila atual</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                {activeTab === 'atrasados'
                  ? 'Parabéns! Não há nenhum pedido atrasado pendente de envio.'
                  : activeTab === 'hoje'
                  ? 'Não há pedidos pendentes com data de entrega para hoje.'
                  : activeTab === 'expedidos'
                  ? 'Nenhum pedido expedido no período selecionado.'
                  : 'Nenhum pedido pendente para os filtros selecionados.'}
              </p>
              {activeTab !== 'todos' && (
                <Button variant="outline" size="sm" onClick={() => setActiveTab('todos')} className="mt-2 text-sm font-semibold">
                  Ver pendentes
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          Object.entries(groupedOrders).map(([groupName, list]) => {
            const isCollapsed = collapsedGroups[groupName] || false;
            const pendentesGrupo = list.filter((o) => !o.expedicao).length;

            return (
              <div
                key={groupName}
                className="space-y-3 bg-slate-50/60 dark:bg-slate-900/20 p-3 md:p-4 rounded-xl border border-border/60 shadow-sm"
              >
                {/* Header do Grupo */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div
                    onClick={() => toggleGroupCollapse(groupName)}
                    className="flex items-center gap-2 cursor-pointer select-none group w-full sm:w-auto"
                  >
                    {isCollapsed ? (
                      <ChevronDown className="h-6 w-6 text-slate-400 group-hover:text-primary transition-colors shrink-0" />
                    ) : (
                      <ChevronUp className="h-6 w-6 text-slate-400 group-hover:text-primary transition-colors shrink-0" />
                    )}

                    <div className="flex flex-col">
                      <h3 className="text-lg font-black text-foreground group-hover:text-primary transition-colors tracking-tight flex items-center gap-2">
                        {groupName}
                        <span className="text-xs font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                          {list.length}
                        </span>
                      </h3>

                      <span className="text-xs text-muted-foreground font-semibold mt-0.5">
                        {pendentesGrupo > 0 ? `${pendentesGrupo} para expedir` : 'Tudo expedido'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto pl-8 sm:pl-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => toggleSelectGroup(list)}
                      className="h-10 px-3 gap-1.5 text-xs font-semibold shrink-0"
                      title={`Selecionar todos de ${groupName}`}
                    >
                      <CheckCheck className="h-4 w-4" />
                      {list.every((o) => selectedIds.has(o.id)) ? 'Limpar seleção' : 'Selecionar'}
                    </Button>
                    {pendentesGrupo > 0 && (
                      <Button
                        size="sm"
                        disabled={isExpeditingGroup === groupName}
                        onClick={() => handleExpedirGrupo(groupName, list)}
                        className="h-10 px-4 gap-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shrink-0 w-full sm:w-auto transition-transform active:scale-95"
                      >
                        {isExpeditingGroup === groupName ? (
                          <RefreshCw className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        Expedir todos ({pendentesGrupo})
                      </Button>
                    )}
                  </div>
                </div>

                {/* Grid de Pedidos do Grupo */}
                {!isCollapsed && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pt-3">
                    {list.map((order) => (
                      <ExpedicaoCard
                        key={order.id}
                        order={order}
                        onOpenDetails={handleOpenDetails}
                        onToggleExpedition={handleToggleExpedition}
                        isUpdating={updatingOrderId === order.id}
                        selected={selectedIds.has(order.id)}
                        onToggleSelect={toggleSelect}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Barra de ações da seleção */}
      {selectedIds.size > 0 && (
        <div
          role="toolbar"
          aria-label="Ações da seleção"
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-1.5rem)] sm:w-auto justify-center flex flex-wrap items-center gap-2 rounded-2xl border bg-background/95 backdrop-blur px-4 py-3 shadow-xl"
        >
          <span className="text-sm font-bold">{selectedIds.size} selecionado(s)</span>
          {selectedPending.length > 0 && (
            <Button
              size="sm"
              disabled={isExpeditingGroup !== null}
              onClick={() => handleExpedirGrupo('SELEÇÃO', selectedPending)}
              className="h-9 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              <CheckCircle2 className="h-4 w-4" />
              Expedir selecionados ({selectedPending.length})
            </Button>
          )}
          {selectedExpedited.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const ids = selectedExpedited.map((o) => o.id);
                await handleDesfazerGrupo(ids);
                setSelectedIds(new Set());
              }}
              className="h-9 font-semibold"
            >
              Desfazer expedição ({selectedExpedited.length})
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())} className="h-9">
            Limpar
          </Button>
        </div>
      )}

      {/* Drawer de Detalhes e Conferência */}
      <ExpedicaoDrawer
        order={selectedOrder}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedOrder(null);
        }}
        onConfirmExpedition={handleConfirmExpeditionFromDrawer}
        isConfirming={isConfirmingExpedition}
      />

      {/* Confirmação: expedir grupo com pedidos ainda não prontos */}
      <Dialog open={!!groupConfirm} onOpenChange={(open) => !open && setGroupConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Há pedidos que ainda não estão prontos</DialogTitle>
            <DialogDescription>
              {groupConfirm?.notReadyOrders.length} pedido(s) de {groupConfirm?.groupName} não concluíram a
              produção. Expedir marca conferência, sublimação e costura como concluídas.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-40 overflow-y-auto text-sm space-y-1">
            {groupConfirm?.notReadyOrders.map((o) => (
              <li key={o.id}>
                #{o.numero || o.id} — {o.cliente || o.customer_name || '-'}
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setGroupConfirm(null)}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              disabled={!groupConfirm || groupConfirm.readyIds.length === 0}
              onClick={() => {
                if (!groupConfirm) return;
                const { groupName, readyIds } = groupConfirm;
                setGroupConfirm(null);
                void expedirPedidos(groupName, readyIds);
              }}
            >
              Expedir só os prontos ({groupConfirm?.readyIds.length ?? 0})
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => {
                if (!groupConfirm) return;
                const { groupName, readyIds, notReadyOrders } = groupConfirm;
                setGroupConfirm(null);
                void expedirPedidos(groupName, [...readyIds, ...notReadyOrders.map((o) => o.id)]);
              }}
            >
              Expedir todos ({(groupConfirm?.readyIds.length ?? 0) + (groupConfirm?.notReadyOrders.length ?? 0)})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
