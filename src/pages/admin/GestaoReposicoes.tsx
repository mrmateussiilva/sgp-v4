import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw, Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  reposicoesApi,
  type ReposicaoPainelItem,
  type ReposicaoPainelResponse,
  type ReposicaoStatus,
} from '@/api/endpoints/reposicoes';
import { api } from '@/services/api';
import type { OrderWithItems } from '@/types';
import { OrderViewModal } from '@/components/OrderViewModal';

const STATUS_FILTERS: Array<{ value: ReposicaoStatus | 'todas'; label: string }> = [
  { value: 'todas', label: 'Todas' },
  { value: 'Pendente', label: 'Pendentes' },
  { value: 'Em Processamento', label: 'Em processamento' },
  { value: 'Concluída', label: 'Concluídas' },
  { value: 'Cancelada', label: 'Canceladas' },
];

const NEXT_ACTIONS: Record<string, Array<{ status: ReposicaoStatus; label: string }>> = {
  Pendente: [
    { status: 'Em Processamento', label: 'Iniciar' },
    { status: 'Cancelada', label: 'Cancelar' },
  ],
  'Em Processamento': [
    { status: 'Concluída', label: 'Concluir' },
    { status: 'Cancelada', label: 'Cancelar' },
  ],
  Concluída: [{ status: 'Pendente', label: 'Reabrir' }],
  Cancelada: [{ status: 'Pendente', label: 'Reabrir' }],
};

function formatDate(value?: string | null): string {
  if (!value) return '—';
  const [y, m, d] = value.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : value;
}

export default function GestaoReposicoes() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState<ReposicaoPainelResponse | null>(null);
  const [filter, setFilter] = useState<ReposicaoStatus | 'todas'>('todas');
  const [isLoading, setIsLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [viewingOrder, setViewingOrder] = useState<OrderWithItems | null>(null);
  const [openingOrderId, setOpeningOrderId] = useState<number | null>(null);

  const handleOpenFicha = async (orderId: number) => {
    if (openingOrderId !== null) return;
    setOpeningOrderId(orderId);
    try {
      const fetchFn =
        typeof api.getOrderByIdFresh === 'function' ? api.getOrderByIdFresh : api.getOrderById;
      const fetched = await fetchFn(orderId);
      setViewingOrder(fetched);
    } catch {
      toast({
        title: 'Erro ao abrir ficha',
        description: `Não foi possível carregar o pedido ID ${orderId}.`,
        variant: 'destructive',
      });
    } finally {
      setOpeningOrderId(null);
    }
  };

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setData(await reposicoesApi.getPainel(filter === 'todas' ? undefined : { status: filter }));
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Erro ao carregar reposições',
        description: typeof detail === 'string' ? detail : 'Não foi possível consultar as reposições.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [filter, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (item: ReposicaoPainelItem, status: ReposicaoStatus) => {
    setUpdatingId(item.id);
    try {
      await reposicoesApi.updateStatus(item.id, status);
      toast({ title: 'Reposição atualizada', description: `${item.numero ?? `#${item.id}`} → ${status}` });
      await load();
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao atualizar reposição',
        description: typeof detail === 'string' ? detail : 'Tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const counts = data?.counts ?? {};
  const cards: Array<{ label: string; value: number; alert?: boolean }> = [
    { label: 'Abertas', value: counts.abertas ?? 0 },
    { label: 'Atrasadas', value: counts.atrasadas ?? 0, alert: (counts.atrasadas ?? 0) > 0 },
    { label: 'Concluídas', value: counts['Concluída'] ?? 0 },
    { label: 'Total', value: counts.total ?? 0 },
  ];

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard/admin')} aria-label="Voltar para configurações">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Repeat className="h-5 w-5 text-rose-600" />
              Reposições
            </h1>
            <p className="text-xs text-muted-foreground">Acompanhamento de reposições e fichas vinculadas.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <Card key={card.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{card.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <span
                className={`text-2xl font-bold ${card.alert ? 'text-destructive' : ''}`}
                data-testid={`reposicoes-count-${card.label.toLowerCase()}`}
              >
                {card.value}
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((option) => (
          <Button
            key={option.value}
            size="sm"
            variant={filter === option.value ? 'default' : 'outline'}
            onClick={() => setFilter(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reposição</TableHead>
                <TableHead>Pedido original</TableHead>
                <TableHead>Ficha de reposição</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead>Previsão</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!isLoading && (data?.items.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    Nenhuma reposição encontrada.
                  </TableCell>
                </TableRow>
              )}
              {data?.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.numero ?? `#${item.id}`}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => void handleOpenFicha(item.order_id)}
                      className="text-sm font-medium text-primary hover:underline text-left"
                      title="Abrir ficha do pedido original"
                    >
                      {item.pedido_numero ? `#${item.pedido_numero}` : `ID ${item.order_id}`}
                    </button>
                    <div className="text-xs text-muted-foreground">{item.pedido_cliente ?? ''}</div>
                  </TableCell>
                  <TableCell>
                    {item.replacement_order_id ? (
                      <button
                        type="button"
                        onClick={() => void handleOpenFicha(item.replacement_order_id!)}
                        className="text-sm font-medium text-primary hover:underline text-left"
                        title="Abrir ficha de reposição"
                      >
                        {item.replacement_numero ? `#${item.replacement_numero}` : `ID ${item.replacement_order_id}`}
                      </button>
                    ) : (
                      '—'
                    )}
                    {item.zero_values && <span className="ml-1 text-xs text-muted-foreground">(cortesia)</span>}
                  </TableCell>
                  <TableCell className="max-w-[240px] truncate" title={item.motivo}>{item.motivo}</TableCell>
                  <TableCell>
                    <span className={item.atrasada ? 'text-destructive font-medium inline-flex items-center gap-1' : ''}>
                      {item.atrasada && <AlertTriangle className="h-3 w-3" />}
                      {formatDate(item.data_entrega_prevista)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{item.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right space-x-1">
                    {updatingId === item.id ? (
                      <Loader2 className="h-4 w-4 animate-spin inline" />
                    ) : (
                      (NEXT_ACTIONS[item.status] ?? []).map((action) => (
                        <Button key={action.status} size="sm" variant="ghost" onClick={() => void changeStatus(item, action.status)}>
                          {action.label}
                        </Button>
                      ))
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <OrderViewModal
        isOpen={Boolean(viewingOrder)}
        onClose={() => setViewingOrder(null)}
        order={viewingOrder}
        onOrderUpdate={(updated) => {
          setViewingOrder(updated);
          void load();
        }}
        onSelectLinkedOrder={(linked) => setViewingOrder(linked)}
      />
    </div>
  );
}

