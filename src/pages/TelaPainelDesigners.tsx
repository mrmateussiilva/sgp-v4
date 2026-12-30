import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue, memo } from 'react';
import { useDesignerPanel, getTodayStr, getDaysAgoStr } from '@/hooks/useDesignerPanel';
import { RemoteImage } from '@/components/RemoteImage';
import { useAuthStore } from '@/store/authStore';
import { useToast } from '@/hooks/use-toast';
import { printOrderServiceForm } from '@/utils/printOrderServiceForm';
import { trackAction } from '@/services/telemetryService';

import { DesignerArteItem, OrderWithItems } from '@/types';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
    Loader2, RefreshCw, Clock, Package, CheckCircle2,
    Maximize2, FileText, AlertTriangle,
    MessageSquare, Send, Calendar, ListFilter,
    PlusCircle, MoreVertical, Eye, Play, Undo2,
    Search, X, Copy, Printer, ChevronLeft, ChevronRight, ZoomIn
} from 'lucide-react';
import { cn } from '@/lib/utils';

// Helper de formatação de data nativo (Intl)
const formatTime = (date: Date) => {
    return new Intl.DateTimeFormat('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).format(date);
};

const formatDate = (dateStr: string) => {
    if (!dateStr) return '-';
    try {
        const parts = dateStr.split('T')[0].split('-');
        if (parts.length !== 3) return '-';
        const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        return new Intl.DateTimeFormat('pt-BR', {
            day: '2-digit',
            month: '2-digit',
        }).format(date);
    } catch (e) {
        return '-';
    }
};

type Urgency = 'ATRASADO' | 'HOJE' | 'AMANHA' | 'FUTURO' | 'SEM_DATA';
type QuickFilter = 'TODOS' | 'ATRASADOS' | 'URGENTES' | 'COM_OBS';

const hasRealEmenda = (emenda?: string) =>
    !!(emenda && emenda.trim() && emenda.toLowerCase() !== 'sem-emenda');

const getQuantidadeText = (item: DesignerArteItem): string => {
    const val = item.quantidade_paineis || item.quantidade_totem || item.quantidade_lona || item.quantidade_adesivo || '1';
    return `${val} un`;
};

interface AcabamentoBadgeItem {
    label: string;
    tone: 'neutral' | 'amber' | 'blue' | 'purple';
}

const getAcabamentosBadges = (item: DesignerArteItem): AcabamentoBadgeItem[] => {
    const badges: AcabamentoBadgeItem[] = [];
    if (item.acabamento?.overloque) badges.push({ label: 'OVERLOQUE', tone: 'neutral' });
    if (item.acabamento?.elastico) badges.push({ label: 'ELÁSTICO', tone: 'neutral' });
    if (item.acabamento?.ilhos) {
        const qtd = item.quantidade_ilhos ? `: ${item.quantidade_ilhos}` : '';
        const espaco = item.espaco_ilhos ? ` (${item.espaco_ilhos}cm)` : '';
        badges.push({ label: `ILHÓS${qtd}${espaco}`, tone: 'amber' });
    }
    if (hasRealEmenda(item.emenda)) {
        const qtd = item.emenda_qtd ? ` (${item.emenda_qtd})` : '';
        badges.push({ label: `EMENDA: ${item.emenda}${qtd}`, tone: 'blue' });
    }
    if (item.ziper) badges.push({ label: 'ZÍPER', tone: 'purple' });
    if (item.cordinha_extra) badges.push({ label: 'CORDINHA EXTRA', tone: 'purple' });
    if (item.alcinha) badges.push({ label: 'ALCINHA', tone: 'purple' });
    if (item.toalha_pronta) badges.push({ label: 'TOALHA PRONTA', tone: 'purple' });
    if (item.quantidade_cordinha) {
        const espaco = item.espaco_cordinha ? ` (${item.espaco_cordinha}cm)` : '';
        badges.push({ label: `CORDINHA: ${item.quantidade_cordinha}${espaco}`, tone: 'neutral' });
    }
    if (item.tipo_acabamento) badges.push({ label: `ACAB.: ${item.tipo_acabamento}`, tone: 'neutral' });
    if (item.acabamento_lona) badges.push({ label: `LONA: ${item.acabamento_lona}`, tone: 'blue' });
    if (item.tipo_adesivo) badges.push({ label: `ADESIVO: ${item.tipo_adesivo}`, tone: 'blue' });
    if (item.acabamento_totem) {
        const outro = item.acabamento_totem_outro ? ` (${item.acabamento_totem_outro})` : '';
        badges.push({ label: `TOTEM: ${item.acabamento_totem}${outro}`, tone: 'blue' });
    } else if (item.acabamento_totem_outro) {
        badges.push({ label: `TOTEM: ${item.acabamento_totem_outro}`, tone: 'blue' });
    }
    if (item.terceirizado) badges.push({ label: 'TERCEIRIZADO', tone: 'amber' });
    return badges;
};

const formatSpecsForClipboard = (item: DesignerArteItem): string => {
    const acabamentos = getAcabamentosBadges(item).map(b => b.label).join(', ');
    const parts = [
        `Pedido #${item.numero_pedido}`,
        item.cliente,
        item.tipo_producao?.toUpperCase(),
        `${item.largura || '-'}m x ${item.altura || '-'}m (${getQuantidadeText(item)})`,
        item.tecido || 'LONA/ADESIVO',
        acabamentos ? `Acabamentos: ${acabamentos}` : '',
        item.descricao ? `Desc: ${item.descricao}` : '',
        item.observacao ? `OBS: ${item.observacao}` : '',
    ].filter(Boolean);
    return parts.join(' | ');
};

const getUrgency = (dataEntrega?: string): Urgency => {
    if (!dataEntrega) return 'SEM_DATA';
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const parts = dataEntrega.split('T')[0].split('-');
    if (parts.length !== 3) return 'SEM_DATA';
    const entrega = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    entrega.setHours(0, 0, 0, 0);
    
    const diffTime = entrega.getTime() - today.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < 0) return 'ATRASADO';
    if (diffDays === 0) return 'HOJE';
    if (diffDays === 1) return 'AMANHA';
    return 'FUTURO';
};

const getUrgencyText = (urgency: Urgency, dataEntrega?: string) => {
    if (urgency === 'ATRASADO') {
        const parts = dataEntrega!.split('T')[0].split('-');
        const entrega = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        entrega.setHours(0, 0, 0, 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diff = Math.round((today.getTime() - entrega.getTime()) / (1000 * 60 * 60 * 24));
        return `ATRASADO — ${diff} DIA${diff > 1 ? 'S' : ''}`;
    }
    if (urgency === 'HOJE') return 'ENTREGA HOJE';
    if (urgency === 'AMANHA') return 'ENTREGA AMANHÃ';
    if (urgency === 'FUTURO') return `ENTREGA ${formatDate(dataEntrega!)}`;
    return 'SEM DATA';
};

const getUrgencyColors = (urgency: Urgency) => {
    switch (urgency) {
        case 'ATRASADO': return 'bg-red-100 text-red-700 border-red-200 ring-red-500/30';
        case 'HOJE': return 'bg-orange-100 text-orange-700 border-orange-200 ring-orange-500/30';
        case 'AMANHA': return 'bg-yellow-100 text-yellow-700 border-yellow-200 ring-yellow-500/30';
        default: return 'bg-slate-100 text-slate-600 border-slate-200 ring-slate-500/30';
    }
};

export default function TelaPainelDesigners() {
    const {
        designers,
        activeDesigner,
        setActiveDesigner,
        items,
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
    } = useDesignerPanel();

    const { toast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const deferredSearchTerm = useDeferredValue(searchTerm);
    const [quickFilter, setQuickFilter] = useState<QuickFilter>('TODOS');

    const handleOpenItem = useCallback((item: DesignerArteItem) => {
        setSelectedItem(item);
    }, [setSelectedItem]);

    const handleCopySpecs = useCallback(async (item: DesignerArteItem) => {
        try {
            await navigator.clipboard.writeText(formatSpecsForClipboard(item));
            toast({
                title: 'Especificações copiadas!',
                description: `Pedido #${item.numero_pedido} copiado para a área de transferência.`,
            });
        } catch {
            toast({
                title: 'Não foi possível copiar',
                description: 'Permissão de área de transferência indisponível.',
                variant: 'destructive',
            });
        }
    }, [toast]);

    const handlePrintFicha = useCallback(async (item: DesignerArteItem) => {
        try {
            await printOrderServiceForm({
                id: item.order_id,
                numero: item.numero_pedido,
                cliente: item.cliente,
                items: [],
            } as unknown as OrderWithItems);
            trackAction('designer_imprimir_ficha', 'designer', { order_id: item.order_id }, true);
        } catch {
            toast({
                title: 'Erro ao imprimir ficha',
                description: `Não foi possível gerar a ficha do pedido #${item.numero_pedido}.`,
                variant: 'destructive',
            });
        }
    }, [toast]);

    // Contadores globais (antes da busca/filtro rápido)
    const pendentes = useMemo(() => items.filter(i => i.status_arte !== 'liberado'), [items]);
    const liberados = useMemo(() => items.filter(i => i.status_arte === 'liberado'), [items]);
    const atrasadosCount = useMemo(
        () => pendentes.filter(i => getUrgency(i.data_entrega) === 'ATRASADO').length,
        [pendentes]
    );
    const urgentesCount = useMemo(
        () => pendentes.filter(i => i.prioridade === 'ALTA').length,
        [pendentes]
    );
    const comObsCount = useMemo(
        () => pendentes.filter(i => Boolean(i.observacao?.trim())).length,
        [pendentes]
    );

    const matchesFilters = useMemo(() => {
        const term = deferredSearchTerm.trim().toLowerCase();
        return (item: DesignerArteItem) => {
            if (quickFilter === 'ATRASADOS' && getUrgency(item.data_entrega) !== 'ATRASADO') return false;
            if (quickFilter === 'URGENTES' && item.prioridade !== 'ALTA') return false;
            if (quickFilter === 'COM_OBS' && !item.observacao?.trim()) return false;
            if (!term) return true;
            const haystack = [
                item.numero_pedido,
                item.cliente,
                item.descricao,
                item.tecido,
                item.tipo_producao,
                item.vendedor,
                item.observacao,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return haystack.includes(term);
        };
    }, [deferredSearchTerm, quickFilter]);

    // Ordenar pendentes por urgência + prioridade ALTA + data de entrega
    const sortedPendentes = useMemo(() => {
        const order: Record<Urgency, number> = {
            ATRASADO: 0,
            HOJE: 1,
            AMANHA: 2,
            FUTURO: 3,
            SEM_DATA: 4,
        };
        return pendentes
            .filter(matchesFilters)
            .sort((a, b) => {
                const diffUrgency = order[getUrgency(a.data_entrega)] - order[getUrgency(b.data_entrega)];
                if (diffUrgency !== 0) return diffUrgency;
                const pA = a.prioridade === 'ALTA' ? 0 : 1;
                const pB = b.prioridade === 'ALTA' ? 0 : 1;
                if (pA !== pB) return pA - pB;
                const dA = a.data_entrega || '9999-12-31';
                const dB = b.data_entrega || '9999-12-31';
                if (dA !== dB) return dA.localeCompare(dB);
                return a.item_id - b.item_id;
            });
    }, [pendentes, matchesFilters]);

    const filteredLiberados = useMemo(
        () => liberados.filter(matchesFilters),
        [liberados, matchesFilters]
    );

    const orderedModalItems = useMemo(
        () => [...sortedPendentes, ...filteredLiberados],
        [sortedPendentes, filteredLiberados]
    );

    if (isLoading) {
        return (
            <div className="flex h-[400px] items-center justify-center">
                <div className="text-center space-y-4">
                    <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
                    <p className="text-muted-foreground">Carregando Painel de Designers...</p>
                </div>
            </div>
        );
    }

    const isTodosPreset = !startDate && !endDate;
    const isHojePreset = startDate === getTodayStr() && endDate === getTodayStr();
    const is7DiasPreset = startDate === getDaysAgoStr(7) && endDate === getTodayStr();
    const is30DiasPreset = startDate === getDaysAgoStr(30) && endDate === getTodayStr();

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Painel de Designers</h1>
                    <div className="flex items-center gap-2 mt-1.5 text-sm">
                        <Badge variant="outline" className="font-extrabold bg-slate-50 text-slate-600 border-slate-200">{pendentes.length} pendentes</Badge>
                        {atrasadosCount > 0 && <Badge variant="outline" className="font-extrabold bg-red-50 text-red-600 border-red-200">{atrasadosCount} atrasados</Badge>}
                        <Badge variant="outline" className="font-extrabold bg-green-50 text-green-600 border-green-200">{liberados.length} liberados</Badge>
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <div className="text-right hidden sm:block">
                        <p className="text-xs text-muted-foreground flex items-center justify-end font-medium">
                            <Clock className="h-3 w-3 mr-1 text-slate-400" />
                            Atualizado às {formatTime(lastUpdated)}
                        </p>
                        <p className="text-[10px] text-muted-foreground/75 font-medium">
                            {autoRefreshEnabled ? 'Atualização automática ativa' : 'Atualização automática inativa'}
                        </p>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => refreshItems(activeDesigner)}
                        disabled={isRefreshing}
                        className="h-9 border-slate-200 shadow-sm hover:bg-slate-50 font-bold"
                    >
                        {isRefreshing ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        ) : (
                            <RefreshCw className="h-4 w-4 mr-2" />
                        )}
                        Atualizar
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setAutoRefreshEnabled(!autoRefreshEnabled)}
                        className={cn(
                            "text-xs h-9 font-bold px-3 transition-colors",
                            autoRefreshEnabled ? "text-green-600 hover:text-green-700 hover:bg-green-50" : "text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                        )}
                    >
                        {autoRefreshEnabled ? 'AUTO ON' : 'AUTO OFF'}
                    </Button>
                </div>
            </div>

            {/* Barra de Filtros e Busca */}
            <Card className="p-4 bg-slate-50/50 border-slate-200 shadow-sm space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-end gap-4">
                    <div className="space-y-1.5 flex-[1.4]">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5 px-1">
                            <Search className="h-3 w-3 text-primary" /> Buscar na fila
                        </label>
                        <div className="relative">
                            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <Input
                                type="text"
                                placeholder="Pedido, cliente, material, descrição..."
                                className="h-9 text-xs font-semibold border-slate-300 bg-white pl-8 pr-8"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                            {searchTerm && (
                                <button
                                    type="button"
                                    aria-label="Limpar busca"
                                    onClick={() => setSearchTerm('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:flex items-end gap-2.5 flex-1">
                        <div className="space-y-1.5 flex-1">
                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5 px-1">
                                <Calendar className="h-3 w-3 text-primary" /> Data Inicial
                            </label>
                            <Input
                                type="date"
                                className="h-9 text-xs font-bold border-slate-300 bg-white"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1.5 flex-1">
                            <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5 px-1">
                                <Calendar className="h-3 w-3 text-primary" /> Data Final
                            </label>
                            <Input
                                type="date"
                                className="h-9 text-xs font-bold border-slate-300 bg-white"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                            />
                        </div>
                        <Button
                            onClick={() => refreshItems(activeDesigner)}
                            className="h-9 font-black text-xs px-5 shadow-sm col-span-2 sm:col-span-1"
                            disabled={isRefreshing}
                        >
                            {isRefreshing ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <ListFilter className="h-3 w-3 mr-2" />}
                            FILTRAR
                        </Button>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Período</label>
                        <div className="flex flex-wrap gap-1.5">
                            <Button
                                variant={isTodosPreset ? 'default' : 'outline'}
                                size="sm"
                                className="h-9 text-[10px] font-bold shadow-sm px-2.5"
                                onClick={() => {
                                    setStartDate('');
                                    setEndDate('');
                                    refreshItems(activeDesigner, false, { start: '', end: '' });
                                }}
                            >
                                TODOS
                            </Button>
                            <Button
                                variant={isHojePreset ? 'default' : 'outline'}
                                size="sm"
                                className="h-9 text-[10px] font-bold shadow-sm px-2.5"
                                onClick={() => {
                                    const today = getTodayStr();
                                    setStartDate(today);
                                    setEndDate(today);
                                    refreshItems(activeDesigner, false, { start: today, end: today });
                                }}
                            >
                                HOJE
                            </Button>
                            <Button
                                variant={is7DiasPreset ? 'default' : 'outline'}
                                size="sm"
                                className="h-9 text-[10px] font-bold shadow-sm px-2.5"
                                onClick={() => {
                                    const start = getDaysAgoStr(7);
                                    const end = getTodayStr();
                                    setStartDate(start);
                                    setEndDate(end);
                                    refreshItems(activeDesigner, false, { start, end });
                                }}
                            >
                                7 DIAS
                            </Button>
                            <Button
                                variant={is30DiasPreset ? 'default' : 'outline'}
                                size="sm"
                                className="h-9 text-[10px] font-bold shadow-sm px-2.5"
                                onClick={() => {
                                    const start = getDaysAgoStr(30);
                                    const end = getTodayStr();
                                    setStartDate(start);
                                    setEndDate(end);
                                    refreshItems(activeDesigner, false, { start, end });
                                }}
                            >
                                30 DIAS
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Chips de filtro rápido */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/60">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Filtro rápido:</span>
                    {(
                        [
                            { id: 'TODOS', label: 'Todos' },
                            { id: 'ATRASADOS', label: `Atrasados (${atrasadosCount})` },
                            { id: 'URGENTES', label: `Urgentes (${urgentesCount})` },
                            { id: 'COM_OBS', label: `Com observação (${comObsCount})` },
                        ] as const
                    ).map((chip) => (
                        <Button
                            key={chip.id}
                            type="button"
                            size="sm"
                            variant={quickFilter === chip.id ? 'default' : 'outline'}
                            className={cn(
                                'h-7 text-[11px] font-bold rounded-full px-3',
                                quickFilter !== chip.id && 'bg-white text-slate-600 border-slate-200'
                            )}
                            onClick={() => setQuickFilter(chip.id)}
                        >
                            {chip.label}
                        </Button>
                    ))}
                    {(searchTerm || quickFilter !== 'TODOS') && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[11px] font-bold text-slate-500 ml-auto"
                            onClick={() => {
                                setSearchTerm('');
                                setQuickFilter('TODOS');
                            }}
                        >
                            Limpar filtros
                        </Button>
                    )}
                </div>
            </Card>

            {designers.length === 0 ? (
                <Card className="p-8 text-center bg-muted/30 border-slate-200">
                    <p className="text-muted-foreground font-medium">Nenhum designer ativo encontrado no sistema.</p>
                </Card>
            ) : (
                <Tabs
                    value={activeDesigner}
                    onValueChange={setActiveDesigner}
                    className="w-full space-y-4"
                >
                    <TabsList className="w-full justify-start overflow-x-auto h-auto p-1.5 bg-slate-100/80 dark:bg-slate-900/40 border border-slate-200/50 rounded-xl gap-1.5">
                        {designers.map((designer) => {
                            const initials = designer.nome
                                ? designer.nome.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase()
                                : 'DS';
                            const isActive = activeDesigner === designer.nome;
                            return (
                                <TabsTrigger
                                    key={designer.id}
                                    value={designer.nome}
                                    className={cn(
                                        "px-4 py-2 text-xs font-bold tracking-tight rounded-lg transition-all flex items-center gap-2",
                                        "data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-sm border border-transparent data-[state=active]:border-slate-200/50"
                                    )}
                                >
                                    <div className={cn(
                                        "w-5 h-5 rounded-full text-[9px] font-black flex items-center justify-center shrink-0 transition-colors",
                                        isActive ? "bg-primary/10 text-primary" : "bg-slate-200 text-slate-500"
                                    )}>
                                        {initials}
                                    </div>
                                    {designer.nome}
                                </TabsTrigger>
                            );
                        })}
                    </TabsList>

                    {designers.map((designer) => (
                        <TabsContent
                            key={designer.id}
                            value={designer.nome}
                            className="mt-0 focus-visible:outline-none min-h-[480px] lg:h-[calc(100vh-280px)]"
                        >
                            <div className="h-full flex flex-col lg:overflow-hidden">
                                {isRefreshing && items.length === 0 ? (
                                    <div className="py-20 text-center border border-dashed rounded-xl bg-muted/10">
                                        <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-3" />
                                        <p className="text-muted-foreground font-semibold text-sm">Carregando artes de {designer.nome}...</p>
                                    </div>
                                ) : items.length === 0 ? (
                                    <div className="py-20 text-center border border-dashed rounded-xl bg-muted/10">
                                        <Package className="h-10 w-10 text-muted-foreground/30 mx-auto mb-3" />
                                        <p className="text-muted-foreground font-semibold text-sm italic">Nenhum pedido encontrado no período selecionado.</p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex flex-col lg:flex-row gap-5 flex-1 min-h-0 lg:overflow-hidden pb-4">
                                            {/* Coluna Principal: Fila Operacional */}
                                            <div className="flex-[2.5] flex flex-col min-h-0 bg-slate-50/30 rounded-2xl border border-slate-200/50 overflow-hidden shadow-sm">
                                                <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-200/50 bg-slate-50/80 backdrop-blur-sm shrink-0">
                                                    <h2 className="text-xs font-black flex items-center text-slate-700 uppercase tracking-widest leading-none">
                                                        Fila Operacional
                                                        <Badge variant="secondary" className="ml-2 bg-slate-200/70 text-slate-700 hover:bg-slate-200/70 border-none h-5 px-2 text-[10px] font-black">
                                                            {sortedPendentes.length}
                                                        </Badge>
                                                    </h2>
                                                </div>

                                                <ScrollArea className="flex-1 min-h-0 p-4">
                                                    <div className="space-y-3 pr-2">
                                                        {activeDesigner === designer.nome && sortedPendentes.map((item) => (
                                                            <CardArteDesigner
                                                                key={item.item_id}
                                                                item={item}
                                                                onToggleStatus={toggleStatusArte}
                                                                onOpen={handleOpenItem}
                                                                onCopySpecs={handleCopySpecs}
                                                                onPrintFicha={handlePrintFicha}
                                                            />
                                                        ))}
                                                        {(activeDesigner !== designer.nome || sortedPendentes.length === 0) && (
                                                            <div className="text-center py-12 opacity-50">
                                                                <Package className="h-8 w-8 mx-auto mb-2 text-slate-400" />
                                                                <p className="text-xs font-semibold italic text-slate-500">Nenhuma arte pendente</p>
                                                            </div>
                                                        )}
                                                    </div>
                                                </ScrollArea>
                                            </div>

                                            {/* Coluna Secundária: Liberados */}
                                            <div className="flex-1 flex flex-col min-h-0 bg-slate-50/20 rounded-2xl border border-slate-200/40 overflow-hidden shadow-sm opacity-95">
                                                <div className="px-4 py-3.5 flex items-center justify-between border-b border-slate-200/40 bg-slate-50/50 backdrop-blur-sm shrink-0">
                                                    <h2 className="text-xs font-black flex items-center text-green-600 uppercase tracking-widest leading-none">
                                                        <CheckCircle2 className="h-4 w-4 mr-1.5" />
                                                        Liberados
                                                        <Badge variant="secondary" className="ml-2 bg-green-50 text-green-700 hover:bg-green-50 border border-green-100 h-5 px-2 text-[10px] font-black">
                                                            {filteredLiberados.length}
                                                        </Badge>
                                                    </h2>
                                                </div>

                                                <ScrollArea className="flex-1 min-h-0 p-4">
                                                    <div className="space-y-3 pr-2">
                                                        {activeDesigner === designer.nome && filteredLiberados.map((item) => (
                                                            <CardArteDesigner
                                                                key={item.item_id}
                                                                item={item}
                                                                onToggleStatus={toggleStatusArte}
                                                                onOpen={handleOpenItem}
                                                                onCopySpecs={handleCopySpecs}
                                                                onPrintFicha={handlePrintFicha}
                                                                compact
                                                            />
                                                        ))}
                                                        {(activeDesigner !== designer.nome || filteredLiberados.length === 0) && (
                                                            <div className="text-center py-12 opacity-50">
                                                                <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                                                                <p className="text-xs font-semibold italic text-slate-400">Nenhuma arte liberada ainda</p>
                                                            </div>
                                                        )}
                                                    </div>
                                                </ScrollArea>
                                            </div>
                                        </div>

                                        {hasMore && (
                                            <div className="flex justify-center py-2 shrink-0">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => refreshItems(activeDesigner, true)}
                                                    disabled={isRefreshing}
                                                    className="font-black text-[10px] h-8 gap-1.5 border-slate-200 shadow-sm hover:bg-slate-50 rounded-lg px-4"
                                                >
                                                    {isRefreshing ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlusCircle className="h-3.5 w-3.5 text-primary" />}
                                                    CARREGAR MAIS ARTES
                                                </Button>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </TabsContent>
                    ))}
                </Tabs>
            )}

            {/* Modal de Detalhes da Arte */}
            <ModalDetalhesArte
                item={selectedItem}
                orderedItems={orderedModalItems}
                onSelectItem={setSelectedItem}
                onClose={() => setSelectedItem(null)}
                onPostComentario={handlePostComentario}
                onToggleStatus={toggleStatusArte}
                onCopySpecs={handleCopySpecs}
                onPrintFicha={handlePrintFicha}
            />
        </div>
    );
}

const CardArteDesigner = memo(function CardArteDesigner({ item, onOpen, onToggleStatus, onCopySpecs, onPrintFicha, compact = false }: {
    item: DesignerArteItem,
    onOpen: (item: DesignerArteItem) => void,
    onToggleStatus: (item: DesignerArteItem) => Promise<void>,
    onCopySpecs: (item: DesignerArteItem) => void,
    onPrintFicha: (item: DesignerArteItem) => Promise<void>,
    compact?: boolean
}) {
    const [isProcessing, setIsProcessing] = useState(false);
    const [isPrinting, setIsPrinting] = useState(false);
    
    const handleToggle = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isProcessing) return;
        setIsProcessing(true);
        try {
            await onToggleStatus(item);
        } finally {
            setIsProcessing(false);
        }
    };

    const handlePrint = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isPrinting) return;
        setIsPrinting(true);
        try {
            await onPrintFicha(item);
        } finally {
            setIsPrinting(false);
        }
    };

    const acabamentos = getAcabamentosBadges(item);
    const hasAnyFinishing = acabamentos.length > 0;
    const getQuantidade = () => getQuantidadeText(item);

    const urgency = getUrgency(item.data_entrega);
    const urgencyText = getUrgencyText(urgency, item.data_entrega);

    const borderColors = {
        'ATRASADO': 'border-l-red-500',
        'HOJE': 'border-l-orange-500',
        'AMANHA': 'border-l-yellow-500',
        'FUTURO': 'border-l-slate-300',
        'SEM_DATA': 'border-l-slate-200'
    };

    const leftBorderClass = borderColors[urgency] || 'border-l-slate-200';

    return (
        <Card
            className={cn(
                "group relative cursor-pointer border-y border-r border-l-4 shadow-sm hover:shadow-md transition-all duration-200 bg-white mb-2 hover:translate-x-0.5 rounded-xl [content-visibility:auto] [contain-intrinsic-size:180px]",
                leftBorderClass,
                item.prioridade === 'ALTA' ? "border-red-200 ring-1 ring-red-200" : "border-slate-100"
            )}
            onClick={() => onOpen(item)}
        >
            <div className="p-3.5 space-y-3">
                {/* Cabeçalho do Card */}
                <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                        <span className="text-[9px] font-black text-slate-400 tracking-wider uppercase leading-none">
                            Pedido #{item.numero_pedido} · Item #{item.item_id}
                        </span>
                        <h3 className="font-extrabold text-sm text-slate-900 leading-snug truncate">
                            {item.cliente}
                        </h3>
                    </div>
                    
                    <div className="flex items-center gap-1.5 shrink-0">
                        {item.prioridade === 'ALTA' && (
                            <span className="bg-red-50 text-red-600 text-[8px] font-black rounded px-1.5 py-0.5 uppercase tracking-wider border border-red-100 animate-pulse">
                                URGENTE
                            </span>
                        )}
                        <span className={cn(
                            "text-[8px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider border",
                            urgency === 'ATRASADO' && "bg-red-50 text-red-600 border-red-100",
                            urgency === 'HOJE' && "bg-orange-50 text-orange-600 border-orange-100",
                            urgency === 'AMANHA' && "bg-yellow-50 text-yellow-600 border-yellow-100",
                            urgency === 'FUTURO' && "bg-slate-50 text-slate-600 border-slate-200",
                            urgency === 'SEM_DATA' && "bg-slate-50 text-slate-400 border-slate-200"
                        )}>
                            {urgencyText}
                        </span>
                    </div>
                </div>

                {/* Conteúdo Principal (Layout Horizontal com Imagem) */}
                <div className="flex gap-3">
                    {/* Imagem */}
                    <div className="w-16 h-16 bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-center overflow-hidden shrink-0 relative group/img shadow-inner">
                        {item.imagem ? (
                            <>
                                <RemoteImage src={item.imagem} alt="" className="w-full h-full object-contain p-1 mix-blend-multiply transition-transform duration-250 group-hover/img:scale-105" />
                                <Popover>
                                    <PopoverTrigger asChild>
                                        <div 
                                            className="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center cursor-zoom-in"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <Eye className="text-white h-4 w-4 drop-shadow-md" />
                                        </div>
                                    </PopoverTrigger>
                                    <PopoverContent 
                                        className="w-[280px] h-[280px] sm:w-[350px] sm:h-[350px] p-1 border border-slate-200 shadow-2xl z-[100] rounded-xl bg-white"
                                        side="right"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <RemoteImage src={item.imagem} alt="" className="w-full h-full object-contain bg-slate-50 rounded-lg" />
                                    </PopoverContent>
                                </Popover>
                            </>
                        ) : (
                            <Package className="h-6 w-6 text-slate-300" />
                        )}
                    </div>

                    {/* Dados do Pedido */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                        <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-black text-slate-700 uppercase tracking-tight">
                                    {item.tecido || 'LONA/ADESIVO'}
                                </span>
                                <span className="text-slate-300 text-[9px] font-light">•</span>
                                <span className="text-[9px] font-bold text-slate-500 uppercase tracking-tight bg-slate-100 px-1.5 py-0.5 rounded">
                                    {item.tipo_producao}
                                </span>
                            </div>

                            <div className="flex items-center gap-2 mt-1.5">
                                <div className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
                                    <Maximize2 className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span>{item.largura || '-'}m × {item.altura || '-'}m</span>
                                </div>
                                <span className="text-slate-300 text-xs">•</span>
                                <div className="text-[11px] font-extrabold text-slate-700">
                                    {getQuantidade()}
                                </div>
                            </div>
                        </div>

                        {item.vendedor && (
                            <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center mt-1">
                                Vendedor: <span className="text-slate-600 font-extrabold ml-1">{item.vendedor}</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Acabamentos & Observação */}
                {(hasAnyFinishing || item.observacao || (item.comentarios && item.comentarios.length > 0)) && (
                    <div className="space-y-2 border-t border-slate-100/70 pt-2.5">
                        {/* Acabamentos */}
                        {hasAnyFinishing && !compact && (
                            <div className="flex flex-wrap gap-1">
                                {acabamentos.map((badge) => (
                                    <span
                                        key={badge.label}
                                        className={cn(
                                            "text-[9px] font-extrabold border rounded px-1.5 py-0.5 leading-none",
                                            badge.tone === 'amber' && "bg-amber-50 text-amber-700 border-amber-200/50",
                                            badge.tone === 'blue' && "bg-blue-50 text-blue-700 border-blue-200/50",
                                            badge.tone === 'purple' && "bg-purple-50 text-purple-700 border-purple-200/50",
                                            badge.tone === 'neutral' && "bg-slate-50 text-slate-600 border-slate-200/50"
                                        )}
                                    >
                                        {badge.label}
                                    </span>
                                ))}
                            </div>
                        )}

                        {/* Observação Técnica */}
                        {item.observacao && (
                            <div className="bg-red-50/60 border border-red-100 p-2 rounded-lg flex items-start gap-1.5">
                                <AlertTriangle className="h-3 w-3 text-red-500 shrink-0 mt-0.5" />
                                <p className="text-[9px] font-extrabold text-red-700 leading-tight uppercase italic line-clamp-2">
                                    OBS: {item.observacao}
                                </p>
                            </div>
                        )}

                        {/* Comentários count indicator */}
                        {item.comentarios && item.comentarios.length > 0 && (
                            <div className="flex items-center gap-1 text-slate-400 font-bold text-[9px] leading-none">
                                <MessageSquare className="h-3 w-3" />
                                <span>{item.comentarios.length} {item.comentarios.length === 1 ? 'comentário' : 'comentários'}</span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Ações no Rodapé */}
            <div className="px-3.5 py-2.5 bg-slate-50/80 dark:bg-slate-900/10 border-t border-slate-100 rounded-b-xl flex justify-between items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="outline" className="h-7 text-[10px] font-bold px-2.5 border-slate-200 hover:bg-slate-100 shadow-sm bg-white" onClick={() => onOpen(item)}>
                        <Eye className="h-3 w-3 mr-1 text-slate-400" /> ABRIR
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        title="Copiar especificações"
                        aria-label={`Copiar especificações pedido ${item.numero_pedido}`}
                        className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                        onClick={() => onCopySpecs(item)}
                    >
                        <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        title="Imprimir ficha"
                        aria-label={`Imprimir ficha pedido ${item.numero_pedido}`}
                        className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                        onClick={handlePrint}
                        disabled={isPrinting}
                    >
                        {isPrinting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                    </Button>
                </div>
                {item.status_arte === 'liberado' ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50">
                                <MoreVertical className="h-4 w-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40 font-bold text-xs p-1">
                            <DropdownMenuItem onClick={handleToggle} disabled={isProcessing} className="text-amber-600 cursor-pointer focus:bg-amber-50">
                                {isProcessing ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <Undo2 className="h-3 w-3 mr-2" />}
                                Reverter status
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : (
                    <Button size="sm" className="h-7 text-[10px] font-black px-4 bg-green-600 hover:bg-green-700 text-white shadow-sm transition-transform active:scale-[0.98]" onClick={handleToggle} disabled={isProcessing}>
                        {isProcessing ? <Loader2 className="h-3 w-3 animate-spin mr-1.5" /> : <Play className="h-3 w-3 mr-1.5" />}
                        LIBERAR
                    </Button>
                )}
            </div>
        </Card>
    );
});

function ModalDetalhesArte({
    item,
    orderedItems,
    onSelectItem,
    onClose,
    onToggleStatus,
    onPostComentario,
    onCopySpecs,
    onPrintFicha,
}: {
    item: DesignerArteItem | null,
    orderedItems: DesignerArteItem[],
    onSelectItem: (item: DesignerArteItem) => void,
    onClose: () => void,
    onToggleStatus: (item: DesignerArteItem) => Promise<void>,
    onPostComentario: (itemId: number, texto: string) => Promise<boolean>,
    onCopySpecs: (item: DesignerArteItem) => void,
    onPrintFicha: (item: DesignerArteItem) => Promise<void>,
}) {
    const [newComment, setNewComment] = useState('');
    const [isSending, setIsSending] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isPrinting, setIsPrinting] = useState(false);
    const [isImageZoomed, setIsImageZoomed] = useState(false);
    const scrollRef = useRef<HTMLDivElement>(null);
    const [activeTab, setActiveTab] = useState('detalhes');

    const currentIndex = item ? orderedItems.findIndex(i => i.item_id === item.item_id) : -1;
    const prevItem = currentIndex > 0 ? orderedItems[currentIndex - 1] : null;
    const nextItem = currentIndex >= 0 && currentIndex < orderedItems.length - 1 ? orderedItems[currentIndex + 1] : null;

    useEffect(() => {
        if (item) {
            setActiveTab('detalhes');
            setIsImageZoomed(false);
        }
    }, [item?.item_id]);

    // Auto-scroll para o fim dos comentários quando abrir ou mudar a aba
    useEffect(() => {
        if (activeTab === 'historico' && scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [item?.comentarios, activeTab]);

    // Navegação por setas do teclado (quando não estiver digitando)
    useEffect(() => {
        if (!item) return;
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if (e.key === 'ArrowLeft' && prevItem) {
                e.preventDefault();
                onSelectItem(prevItem);
            } else if (e.key === 'ArrowRight' && nextItem) {
                e.preventDefault();
                onSelectItem(nextItem);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [item, prevItem, nextItem, onSelectItem]);

    if (!item) return null;

    const handleSend = async () => {
        if (!newComment.trim() || isSending) return;
        setIsSending(true);
        const success = await onPostComentario(item.item_id, newComment.trim());
        if (success) {
            setNewComment('');
        }
        setIsSending(false);
    };

    const handleToggle = async () => {
        if (isProcessing) return;
        setIsProcessing(true);
        try {
            await onToggleStatus(item);
            onClose();
        } finally {
            setIsProcessing(false);
        }
    };

    const handlePrint = async () => {
        if (isPrinting) return;
        setIsPrinting(true);
        try {
            await onPrintFicha(item);
        } finally {
            setIsPrinting(false);
        }
    };

    const acabamentos = getAcabamentosBadges(item);
    const hasAnyFinishing = acabamentos.length > 0;
    const currentUser = useAuthStore.getState().username || 'Usuário';

    return (
        <Dialog open={!!item} onOpenChange={onClose}>
            <DialogContent
                aria-describedby={undefined}
                onEscapeKeyDown={(e) => {
                    if (isImageZoomed) {
                        e.preventDefault();
                        setIsImageZoomed(false);
                    }
                }}
                className="max-w-4xl max-h-[95vh] h-[95vh] overflow-hidden flex flex-col p-0 gap-0 border rounded-lg shadow-xl bg-slate-50"
            >
                {/* Header Compacto e Identificadores */}
                <DialogHeader className="p-4 border-b bg-white flex flex-row items-start justify-between shrink-0 gap-4">
                    <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-500 tracking-tighter">P. #{item.numero_pedido}</span>
                            <span className="text-xs font-black text-slate-300">|</span>
                            <Badge variant="outline" className="text-[9px] h-5 border-primary/30 text-primary bg-white">{item.tipo_producao?.toUpperCase()}</Badge>
                            {item.prioridade === 'ALTA' && (
                                <Badge className="bg-red-600 text-white font-black text-[9px] h-5 animate-pulse border-none">URGENTE</Badge>
                            )}
                            <Badge className={cn("text-[9px] font-black uppercase rounded-sm border px-1.5 py-0.5 leading-none h-5", getUrgencyColors(getUrgency(item.data_entrega)))}>
                                {getUrgencyText(getUrgency(item.data_entrega), item.data_entrega)}
                            </Badge>
                            <Badge variant="secondary" className={cn(
                                "text-[9px] h-5 font-black uppercase border-none",
                                item.status_arte === 'liberado' ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
                            )}>
                                STATUS: {item.status_arte}
                            </Badge>
                        </div>
                        <DialogTitle className="text-xl font-black text-slate-900 leading-tight truncate">
                            {item.cliente}
                        </DialogTitle>
                    </div>

                    {orderedItems.length > 1 && (
                        <div className="flex items-center gap-1 pr-6 shrink-0">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2 text-xs font-bold"
                                disabled={!prevItem}
                                onClick={() => prevItem && onSelectItem(prevItem)}
                                aria-label="Arte anterior"
                                title="Anterior (←)"
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <span className="text-[11px] font-bold text-slate-500 px-1.5 tabular-nums">
                                {currentIndex >= 0 ? `${currentIndex + 1}/${orderedItems.length}` : '-'}
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2 text-xs font-bold"
                                disabled={!nextItem}
                                onClick={() => nextItem && onSelectItem(nextItem)}
                                aria-label="Próxima arte"
                                title="Próxima (→)"
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    )}
                </DialogHeader>

                <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col overflow-hidden w-full">
                    <div className="bg-white border-b px-4 shrink-0">
                        <TabsList className="h-10 bg-transparent p-0 space-x-4">
                            <TabsTrigger 
                                value="detalhes" 
                                className="h-10 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 font-bold text-xs uppercase"
                            >
                                Detalhes Técnicos
                            </TabsTrigger>
                            <TabsTrigger 
                                value="historico" 
                                className="h-10 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-2 font-bold text-xs uppercase flex items-center gap-2"
                            >
                                Histórico / Chat
                                {item.comentarios && item.comentarios.length > 0 && (
                                    <Badge className="bg-slate-200 text-slate-700 h-4 px-1 text-[9px]">{item.comentarios.length}</Badge>
                                )}
                            </TabsTrigger>
                        </TabsList>
                    </div>

                    <TabsContent value="detalhes" className="flex-1 overflow-y-auto lg:overflow-hidden flex flex-col lg:flex-row m-0 border-none data-[state=inactive]:hidden">
                        {/* Lado Esquerdo: Imagem (Visualização técnica) */}
                        <div className="lg:w-[40%] bg-slate-100/50 p-4 flex flex-col gap-3 border-b lg:border-b-0 lg:border-r lg:overflow-y-auto shrink-0">
                            <div
                                className={cn(
                                    "relative aspect-square bg-white rounded border flex items-center justify-center overflow-hidden group/modal-img",
                                    item.imagem && "cursor-zoom-in"
                                )}
                                onClick={() => item.imagem && setIsImageZoomed(true)}
                            >
                                {item.imagem ? (
                                    <>
                                        <RemoteImage
                                            src={item.imagem}
                                            alt={item.descricao || 'Arte'}
                                            className="w-full h-full object-contain p-2"
                                        />
                                        <span className="absolute bottom-2 right-2 bg-slate-900/75 text-white text-[10px] font-bold px-2 py-1 rounded-md opacity-0 group-hover/modal-img:opacity-100 transition-opacity flex items-center gap-1">
                                            <ZoomIn className="h-3 w-3" /> Ampliar
                                        </span>
                                    </>
                                ) : (
                                    <div className="text-slate-300 font-bold text-xs uppercase text-center p-4">Sem imagem de visualização</div>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="text-[10px] font-bold text-slate-500 bg-white p-2 rounded border flex flex-col">
                                    <span className="text-[8px] uppercase text-slate-400">Vendedor</span>
                                    <span className="text-slate-700 truncate">{item.vendedor?.toUpperCase() || '-'}</span>
                                </div>
                                <div className="text-[10px] font-bold text-slate-500 bg-white p-2 rounded border flex flex-col">
                                    <span className="text-[8px] uppercase text-slate-400">Item ID</span>
                                    <span className="text-slate-700">#{item.item_id}</span>
                                </div>
                            </div>
                        </div>

                        {/* Lado Direito: Dados Técnicos e Instruções */}
                        <div className="lg:w-[60%] flex flex-col lg:h-full bg-white divide-y lg:overflow-y-auto">
                            {/* 1. SEÇÃO DE INSTRUÇÕES */}
                            {(item.descricao || item.observacao) && (
                                <div className="p-5 bg-yellow-50/50 space-y-3 shrink-0">
                                    <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5 ring-1 ring-slate-200 w-fit px-2 py-0.5 bg-white rounded shadow-sm">
                                        <FileText className="h-3 w-3" /> INSTRUÇÕES DO PEDIDO
                                    </h4>
                                    <div className="space-y-2">
                                        {item.descricao && (
                                            <div className="bg-white border-l-4 border-l-blue-500 p-3 text-sm font-bold text-slate-800 leading-snug shadow-sm">
                                                {item.descricao}
                                            </div>
                                        )}
                                        {item.observacao && (
                                            <div className="bg-red-600 text-white p-3 rounded-md shadow-lg border-2 border-red-800">
                                                <div className="flex items-center gap-1.5 text-[9px] font-black uppercase mb-1 drop-shadow-md">
                                                    <AlertTriangle className="h-4 w-4" /> ATENÇÃO: OBSERVAÇÃO TÉCNICA
                                                </div>
                                                <p className="text-sm font-black leading-tight">
                                                    {item.observacao}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* 2. DADOS TÉCNICOS */}
                            <div className="p-5 space-y-5">
                                <div className="grid grid-cols-4 gap-2">
                                    <div className="bg-slate-50 border rounded p-2">
                                        <span className="text-[8px] font-bold text-slate-400 block uppercase mb-1">Largura</span>
                                        <span className="text-lg font-black text-slate-900">{item.largura || '-'}m</span>
                                    </div>
                                    <div className="bg-slate-50 border rounded p-2">
                                        <span className="text-[8px] font-bold text-slate-400 block uppercase mb-1">Altura</span>
                                        <span className="text-lg font-black text-slate-900">{item.altura || '-'}m</span>
                                    </div>
                                    <div className="bg-blue-50 border border-blue-100 rounded p-2">
                                        <span className="text-[8px] font-bold text-blue-500 block uppercase mb-1">Área M²</span>
                                        <span className="text-lg font-black text-blue-700">{item.metro_quadrado || '-'}</span>
                                    </div>
                                    <div className="bg-amber-50 border border-amber-100 rounded p-2">
                                        <span className="text-[8px] font-bold text-amber-500 block uppercase mb-1">Qtd</span>
                                        <span className="text-lg font-black text-amber-700">
                                            {getQuantidadeText(item).replace(' ', '')}
                                        </span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="space-y-1.5">
                                        <span className="text-[9px] font-black text-slate-400 uppercase tracking-tighter">MATERIAL BASE</span>
                                        <div className="bg-slate-900 text-white px-3 py-2 rounded font-black text-sm uppercase">
                                            {item.tecido || 'LONA / ADESIVO'}
                                        </div>
                                        {item.composicao_tecidos && (
                                            <div className="text-[10px] font-bold text-slate-500 italic mt-1">
                                                {item.composicao_tecidos}
                                            </div>
                                        )}
                                    </div>
                                    {hasAnyFinishing && (
                                        <div className="space-y-1.5">
                                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-tighter">ACABAMENTOS E DETALHES</span>
                                            <div className="flex flex-wrap gap-1.5">
                                                {acabamentos.map((badge) => (
                                                    <Badge
                                                        key={badge.label}
                                                        className={cn(
                                                            "text-[9px] font-black border-none h-6",
                                                            badge.tone === 'amber' && "bg-amber-500 text-white",
                                                            badge.tone === 'blue' && "bg-blue-600 text-white",
                                                            badge.tone === 'purple' && "bg-purple-600 text-white",
                                                            badge.tone === 'neutral' && "bg-slate-200 text-slate-800"
                                                        )}
                                                    >
                                                        {badge.label}
                                                    </Badge>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </TabsContent>

                    <TabsContent value="historico" className="flex-1 flex flex-col m-0 p-0 overflow-hidden bg-white data-[state=inactive]:hidden">
                        <div
                            ref={scrollRef}
                            className="flex-1 p-4 space-y-3 overflow-y-auto bg-slate-50/50"
                        >
                            {item.comentarios && item.comentarios.length > 0 ? (
                                item.comentarios.map((c) => {
                                    const isMe = c.autor === currentUser;
                                    return (
                                        <div key={c.id} className={cn("flex flex-col max-w-[85%]", isMe ? "ml-auto items-end" : "mr-auto items-start")}>
                                            <div className="flex items-center gap-1.5 mb-1 px-1">
                                                <span className={cn("font-black tracking-tighter uppercase text-[9px]", isMe ? "text-primary" : "text-slate-500")}>
                                                    {c.autor}
                                                </span>
                                                <span className="text-slate-400 text-[8px] font-medium">
                                                    {new Date(c.data).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                                                </span>
                                            </div>
                                            <div className={cn(
                                                "text-xs font-medium p-2.5 rounded-lg shadow-sm whitespace-pre-wrap",
                                                isMe ? "bg-primary text-primary-foreground rounded-tr-none" : "bg-white border text-slate-800 rounded-tl-none"
                                            )}>
                                                {c.texto}
                                            </div>
                                        </div>
                                    );
                                })
                            ) : (
                                <div className="h-full flex flex-col items-center justify-center text-slate-400 opacity-60">
                                    <MessageSquare className="h-10 w-10 mb-3" />
                                    <div className="text-xs font-bold uppercase tracking-widest">Sem histórico</div>
                                    <div className="text-[10px] mt-1">Nenhuma mensagem registrada neste item.</div>
                                </div>
                            )}
                        </div>

                        {/* Campo de Envio */}
                        <div className="p-4 border-t bg-white shrink-0">
                            <div className="flex gap-2">
                                <Input
                                    placeholder="Adicionar um comentário..."
                                    className="h-10 text-xs font-semibold focus-visible:ring-1 bg-slate-50"
                                    value={newComment}
                                    onChange={(e) => setNewComment(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSend();
                                        }
                                    }}
                                />
                                <Button
                                    className="px-4 h-10 font-black text-xs"
                                    onClick={handleSend}
                                    disabled={!newComment.trim() || isSending}
                                >
                                    {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
                                    {isSending ? '' : 'ENVIAR'}
                                </Button>
                            </div>
                        </div>
                    </TabsContent>
                </Tabs>

                {/* Footer de Ação Direta */}
                <div className="p-4 border-t bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="font-bold text-xs h-9 bg-white"
                            onClick={() => onCopySpecs(item)}
                        >
                            <Copy className="h-3.5 w-3.5 mr-1.5" /> Copiar
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="font-bold text-xs h-9 bg-white"
                            onClick={handlePrint}
                            disabled={isPrinting}
                        >
                            {isPrinting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Printer className="h-3.5 w-3.5 mr-1.5" />}
                            Imprimir Ficha
                        </Button>
                        {item.status_arte === 'liberado' && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="outline" size="sm" className="font-bold text-xs h-9 border-dashed text-slate-500">
                                        Mais ações...
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" className="w-48 font-bold text-xs p-1">
                                    <DropdownMenuItem onClick={handleToggle} disabled={isProcessing} className="text-amber-600 cursor-pointer focus:bg-amber-50">
                                        {isProcessing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Undo2 className="h-4 w-4 mr-2" />}
                                        Reverter para aguardando
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>

                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={onClose} className="font-bold text-xs h-9 px-4 border-slate-300 bg-white">
                            FECHAR
                        </Button>
                        {item.status_arte !== 'liberado' && (
                            <Button
                                size="sm"
                                disabled={isProcessing}
                                className="font-black text-xs px-6 h-9 transition-all active:scale-95 shadow-md bg-green-600 hover:bg-green-700"
                                onClick={handleToggle}
                            >
                                {isProcessing ? (
                                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                                ) : (
                                    <CheckCircle2 className="h-4 w-4 mr-2" />
                                )}
                                LIBERAR ARTE
                            </Button>
                        )}
                    </div>
                </div>

                {isImageZoomed && item.imagem && (
                    <div
                        className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4"
                        onClick={() => setIsImageZoomed(false)}
                    >
                        <button
                            type="button"
                            aria-label="Fechar zoom"
                            onClick={() => setIsImageZoomed(false)}
                            className="absolute top-4 right-4 bg-white/15 hover:bg-white/25 text-white rounded-full p-2"
                        >
                            <X className="h-5 w-5" />
                        </button>
                        <div className="max-w-5xl max-h-[90vh] w-full h-full flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                            <RemoteImage
                                src={item.imagem}
                                alt={item.descricao || 'Arte ampliada'}
                                className="max-w-full max-h-full object-contain rounded-lg bg-white p-2"
                            />
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
