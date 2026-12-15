import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { auditApi, type AuditLogEntry } from '@/api/endpoints/audit';

const PAGE_SIZE = 100;

const ACTION_META: Record<string, { label: string; className: string }> = {
  login_success: {
    label: 'Login aprovado',
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  },
  login_failed: {
    label: 'Login recusado',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
  },
  login_blocked: {
    label: 'Login bloqueado (429)',
    className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20',
  },
  user_created: {
    label: 'Usuário criado',
    className: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20',
  },
  user_updated: {
    label: 'Usuário alterado',
    className: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20',
  },
  user_deleted: {
    label: 'Usuário excluído',
    className: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20',
  },
  backup_created: {
    label: 'Backup criado',
    className: 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20',
  },
  restore_rehearsal: {
    label: 'Teste de restauração',
    className: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20',
  },
  backup_downloaded: {
    label: 'Backup baixado',
    className: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
  },
};

const ACTION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todas as ações' },
  ...Object.entries(ACTION_META).map(([value, meta]) => ({ value, label: meta.label })),
];

type OutcomeFilter = 'all' | 'success' | 'failure';

const REASON_LABELS: Record<string, string> = {
  bad_password: 'Senha incorreta',
  unknown_user: 'Usuário não cadastrado',
  inactive_user: 'Usuário inativo',
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(parsed);
  } catch {
    return iso;
  }
}

export function formatAuditDetail(rawDetail: string | null): string {
  if (!rawDetail) return '—';
  try {
    const parsed = JSON.parse(rawDetail) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return rawDetail;
    }

    const parts: string[] = [];

    if (typeof parsed.reason === 'string') {
      parts.push(REASON_LABELS[parsed.reason] ?? parsed.reason);
    }
    if (parsed.locked === true) {
      parts.push('Bloqueio temporário ativado');
    }
    if (typeof parsed.retry_after_seconds === 'number') {
      const mins = Math.max(1, Math.ceil(parsed.retry_after_seconds / 60));
      parts.push(`Aguardar ~${mins} min`);
    }
    if (typeof parsed.username === 'string') {
      parts.push(`Conta: ${parsed.username}`);
    }
    if (typeof parsed.is_admin === 'boolean') {
      parts.push(parsed.is_admin ? 'Perfil: Admin' : 'Perfil: Operador');
    }
    if (typeof parsed.target === 'string') {
      parts.push(`Alvo: ${parsed.target}`);
    }
    if (Array.isArray(parsed.fields) && parsed.fields.length > 0) {
      parts.push(`Campos: ${parsed.fields.join(', ')}`);
    }
    if (parsed.password_changed === true) {
      parts.push('Senha redefinida');
    }
    if (typeof parsed.size_bytes === 'number') {
      parts.push(`Tamanho: ${formatBytes(parsed.size_bytes)}`);
    }
    if (typeof parsed.ok === 'boolean') {
      parts.push(parsed.ok ? 'Integridade aprovada' : 'Falha na validação');
    }
    if (typeof parsed.error === 'string' && parsed.error) {
      parts.push(`Erro: ${parsed.error}`);
    }

    if (parts.length > 0) {
      return parts.join(' • ');
    }

    return Object.entries(parsed)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(' • ');
  } catch {
    return rawDetail;
  }
}

export default function GestaoAuditoria() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState<string>('');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [usernameInput, setUsernameInput] = useState<string>('');
  const [activeUsername, setActiveUsername] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);

  const buildQuery = useCallback(
    (offset: number) => ({
      action: actionFilter || undefined,
      username: activeUsername || undefined,
      success:
        outcomeFilter === 'all' ? undefined : outcomeFilter === 'success',
      limit: PAGE_SIZE,
      offset,
    }),
    [actionFilter, activeUsername, outcomeFilter]
  );

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await auditApi.listAuditLogs(buildQuery(0));
      setEntries(items);
      setHasMore(items.length === PAGE_SIZE);
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Erro ao carregar auditoria',
        description: typeof detail === 'string' ? detail : 'Não foi possível consultar a trilha de auditoria.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [buildQuery, toast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const nextBatch = await auditApi.listAuditLogs(buildQuery(entries.length));
      setEntries((prev) => [...prev, ...nextBatch]);
      setHasMore(nextBatch.length === PAGE_SIZE);
    } catch {
      toast({
        title: 'Erro ao carregar mais registros',
        description: 'Tente atualizar a página novamente.',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveUsername(usernameInput.trim());
  };

  const handleClearFilters = () => {
    setActionFilter('');
    setOutcomeFilter('all');
    setUsernameInput('');
    setActiveUsername('');
  };

  const hasActiveFilters = Boolean(actionFilter || outcomeFilter !== 'all' || activeUsername);

  const summary = useMemo(() => {
    let successes = 0;
    let failures = 0;
    const users = new Set<string>();
    for (const item of entries) {
      if (item.success) successes += 1;
      else failures += 1;
      if (item.username) users.add(item.username.toLowerCase());
    }
    return {
      total: entries.length,
      successes,
      failures,
      distinctUsers: users.size,
    };
  }, [entries]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/dashboard/admin')}
            aria-label="Voltar para configurações"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              Trilha de Auditoria
            </h1>
            <p className="text-xs text-muted-foreground">
              Histórico de autenticações, bloqueios de login, gestão de usuários e operações de backup.
            </p>
          </div>
        </div>

        <Button variant="outline" size="sm" onClick={() => void loadLogs()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Atualizar
        </Button>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Eventos listados
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold" data-testid="audit-count-total">
              {summary.total}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Operações OK
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold text-emerald-600" data-testid="audit-count-success">
              {summary.successes}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Falhas / Bloqueios
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span
              className={`text-2xl font-bold ${summary.failures > 0 ? 'text-destructive' : ''}`}
              data-testid="audit-count-failures"
            >
              {summary.failures}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Contas envolvidas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold" data-testid="audit-count-users">
              {summary.distinctUsers}
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Barra de filtros */}
      <Card>
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground inline-flex items-center gap-1 mr-1">
              <Filter className="h-3.5 w-3.5" />
              Resultado:
            </span>
            {(
              [
                { value: 'all', label: 'Todos' },
                { value: 'success', label: 'Sucesso' },
                { value: 'failure', label: 'Falhas / Bloqueios' },
              ] as const
            ).map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={outcomeFilter === opt.value ? 'default' : 'outline'}
                onClick={() => setOutcomeFilter(opt.value)}
              >
                {opt.label}
              </Button>
            ))}

            <select
              aria-label="Filtrar por ação"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-card text-card-foreground px-3 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Input
                placeholder="Filtrar por usuário..."
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                aria-label="Filtrar por usuário"
                className="h-9 text-xs pr-8"
                noUppercase
              />
              {usernameInput && (
                <button
                  type="button"
                  aria-label="Limpar usuário"
                  onClick={() => {
                    setUsernameInput('');
                    setActiveUsername('');
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button type="submit" size="sm" variant="secondary">
              <Search className="h-3.5 w-3.5 mr-1.5" />
              Buscar
            </Button>
            {hasActiveFilters && (
              <Button type="button" size="sm" variant="ghost" onClick={handleClearFilters}>
                Limpar filtros
              </Button>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Tabela de eventos */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data / Hora</TableHead>
                <TableHead>Ação</TableHead>
                <TableHead>Usuário</TableHead>
                <TableHead>Alvo / Entidade</TableHead>
                <TableHead>Detalhes</TableHead>
                <TableHead>IP</TableHead>
                <TableHead className="text-right">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && entries.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin inline mr-2" />
                    Carregando registros de auditoria...
                  </TableCell>
                </TableRow>
              )}

              {!isLoading && entries.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                    Nenhum evento de auditoria encontrado para os filtros atuais.
                  </TableCell>
                </TableRow>
              )}

              {entries.map((entry) => {
                const meta = ACTION_META[entry.action] ?? {
                  label: entry.action,
                  className: 'bg-muted text-muted-foreground border-border',
                };
                const targetText = entry.entity
                  ? entry.entity_id
                    ? `${entry.entity} #${entry.entity_id}`
                    : entry.entity
                  : entry.entity_id ?? '—';
                const detailText = formatAuditDetail(entry.detail);

                return (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(entry.created_at)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={meta.className}>
                        {meta.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium text-sm">
                      {entry.username ?? '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate" title={targetText}>
                      {targetText}
                    </TableCell>
                    <TableCell className="text-xs max-w-[300px] truncate" title={detailText}>
                      {detailText}
                    </TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground">
                      {entry.ip ?? '—'}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {entry.success ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          OK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-destructive">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          Alerta
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {hasMore && (
            <div className="p-4 border-t border-border/50 flex justify-center">
              <Button variant="outline" size="sm" onClick={() => void handleLoadMore()} disabled={isLoadingMore}>
                {isLoadingMore && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Carregar mais registros
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

