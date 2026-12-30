import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Clock,
  Download,
  Loader2,
  Monitor,
  MousePointerClick,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react';
import { telemetryApi, type TelemetrySummaryResponse } from '@/api/endpoints/telemetry';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function compareSemver(a: string | null | undefined, b: string | null | undefined): number {
  const parse = (v?: string | null) =>
    (v || '')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((s) => Number.parseInt(s.replace(/\D/g, ''), 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export default function GestaoTelemetria() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [days, setDays] = useState<string>('7');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [setorFilter, setSetorFilter] = useState<string>('all');
  const [summary, setSummary] = useState<TelemetrySummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [cleaning, setCleaning] = useState<boolean>(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await telemetryApi.getSummary({
        days: Number(days),
        platform: platformFilter === 'all' ? undefined : platformFilter,
        setor: setorFilter === 'all' ? undefined : setorFilter,
      });
      setSummary(data);
    } catch {
      toast({
        title: 'Erro ao carregar telemetria',
        description: 'Não foi possível consultar os dados de uso no servidor.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [days, platformFilter, setorFilter, toast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleCleanup = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const res = await telemetryApi.cleanup(30);
      toast({
        title: 'Limpeza concluída',
        description: `${res.deleted} evento(s) com mais de ${res.keep_days} dias removido(s).`,
      });
      await loadSummary();
    } catch {
      toast({
        title: 'Erro ao limpar telemetria',
        description: 'Não foi possível remover eventos antigos.',
        variant: 'destructive',
      });
    } finally {
      setCleaning(false);
    }
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines: string[] = [
      'Secao;Nome;Detalhe1;Detalhe2;Detalhe3;Detalhe4',
      ...summary.users_breakdown.map((u) =>
        [
          'Usuario',
          u.username,
          u.is_online ? 'Online' : 'Offline',
          u.app_version || '',
          u.current_route || '',
          `${u.events_count} eventos / ${u.errors_count} erros`,
        ]
          .map(esc)
          .join(';')
      ),
      ...summary.top_pages.map((p) =>
        ['Tela', p.route, `${p.views} acessos`, `${p.unique_users} usuarios`, formatDuration(p.avg_duration_ms), '']
          .map(esc)
          .join(';')
      ),
      ...(summary.slow_endpoints || []).map((s) =>
        ['EndpointLento', s.endpoint, `${s.count}x`, `media ${formatDuration(s.avg_duration_ms)}`, `max ${formatDuration(s.max_duration_ms)}`, '']
          .map(esc)
          .join(';')
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `telemetria_${days}d_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const maxHourCount = summary
    ? Math.max(1, ...summary.hourly_activity.map((h) => h.count))
    : 1;

  const clientAppVersion = import.meta.env?.VITE_APP_VERSION || null;
  const referenceVersion =
    summary?.latest_app_version && clientAppVersion
      ? compareSemver(summary.latest_app_version, clientAppVersion) >= 0
        ? summary.latest_app_version
        : clientAppVersion
      : summary?.latest_app_version || clientAppVersion;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/dashboard/admin')}
          >
            <ArrowLeft className="h-4 w-4 mr-1" />
            Voltar
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Activity className="h-5 w-5 text-cyan-600" />
              Telemetria de Uso do Sistema
            </h1>
            <p className="text-xs text-muted-foreground">
              Navegação por tela, ações principais, plataformas, horários de pico e erros/lentidão.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-[140px] h-9">
              <SelectValue placeholder="Período" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Últimas 24h</SelectItem>
              <SelectItem value="7">Últimos 7 dias</SelectItem>
              <SelectItem value="30">Últimos 30 dias</SelectItem>
              <SelectItem value="90">Últimos 90 dias</SelectItem>
            </SelectContent>
          </Select>

          <Select value={platformFilter} onValueChange={setPlatformFilter}>
            <SelectTrigger className="w-[145px] h-9">
              <SelectValue placeholder="Plataforma" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas plataformas</SelectItem>
              <SelectItem value="tauri">Desktop (Tauri)</SelectItem>
              <SelectItem value="pwa">PWA Instalado</SelectItem>
              <SelectItem value="web">Navegador Web</SelectItem>
            </SelectContent>
          </Select>

          <Select value={setorFilter} onValueChange={setSetorFilter}>
            <SelectTrigger className="w-[140px] h-9">
              <SelectValue placeholder="Setor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos setores</SelectItem>
              <SelectItem value="admin">Administração</SelectItem>
              <SelectItem value="financeiro">Financeiro</SelectItem>
              <SelectItem value="vendas">Vendas</SelectItem>
              <SelectItem value="designer">Designer</SelectItem>
              <SelectItem value="conferencia">Conferência</SelectItem>
              <SelectItem value="expedicao">Expedição</SelectItem>
              <SelectItem value="impressao">Impressão</SelectItem>
              <SelectItem value="costura">Costura</SelectItem>
              <SelectItem value="geral">Geral</SelectItem>
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={!summary}
          >
            <Download className="h-4 w-4 mr-1" />
            CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSummary()}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin mr-1" />
            ) : (
              <RefreshCw className="h-4 w-4 mr-1" />
            )}
            Atualizar
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCleanup()}
            disabled={cleaning}
            title="Remove eventos com mais de 30 dias"
          >
            {cleaning ? (
              <Loader2 className="h-4 w-4 animate-spin mr-1" />
            ) : (
              <Trash2 className="h-4 w-4 mr-1" />
            )}
            Limpar &gt;30d
          </Button>
        </div>
      </div>

      {loading && !summary ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin mr-2" />
          Carregando telemetria...
        </div>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs">Eventos Registrados</CardDescription>
                <CardTitle className="text-2xl">{summary.total_events.toLocaleString('pt-BR')}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  Online Agora
                </CardDescription>
                <CardTitle className="text-2xl text-emerald-600">{summary.online_users ?? 0}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> Usuários Ativos
                </CardDescription>
                <CardTitle className="text-2xl">{summary.active_users}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs flex items-center gap-1">
                  <Monitor className="h-3.5 w-3.5" /> Sessões
                </CardDescription>
                <CardTitle className="text-2xl">{summary.total_sessions}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 text-red-500" /> Erros
                </CardDescription>
                <CardTitle className="text-2xl text-red-600">{summary.error_count}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1 pt-4 px-4">
                <CardDescription className="text-xs flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-amber-500" /> Lentidões (&gt;2,5s)
                </CardDescription>
                <CardTitle className="text-2xl text-amber-600">{summary.slow_count}</CardTitle>
              </CardHeader>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="md:col-span-2">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">Uso por Horário (Brasília)</CardTitle>
                <CardDescription className="text-xs">
                  Identifique os horários de pico nas estações de trabalho
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-1 h-28 pt-2">
                  {summary.hourly_activity.map((h) => {
                    const pct = Math.max(4, Math.round((h.count / maxHourCount) * 100));
                    return (
                      <div
                        key={h.hour}
                        className="flex-1 flex flex-col items-center gap-1"
                        title={`${String(h.hour).padStart(2, '0')}h: ${h.count} evento(s)`}
                      >
                        <div className="w-full flex items-end justify-center h-20">
                          <div
                            className="w-full rounded-t bg-cyan-600/80 hover:bg-cyan-500 transition-colors"
                            style={{ height: `${h.count === 0 ? 3 : pct}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-muted-foreground">
                          {h.hour % 3 === 0 ? `${String(h.hour).padStart(2, '0')}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">Plataformas e Setores</CardTitle>
                <CardDescription className="text-xs">Onde o sistema está sendo aberto</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="space-y-1.5">
                  {summary.platform_breakdown.map((p) => (
                    <div key={p.platform} className="flex items-center justify-between">
                      <Badge variant="outline" className="uppercase text-[10px]">
                        {p.platform}
                      </Badge>
                      <span className="text-muted-foreground">
                        {p.events_count} eventos • {p.unique_users} usuário(s)
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t pt-2 space-y-1.5">
                  {summary.setor_breakdown.slice(0, 6).map((s) => (
                    <div key={s.setor} className="flex items-center justify-between">
                      <span className="font-medium capitalize">{s.setor}</span>
                      <span className="text-muted-foreground">
                        {s.events_count} ({s.unique_users} usr)
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="pages">
            <TabsList>
              <TabsTrigger value="pages">Telas mais usadas ({summary.top_pages.length})</TabsTrigger>
              <TabsTrigger value="actions">
                <MousePointerClick className="h-3.5 w-3.5 mr-1" />
                Ações ({summary.top_actions.length})
              </TabsTrigger>
              <TabsTrigger value="users">Usuários ({summary.users_breakdown.length})</TabsTrigger>
              <TabsTrigger value="errors">
                Erros &amp; Lentidão ({summary.recent_errors.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="pages">
              <Card>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left p-3">Rota / Tela</th>
                        <th className="text-right p-3">Acessos</th>
                        <th className="text-right p-3">Usuários Únicos</th>
                        <th className="text-right p-3">Tempo Médio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.top_pages.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-muted-foreground">
                            Nenhuma navegação registrada no período.
                          </td>
                        </tr>
                      ) : (
                        summary.top_pages.map((p) => (
                          <tr key={p.route} className="hover:bg-muted/30">
                            <td className="p-3 font-mono text-xs">{p.route}</td>
                            <td className="p-3 text-right font-semibold">{p.views}</td>
                            <td className="p-3 text-right">{p.unique_users}</td>
                            <td className="p-3 text-right text-muted-foreground">
                              {formatDuration(p.avg_duration_ms)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="actions">
              <Card>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left p-3">Ação</th>
                        <th className="text-left p-3">Categoria</th>
                        <th className="text-right p-3">Execuções</th>
                        <th className="text-right p-3">Falhas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.top_actions.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-muted-foreground">
                            Nenhuma ação específica registrada ainda.
                          </td>
                        </tr>
                      ) : (
                        summary.top_actions.map((a) => (
                          <tr key={`${a.category}-${a.event_name}`} className="hover:bg-muted/30">
                            <td className="p-3 font-mono text-xs">{a.event_name}</td>
                            <td className="p-3">
                              <Badge variant="secondary" className="text-[10px] uppercase">
                                {a.category}
                              </Badge>
                            </td>
                            <td className="p-3 text-right font-semibold">{a.count}</td>
                            <td className="p-3 text-right">
                              {a.error_count > 0 ? (
                                <Badge variant="destructive">{a.error_count}</Badge>
                              ) : (
                                <span className="text-muted-foreground">0</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="users">
              <Card>
                <CardContent className="p-0 overflow-x-auto">
                  {referenceVersion ? (
                    <div className="px-3 py-2 border-b bg-muted/20 text-xs text-muted-foreground flex items-center justify-between">
                      <span>
                        Versão mais recente detectada:{' '}
                        <strong className="text-foreground">v{referenceVersion.replace(/^v/i, '')}</strong>
                      </span>
                      <span>Online = ativo nos últimos 5 min</span>
                    </div>
                  ) : null}
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left p-3">Usuário</th>
                        <th className="text-left p-3">Status</th>
                        <th className="text-left p-3">Versão</th>
                        <th className="text-left p-3">Tela Atual</th>
                        <th className="text-left p-3">Setor</th>
                        <th className="text-left p-3">Plataformas</th>
                        <th className="text-right p-3">Eventos</th>
                        <th className="text-right p-3">Erros</th>
                        <th className="text-right p-3">Última Atividade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.users_breakdown.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-6 text-center text-muted-foreground">
                            Nenhum usuário ativo registrado no período.
                          </td>
                        </tr>
                      ) : (
                        summary.users_breakdown.map((u) => {
                          const hasVersion = Boolean(u.app_version);
                          const isUpToDate =
                            hasVersion && referenceVersion
                              ? compareSemver(u.app_version, referenceVersion) >= 0
                              : u.is_up_to_date;
                          return (
                            <tr key={u.username} className="hover:bg-muted/30">
                              <td className="p-3 font-medium">{u.username}</td>
                              <td className="p-3">
                                {u.is_online ? (
                                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] gap-1">
                                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                                    Online
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-muted-foreground text-[10px]">
                                    Offline
                                  </Badge>
                                )}
                              </td>
                              <td className="p-3">
                                {hasVersion ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-xs">
                                      v{u.app_version!.replace(/^v/i, '')}
                                    </span>
                                    {isUpToDate === true ? (
                                      <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-[10px]">
                                        Atualizado
                                      </Badge>
                                    ) : isUpToDate === false ? (
                                      <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px]">
                                        Desatualizado
                                      </Badge>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </td>
                              <td className="p-3 font-mono text-xs text-muted-foreground max-w-[180px] truncate">
                                {u.current_route || '—'}
                              </td>
                              <td className="p-3 capitalize text-xs">{u.setor}</td>
                              <td className="p-3">
                                <div className="flex gap-1">
                                  {u.platforms.map((pl) => (
                                    <Badge key={pl} variant="outline" className="text-[10px] uppercase">
                                      {pl}
                                    </Badge>
                                  ))}
                                </div>
                              </td>
                              <td className="p-3 text-right font-semibold">{u.events_count}</td>
                              <td className="p-3 text-right">
                                {u.errors_count > 0 ? (
                                  <Badge variant="destructive">{u.errors_count}</Badge>
                                ) : (
                                  <span className="text-muted-foreground">0</span>
                                )}
                              </td>
                              <td className="p-3 text-right text-xs text-muted-foreground">
                                {formatDateTime(u.last_seen)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="errors" className="space-y-4">
              {summary.slow_endpoints && summary.slow_endpoints.length > 0 ? (
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                      Endpoints com Maior Lentidão (&gt;2,5s)
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Ranking dos endpoints mais lentos para priorizar otimizações
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-xs text-muted-foreground">
                        <tr>
                          <th className="text-left p-3">Endpoint</th>
                          <th className="text-right p-3">Ocorrências</th>
                          <th className="text-right p-3">Tempo Médio</th>
                          <th className="text-right p-3">Pico Máximo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {summary.slow_endpoints.map((ep) => (
                          <tr key={ep.endpoint} className="hover:bg-muted/30">
                            <td className="p-3 font-mono text-xs">{ep.endpoint}</td>
                            <td className="p-3 text-right font-semibold">{ep.count}</td>
                            <td className="p-3 text-right text-amber-600">
                              {formatDuration(ep.avg_duration_ms)}
                            </td>
                            <td className="p-3 text-right text-red-600 font-medium">
                              {formatDuration(ep.max_duration_ms)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardContent className="p-0 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left p-3">Quando</th>
                        <th className="text-left p-3">Tipo / Evento</th>
                        <th className="text-left p-3">Usuário</th>
                        <th className="text-left p-3">Rota</th>
                        <th className="text-left p-3">Detalhes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.recent_errors.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-muted-foreground">
                            Nenhum erro ou lentidão registrado no período.
                          </td>
                        </tr>
                      ) : (
                        summary.recent_errors.map((err) => (
                          <tr key={err.id} className="hover:bg-muted/30">
                            <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                              {formatDateTime(err.created_at)}
                            </td>
                            <td className="p-3">
                              <Badge
                                variant={err.event_type === 'slow_request' ? 'secondary' : 'destructive'}
                                className="text-[10px]"
                              >
                                {err.event_name}
                              </Badge>
                              {err.duration_ms ? (
                                <span className="ml-1.5 text-[11px] text-muted-foreground">
                                  {formatDuration(err.duration_ms)}
                                </span>
                              ) : null}
                            </td>
                            <td className="p-3 text-xs">
                              {err.username} ({err.platform})
                            </td>
                            <td className="p-3 font-mono text-xs">{err.route || '—'}</td>
                            <td className="p-3 font-mono text-[11px] text-muted-foreground max-w-xs truncate">
                              {err.metadata ? JSON.stringify(err.metadata) : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </>
      ) : null}
    </div>
  );
}

