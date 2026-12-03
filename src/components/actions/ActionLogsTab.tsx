import { AlertTriangle, CheckCircle2, History, Trash2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ActionExecutionLog } from '@/types/actions';
import { TRIGGER_LABELS } from './constants';

interface ActionLogsTabProps {
  logs: ActionExecutionLog[];
  onClearLogs: () => void;
}

export function ActionLogsTab({ logs, onClearLogs }: ActionLogsTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Últimas {logs.length} execuções registradas (compartilhado com o servidor).
        </p>
        {logs.length > 0 && (
          <Button variant="outline" size="sm" onClick={onClearLogs}>
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            Limpar Histórico
          </Button>
        )}
      </div>

      {logs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <History className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p className="font-medium">Nenhuma execução registrada ainda</p>
            <p className="text-xs mt-1">
              Use o botão Testar em uma regra ou aguarde eventos reais de pedidos.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {logs.map((log) => (
            <Card key={log.id}>
              <CardContent className="p-4 flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {log.status === 'success' && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  )}
                  {log.status === 'warning' && (
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                  )}
                  {log.status === 'error' && <XCircle className="h-4 w-4 text-red-500" />}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{log.ruleName}</span>
                      <Badge variant="outline" className="text-[11px]">
                        Pedido #{log.orderNumero}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        {TRIGGER_LABELS[log.trigger] || log.trigger}
                      </Badge>
                      {log.simulated && (
                        <Badge variant="outline" className="text-[11px] border-purple-400 text-purple-600">
                          Simulação
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {new Date(log.executedAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <p className="text-sm text-foreground/90">{log.summary}</p>
                  {log.details.length > 1 && (
                    <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-0.5">
                      {log.details.slice(1).map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

