import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  backupsApi,
  type BackupFileInfo,
  type BackupKind,
  type BackupStatusResponse,
} from '@/api/endpoints/backups';

const KIND_LABELS: Record<BackupKind, { label: string; className: string }> = {
  startup: { label: 'Troca de versão', className: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20' },
  pre_migrate: { label: 'Pré-migração', className: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20' },
  pre_rollback: { label: 'Pré-rollback', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' },
  pre_restore: { label: 'Pré-restauração', className: 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/20' },
  manual: { label: 'Manual', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20' },
  diario: { label: 'Diário', className: 'bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20' },
  pre_deploy: { label: 'Pré-deploy', className: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20' },
  outro: { label: 'Outro', className: 'bg-muted text-muted-foreground border-border' },
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatAge(ageHours?: number): string {
  if (ageHours === undefined || !Number.isFinite(ageHours)) return '';
  if (ageHours < 1) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    return `há ${mins} min`;
  }
  if (ageHours < 24) {
    return `há ${ageHours.toFixed(1)} h`;
  }
  const days = Math.floor(ageHours / 24);
  return `há ${days} dia${days > 1 ? 's' : ''}`;
}

export default function GestaoBackups() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [data, setData] = useState<BackupStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [verifyingFile, setVerifyingFile] = useState<string | null>(null);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [isRehearsing, setIsRehearsing] = useState(false);
  const [verifiedFiles, setVerifiedFiles] = useState<Record<string, boolean>>({});

  const loadBackups = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await backupsApi.getBackups(50);
      setData(response);
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Erro ao carregar backups',
        description: detail || 'Não foi possível consultar os backups no servidor.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setIsCreating(true);
    try {
      const result = await backupsApi.createManualBackup();
      toast({
        title: 'Backup criado e verificado',
        description: `${result.backup.filename} (${formatBytes(result.backup.size_bytes)}) salvo com integridade ok.`,
      });
      await loadBackups();
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao gerar backup',
        description: detail || 'Não foi possível criar o backup manual.',
        variant: 'destructive',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleVerifyBackup = async (item: BackupFileInfo) => {
    setVerifyingFile(item.filename);
    try {
      await backupsApi.verifyBackup(item.filename);
      setVerifiedFiles((prev) => ({ ...prev, [item.filename]: true }));
      toast({
        title: 'Integridade confirmada',
        description: `${item.filename} passou no PRAGMA integrity_check.`,
      });
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Backup corrompido ou inválido',
        description: detail || `Falha ao validar ${item.filename}.`,
        variant: 'destructive',
      });
    } finally {
      setVerifyingFile(null);
    }
  };

  const handleRehearsal = async () => {
    setIsRehearsing(true);
    try {
      const report = await backupsApi.rehearseRestore();
      const total = Object.values(report.tables).reduce((acc, n) => acc + n, 0);
      toast({
        title: 'Teste de restauração aprovado',
        description: `${report.backup_file}: ${Object.keys(report.tables).length} tabelas, ${total} registros (banco real não foi alterado).`,
      });
      await loadBackups();
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      const message =
        typeof detail === 'string'
          ? detail
          : (detail as { report?: { error?: string } } | undefined)?.report?.error;
      toast({
        title: 'Teste de restauração FALHOU',
        description: message || 'Não foi possível restaurar o backup em ambiente de teste.',
        variant: 'destructive',
      });
      await loadBackups();
    } finally {
      setIsRehearsing(false);
    }
  };

  const handleDownloadBackup = async (item: BackupFileInfo) => {
    setDownloadingFile(item.filename);
    try {
      const blob = await backupsApi.downloadBackup(item.filename);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast({
        title: 'Erro no download',
        description: `Não foi possível baixar ${item.filename}.`,
        variant: 'destructive',
      });
    } finally {
      setDownloadingFile(null);
    }
  };

  const isStatusOk = data?.status === 'ok';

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
              <Database className="h-5 w-5 text-emerald-600" />
              Backups do Banco de Dados
            </h1>
            <p className="text-xs text-muted-foreground">
              Backup automático em troca de versão, pré-migração e geração manual verificada.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadBackups()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleRehearsal()}
            disabled={isRehearsing}
          >
            {isRehearsing ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4 mr-2" />
            )}
            Testar Restauração
          </Button>
          <Button size="sm" onClick={() => void handleCreateBackup()} disabled={isCreating}>
            {isCreating ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <HardDrive className="h-4 w-4 mr-2" />
            )}
            Criar Backup Agora
          </Button>
        </div>
      </div>

      {/* Cards de resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Saúde do Backup
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="flex items-center gap-2">
              {isStatusOk ? (
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-amber-500" />
              )}
              <span className="text-lg font-bold">
                {data?.status === 'ok'
                  ? 'Em dia'
                  : data?.status === 'not_applicable'
                    ? 'Não aplicável'
                    : 'Atenção'}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {data?.latest_backup
                ? `Último ${formatAge(data.latest_backup.age_hours)}`
                : 'Nenhum backup encontrado'}
              {data?.is_stale && data.stale_hours ? ` — acima do limite de ${data.stale_hours} h` : ''}
            </p>
            <p
              className={`text-xs ${
                data?.last_rehearsal && !data.last_rehearsal.ok ? 'text-destructive font-medium' : 'text-muted-foreground'
              }`}
              data-testid="rehearsal-status"
            >
              {!data?.last_rehearsal
                ? 'Restauração ainda não testada'
                : data.last_rehearsal.ok
                  ? `Restauração testada em ${formatDateTime(data.last_rehearsal.ran_at)}`
                  : `Teste de restauração falhou: ${data.last_rehearsal.error ?? 'erro desconhecido'}`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Backup na Troca de Versão
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant={data?.auto_backup_enabled ? 'default' : 'secondary'}>
                {data?.auto_backup_enabled ? 'Ativo' : 'Desativado'}
              </Badge>
              {data?.version_synced && (
                <Badge variant="outline" className="text-emerald-700 border-emerald-500/30">
                  Versão protegida
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground truncate" title={data?.version_stamp}>
              Assinatura: {data?.version_stamp || '—'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Armazenamento
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-lg font-bold">
              {data ? `${data.total_backups} arquivo${data.total_backups === 1 ? '' : 's'}` : '—'}
            </div>
            <p className="text-xs text-muted-foreground">
              Total: {formatBytes(data?.total_size_bytes ?? 0)} • Banco atual:{' '}
              {formatBytes(data?.database_size_bytes ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Espelho Externo
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-lg font-bold">
              {!data?.mirror_dir
                ? 'Não configurado'
                : data.mirror_accessible
                  ? 'Acessível'
                  : 'Indisponível'}
            </div>
            <p className="text-xs text-muted-foreground truncate" title={data?.mirror_dir ?? undefined}>
              {data?.mirror_dir || 'Configure SGP_BACKUP_MIRROR_DIR'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabela de backups */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base">Histórico de Backups</CardTitle>
            {data?.backup_dir && (
              <p className="text-xs text-muted-foreground font-mono mt-0.5">{data.backup_dir}</p>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
              <Loader2 className="h-5 w-5 animate-spin" />
              Carregando backups...
            </div>
          ) : !data || data.backups.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground text-sm">
              Nenhum arquivo de backup encontrado. Clique em <strong>Criar Backup Agora</strong> para
              gerar o primeiro snapshot verificado.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Arquivo</TableHead>
                    <TableHead>Origem</TableHead>
                    <TableHead>Data / Hora</TableHead>
                    <TableHead className="text-right">Tamanho</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.backups.map((item) => {
                    const kindMeta = KIND_LABELS[item.kind] ?? KIND_LABELS.outro;
                    const isVerifying = verifyingFile === item.filename;
                    const isDownloading = downloadingFile === item.filename;
                    const isVerified = verifiedFiles[item.filename];

                    return (
                      <TableRow key={item.filename}>
                        <TableCell className="font-mono text-xs">{item.filename}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={kindMeta.className}>
                            {kindMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(item.created_at)}
                        </TableCell>
                        <TableCell className="text-right text-xs font-medium">
                          {formatBytes(item.size_bytes)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleVerifyBackup(item)}
                              disabled={isVerifying}
                            >
                              {isVerifying ? (
                                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                              ) : isVerified ? (
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                              ) : (
                                <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              {isVerified ? 'Íntegro' : 'Verificar'}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleDownloadBackup(item)}
                              disabled={isDownloading}
                              aria-label={`Baixar ${item.filename}`}
                            >
                              {isDownloading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Guia de restauração segura */}
      <Card className="border-dashed">
        <CardContent className="pt-5 flex items-start gap-3 text-xs text-muted-foreground">
          <Terminal className="h-4 w-4 text-primary mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">Restauração segura no servidor</p>
            <p>
              Para evitar concorrência com conexões abertas, pare o serviço da API e execute no servidor:{' '}
              <code className="px-1.5 py-0.5 rounded bg-muted text-foreground">
                python scripts/restore_database.py --file NOME_DO_ARQUIVO.db
              </code>
              . O script valida a integridade e gera automaticamente um backup de segurança antes de
              substituir o banco atual.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

