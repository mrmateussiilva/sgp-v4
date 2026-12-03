import { useEffect, useMemo, useState } from 'react';
import {
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { ActionLogsTab } from '@/components/actions/ActionLogsTab';
import { ActionSimulatorTab } from '@/components/actions/ActionSimulatorTab';
import { RuleCard } from '@/components/actions/RuleCard';
import {
  RuleEditorDialog,
  RuleEditorSubmitPayload,
} from '@/components/actions/RuleEditorDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { simulateSingleRule } from '@/services/actionEngine';
import { useActionStore } from '@/store/actionStore';
import { AutomationRule } from '@/types/actions';

export default function ActionsPage() {
  const rules = useActionStore((s) => s.rules);
  const logs = useActionStore((s) => s.logs);
  const isSyncing = useActionStore((s) => s.isSyncing);
  const syncFromServer = useActionStore((s) => s.syncFromServer);
  const addRule = useActionStore((s) => s.addRule);
  const updateRule = useActionStore((s) => s.updateRule);
  const deleteRule = useActionStore((s) => s.deleteRule);
  const toggleRule = useActionStore((s) => s.toggleRule);
  const clearLogs = useActionStore((s) => s.clearLogs);
  const resetDefaultRules = useActionStore((s) => s.resetDefaultRules);
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);

  useEffect(() => {
    void syncFromServer();
  }, [syncFromServer]);

  const stats = useMemo(
    () => ({
      totalRules: rules.length,
      activeCount: rules.filter((r) => r.enabled).length,
      totalExecutions: logs.length,
      warningsCount: logs.filter((l) => l.status === 'warning' || l.status === 'error').length,
    }),
    [rules, logs]
  );

  const handleOpenCreate = () => {
    setEditingRule(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (rule: AutomationRule) => {
    setEditingRule(rule);
    setDialogOpen(true);
  };

  const handleSaveRule = (payload: RuleEditorSubmitPayload, editingId: string | null) => {
    if (editingId) {
      updateRule(editingId, payload);
      toast({ title: 'Regra atualizada', description: `"${payload.name}" sincronizada com todos os PCs.` });
    } else {
      addRule(payload);
      toast({ title: 'Regra criada', description: `"${payload.name}" ativa e compartilhada na rede.` });
    }
    setDialogOpen(false);
  };

  const handleDuplicate = (rule: AutomationRule) => {
    addRule({
      name: `${rule.name} (Cópia)`,
      description: rule.description,
      enabled: false,
      trigger: rule.trigger,
      triggerStage: rule.triggerStage,
      delaySeconds: rule.delaySeconds,
      targetSetores: rule.targetSetores ? [...rule.targetSetores] : [],
      conditions: rule.conditions.map((c) => ({ ...c, id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` })),
      effects: rule.effects.map((e) => ({ ...e, id: `eff-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` })),
    });
    toast({ title: 'Regra duplicada', description: 'A cópia foi criada pausada para você ajustar.' });
  };

  const handleDelete = (rule: AutomationRule) => {
    deleteRule(rule.id);
    toast({ title: 'Regra removida', description: `"${rule.name}" foi excluída.` });
  };

  const handleTest = async (rule: AutomationRule) => {
    setTestingRuleId(rule.id);
    try {
      await simulateSingleRule(rule.id);
    } finally {
      setTestingRuleId(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Zap className="h-6 w-6 text-amber-500" />
            <h1 className="text-2xl font-bold tracking-tight">Actions</h1>
            <Badge variant="secondary" className="text-xs">
              Beta
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Automações compartilhadas entre todos os computadores, com filtro por setor e execução server-side.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void syncFromServer()}
            disabled={isSyncing}
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Sincronizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              resetDefaultRules();
              toast({ title: 'Regras padrão restauradas' });
            }}
          >
            <RotateCcw className="h-4 w-4 mr-1.5" />
            Restaurar Padrões
          </Button>
          <Button size="sm" onClick={handleOpenCreate}>
            <Plus className="h-4 w-4 mr-1.5" />
            Nova Action
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total de Regras</p>
            <p className="text-2xl font-bold mt-1">{stats.totalRules}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Regras Ativas</p>
            <p className="text-2xl font-bold mt-1 text-emerald-600">{stats.activeCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Execuções Registradas</p>
            <p className="text-2xl font-bold mt-1">{stats.totalExecutions}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Alertas / Erros</p>
            <p className="text-2xl font-bold mt-1 text-amber-600">{stats.warningsCount}</p>
          </CardContent>
        </Card>
      </div>

      {/* Abas */}
      <Tabs defaultValue="rules" className="space-y-4">
        <TabsList>
          <TabsTrigger value="rules" className="gap-1.5">
            <SlidersHorizontal className="h-4 w-4" />
            Regras ({rules.length})
          </TabsTrigger>
          <TabsTrigger value="simulator" className="gap-1.5">
            <Sparkles className="h-4 w-4" />
            Simulador
          </TabsTrigger>
          <TabsTrigger value="logs" className="gap-1.5">
            <History className="h-4 w-4" />
            Histórico ({logs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="space-y-3">
          {rules.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground space-y-3">
                <Zap className="h-10 w-10 mx-auto opacity-40" />
                <p className="font-medium">Nenhuma regra cadastrada</p>
                <Button size="sm" onClick={handleOpenCreate}>
                  <Plus className="h-4 w-4 mr-1.5" />
                  Criar Primeira Action
                </Button>
              </CardContent>
            </Card>
          ) : (
            rules.map((rule) => (
              <RuleCard
                key={rule.id}
                rule={rule}
                isTesting={testingRuleId === rule.id}
                onToggle={toggleRule}
                onTest={handleTest}
                onDuplicate={handleDuplicate}
                onEdit={handleOpenEdit}
                onDelete={handleDelete}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="simulator">
          <ActionSimulatorTab />
        </TabsContent>

        <TabsContent value="logs">
          <ActionLogsTab logs={logs} onClearLogs={clearLogs} />
        </TabsContent>
      </Tabs>

      <RuleEditorDialog
        open={dialogOpen}
        editingRule={editingRule}
        onOpenChange={setDialogOpen}
        onSave={handleSaveRule}
      />
    </div>
  );
}
