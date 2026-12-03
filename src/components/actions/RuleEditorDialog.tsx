import { useEffect, useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  ActionCondition,
  ActionConditionField,
  ActionConditionOperator,
  ActionEffectConfig,
  ActionEffectType,
  ActionTriggerType,
  AutomationRule,
  ProductionStageKey,
} from '@/types/actions';
import {
  ACTION_SETORES,
  EFFECT_LABELS,
  FIELD_LABELS,
  OPERATOR_LABELS,
  STAGE_LABELS,
  TEMPLATE_VARIABLES,
  TRIGGER_LABELS,
} from './constants';

export interface RuleEditorSubmitPayload {
  name: string;
  description: string;
  enabled: boolean;
  trigger: ActionTriggerType;
  triggerStage?: ProductionStageKey | 'any';
  delaySeconds: number;
  targetSetores: string[];
  conditions: ActionCondition[];
  effects: ActionEffectConfig[];
}

interface RuleEditorDialogProps {
  open: boolean;
  editingRule: AutomationRule | null;
  onOpenChange: (open: boolean) => void;
  onSave: (payload: RuleEditorSubmitPayload, editingId: string | null) => void;
}

const createDefaultEffect = (): ActionEffectConfig => ({
  id: `eff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  type: 'notify_bell',
  notificationTitle: '⚡ Pedido #{numero} — {cliente}',
  notificationMessage: 'Envio: {forma_envio} | Valor: R$ {valor_total}',
  stockMinThreshold: 20,
  notifyOnlyOnLowStock: true,
  targetMaterialName: '',
  autoOpenPrintModal: false,
  webhookUrl: '',
});

export function RuleEditorDialog({
  open,
  editingRule,
  onOpenChange,
  onSave,
}: RuleEditorDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [trigger, setTrigger] = useState<ActionTriggerType>('order_created');
  const [triggerStage, setTriggerStage] = useState<ProductionStageKey | 'any'>('pronto');
  const [delaySeconds, setDelaySeconds] = useState<number>(6);
  const [targetSetores, setTargetSetores] = useState<string[]>([]);
  const [conditions, setConditions] = useState<ActionCondition[]>([]);
  const [effects, setEffects] = useState<ActionEffectConfig[]>([createDefaultEffect()]);

  useEffect(() => {
    if (!open) return;
    if (editingRule) {
      setName(editingRule.name);
      setDescription(editingRule.description || '');
      setTrigger(editingRule.trigger);
      setTriggerStage(editingRule.triggerStage || 'pronto');
      setDelaySeconds(editingRule.delaySeconds ?? 6);
      setTargetSetores(editingRule.targetSetores ? [...editingRule.targetSetores] : []);
      setConditions(editingRule.conditions.map((c) => ({ ...c })));
      setEffects(
        editingRule.effects.length > 0
          ? editingRule.effects.map((e) => ({ ...e }))
          : [createDefaultEffect()]
      );
    } else {
      setName('');
      setDescription('');
      setTrigger('order_created');
      setTriggerStage('pronto');
      setDelaySeconds(6);
      setTargetSetores([]);
      setConditions([]);
      setEffects([createDefaultEffect()]);
    }
  }, [open, editingRule]);

  const toggleSetor = (setorValue: string) => {
    setTargetSetores((prev) =>
      prev.includes(setorValue) ? prev.filter((s) => s !== setorValue) : [...prev, setorValue]
    );
  };

  const addCondition = () => {
    setConditions((prev) => [
      ...prev,
      {
        id: `cond-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        field: 'forma_envio',
        operator: 'contains',
        value: '',
      },
    ]);
  };

  const updateCondition = (id: string, patch: Partial<ActionCondition>) => {
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCondition = (id: string) => {
    setConditions((prev) => prev.filter((c) => c.id !== id));
  };

  const addEffect = () => {
    setEffects((prev) => [...prev, createDefaultEffect()]);
  };

  const updateEffect = (id: string, patch: Partial<ActionEffectConfig>) => {
    setEffects((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeEffect = (id: string) => {
    setEffects((prev) => (prev.length > 1 ? prev.filter((e) => e.id !== id) : prev));
  };

  const handleSubmit = () => {
    if (!name.trim()) return;
    onSave(
      {
        name: name.trim(),
        description: description.trim(),
        enabled: editingRule ? editingRule.enabled : true,
        trigger,
        triggerStage: trigger === 'stage_changed' ? triggerStage : undefined,
        delaySeconds: Math.max(0, Number(delaySeconds) || 0),
        targetSetores,
        conditions: conditions.filter((c) => c.value.trim() !== ''),
        effects,
      },
      editingRule ? editingRule.id : null
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingRule ? 'Editar Regra de Automação' : 'Nova Regra de Automação'}
          </DialogTitle>
          <DialogDescription>
            Configure o gatilho, setores destino, condições e ações. Regras salvas são sincronizadas automaticamente com todos os PCs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Identificação */}
          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="action-name">Nome da Regra *</Label>
              <Input
                id="action-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Financeiro Liberado → Avisar Impressão"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="action-desc">Descrição</Label>
              <Input
                id="action-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explique brevemente o objetivo desta automação"
              />
            </div>
          </div>

          {/* Gatilho e Delay */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg border bg-muted/20">
            <div className="space-y-1.5">
              <Label>QUANDO (Gatilho)</Label>
              <Select value={trigger} onValueChange={(v) => setTrigger(v as ActionTriggerType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {trigger === 'stage_changed' && (
              <div className="space-y-1.5">
                <Label>Etapa Específica</Label>
                <Select
                  value={triggerStage}
                  onValueChange={(v) => setTriggerStage(v as ProductionStageKey | 'any')}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(STAGE_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="action-delay">Delay antes do alerta (s)</Label>
              <Input
                id="action-delay"
                type="number"
                min={0}
                max={120}
                value={delaySeconds}
                onChange={(e) => setDelaySeconds(Number(e.target.value))}
              />
            </div>
          </div>

          {/* Setores Destino */}
          <div className="space-y-2 p-3 rounded-lg border bg-muted/20">
            <div className="flex items-center justify-between">
              <Label className="inline-flex items-center gap-1.5">
                <Users className="h-4 w-4 text-amber-500" />
                Setores Destino (Notificações e Impressão)
              </Label>
              {targetSetores.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 text-xs"
                  onClick={() => setTargetSetores([])}
                >
                  Limpar (Todos)
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {targetSetores.length === 0
                ? 'Nenhum setor selecionado — efeitos visuais serão exibidos para todos os setores.'
                : 'Apenas terminais logados nos setores selecionados receberão os avisos/impressão.'}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {ACTION_SETORES.map((setor) => {
                const selected = targetSetores.includes(setor.value);
                return (
                  <button
                    key={setor.value}
                    type="button"
                    onClick={() => toggleSetor(setor.value)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                      selected
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-background text-muted-foreground border-border hover:border-amber-400'
                    }`}
                  >
                    {setor.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Condições */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>SE (Condições opcionais — todas devem ser verdadeiras)</Label>
              <Button type="button" size="sm" variant="outline" onClick={addCondition}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Adicionar Condição
              </Button>
            </div>

            {conditions.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                Sem condições extras — dispara para qualquer pedido neste gatilho.
              </p>
            ) : (
              <div className="space-y-2">
                {conditions.map((cond) => (
                  <div key={cond.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-4">
                      <Select
                        value={cond.field}
                        onValueChange={(v) =>
                          updateCondition(cond.id, { field: v as ActionConditionField })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(FIELD_LABELS).map(([k, label]) => (
                            <SelectItem key={k} value={k}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-3">
                      <Select
                        value={cond.operator}
                        onValueChange={(v) =>
                          updateCondition(cond.id, { operator: v as ActionConditionOperator })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(OPERATOR_LABELS).map(([k, label]) => (
                            <SelectItem key={k} value={k}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-4">
                      <Input
                        value={cond.value}
                        onChange={(e) => updateCondition(cond.id, { value: e.target.value })}
                        placeholder={
                          cond.field === 'entrega_mesmo_dia' ? 'true ou false' : 'Valor...'
                        }
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => removeCondition(cond.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Efeitos */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>ENTÃO (Ações a executar)</Label>
              <Button type="button" size="sm" variant="outline" onClick={addEffect}>
                <Plus className="h-3.5 w-3.5 mr-1" />
                Adicionar Ação
              </Button>
            </div>

            <div className="space-y-3">
              {effects.map((eff) => (
                <div key={eff.id} className="p-3 rounded-lg border space-y-3 bg-card">
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <Select
                        value={eff.type}
                        onValueChange={(v) =>
                          updateEffect(eff.id, { type: v as ActionEffectType })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(EFFECT_LABELS).map(([k, label]) => (
                            <SelectItem key={k} value={k}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {effects.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => removeEffect(eff.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>

                  {(eff.type === 'notify_bell' || eff.type === 'prompt_print_ficha') && (
                    <div className="space-y-2">
                      <Input
                        value={eff.notificationTitle || ''}
                        onChange={(e) =>
                          updateEffect(eff.id, { notificationTitle: e.target.value })
                        }
                        placeholder="Título da notificação (ex: Pedido #{numero})"
                      />
                      <Textarea
                        rows={2}
                        value={eff.notificationMessage || ''}
                        onChange={(e) =>
                          updateEffect(eff.id, { notificationMessage: e.target.value })
                        }
                        placeholder="Mensagem (suporta variáveis abaixo)"
                      />
                      <div className="flex flex-wrap gap-1">
                        {TEMPLATE_VARIABLES.map((variable) => (
                          <Badge
                            key={variable}
                            variant="secondary"
                            className="cursor-pointer text-[11px] hover:bg-amber-500/20"
                            onClick={() =>
                              updateEffect(eff.id, {
                                notificationMessage: `${eff.notificationMessage || ''} ${variable}`.trim(),
                              })
                            }
                          >
                            + {variable}
                          </Badge>
                        ))}
                      </div>
                      {eff.type === 'prompt_print_ficha' && (
                        <div className="flex items-center justify-between pt-1">
                          <Label className="text-xs">
                            Abrir modal de impressão automaticamente (sem precisar clicar no toast)
                          </Label>
                          <Switch
                            checked={Boolean(eff.autoOpenPrintModal)}
                            onCheckedChange={(v) =>
                              updateEffect(eff.id, { autoOpenPrintModal: v })
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {(eff.type === 'check_stock' || eff.type === 'deduct_stock') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Estoque mínimo para alerta (metros)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={eff.stockMinThreshold ?? 20}
                          onChange={(e) =>
                            updateEffect(eff.id, {
                              stockMinThreshold: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Material específico (vazio = todos)</Label>
                        <Input
                          value={eff.targetMaterialName || ''}
                          onChange={(e) =>
                            updateEffect(eff.id, { targetMaterialName: e.target.value })
                          }
                          placeholder="Ex: Oxford, Helanca..."
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center justify-between">
                        <Label className="text-xs">
                          Notificar apenas quando o estoque ficar abaixo do mínimo
                        </Label>
                        <Switch
                          checked={Boolean(eff.notifyOnlyOnLowStock)}
                          onCheckedChange={(v) =>
                            updateEffect(eff.id, { notifyOnlyOnLowStock: v })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {eff.type === 'webhook' && (
                    <div className="space-y-1">
                      <Label className="text-xs">URL de destino (HTTP POST executado pelo servidor)</Label>
                      <Input
                        value={eff.webhookUrl || ''}
                        onChange={(e) => updateEffect(eff.id, { webhookUrl: e.target.value })}
                        placeholder="https://seu-servico.com/webhook"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!name.trim()}>
            {editingRule ? 'Salvar Alterações' : 'Criar Regra'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

