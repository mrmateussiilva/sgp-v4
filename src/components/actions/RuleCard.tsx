import {
  ArrowRight,
  Bell,
  Clock,
  Copy,
  Edit3,
  Flame,
  Globe,
  PackageSearch,
  Play,
  Printer,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { ActionEffectType, AutomationRule } from '@/types/actions';
import {
  EFFECT_LABELS,
  FIELD_LABELS,
  getSetorLabel,
  OPERATOR_LABELS,
  STAGE_LABELS,
  TRIGGER_LABELS,
} from './constants';

interface RuleCardProps {
  rule: AutomationRule;
  isTesting: boolean;
  onToggle: (id: string) => void;
  onTest: (rule: AutomationRule) => void;
  onDuplicate: (rule: AutomationRule) => void;
  onEdit: (rule: AutomationRule) => void;
  onDelete: (rule: AutomationRule) => void;
}

function getEffectIcon(type: ActionEffectType) {
  switch (type) {
    case 'notify_bell':
      return <Bell className="h-3.5 w-3.5 text-blue-500" />;
    case 'check_stock':
    case 'deduct_stock':
      return <PackageSearch className="h-3.5 w-3.5 text-emerald-500" />;
    case 'set_priority_high':
      return <Flame className="h-3.5 w-3.5 text-red-500" />;
    case 'prompt_print_ficha':
      return <Printer className="h-3.5 w-3.5 text-purple-500" />;
    case 'webhook':
      return <Globe className="h-3.5 w-3.5 text-indigo-500" />;
  }
}

export function RuleCard({
  rule,
  isTesting,
  onToggle,
  onTest,
  onDuplicate,
  onEdit,
  onDelete,
}: RuleCardProps) {
  const targetSetores = rule.targetSetores || [];

  return (
    <Card
      className={`transition-all ${
        rule.enabled
          ? 'border-border hover:border-amber-400/60 shadow-sm'
          : 'opacity-70 border-dashed bg-muted/20'
      }`}
    >
      <CardContent className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Zap
                className={`h-4 w-4 shrink-0 ${
                  rule.enabled ? 'text-amber-500' : 'text-muted-foreground'
                }`}
              />
              <h3 className="font-semibold text-base leading-tight">{rule.name}</h3>
              <Badge variant={rule.enabled ? 'default' : 'secondary'} className="text-[11px]">
                {rule.enabled ? 'Ativa' : 'Pausada'}
              </Badge>
              {rule.executionCount > 0 && (
                <Badge variant="outline" className="text-[11px]">
                  {rule.executionCount}x executada
                </Badge>
              )}
            </div>
            {rule.description && (
              <p className="text-sm text-muted-foreground">{rule.description}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Switch
              checked={rule.enabled}
              onCheckedChange={() => onToggle(rule.id)}
              aria-label={`Alternar regra ${rule.name}`}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => onTest(rule)}
              disabled={isTesting}
              title="Simular esta regra agora"
            >
              <Play className="h-3.5 w-3.5 mr-1" />
              {isTesting ? 'Testando...' : 'Testar'}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onDuplicate(rule)}
              title="Duplicar regra"
            >
              <Copy className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onEdit(rule)}
              title="Editar regra"
            >
              <Edit3 className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => onDelete(rule)}
              title="Excluir regra"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Resumo visual: QUANDO -> SE -> ENTÃO -> SETORES */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t text-xs">
          <Badge variant="secondary" className="gap-1 font-normal">
            <span className="font-semibold">QUANDO:</span>
            {TRIGGER_LABELS[rule.trigger]}
            {rule.trigger === 'stage_changed' &&
              ` (${STAGE_LABELS[rule.triggerStage || 'any']})`}
          </Badge>

          {rule.conditions.length > 0 && (
            <>
              <ArrowRight className="h-3 w-3 text-muted-foreground" />
              {rule.conditions.map((cond) => (
                <Badge key={cond.id} variant="outline" className="font-normal">
                  {FIELD_LABELS[cond.field]} {OPERATOR_LABELS[cond.operator]}{' '}
                  <span className="font-semibold ml-1">{cond.value}</span>
                </Badge>
              ))}
            </>
          )}

          <ArrowRight className="h-3 w-3 text-muted-foreground" />
          {rule.effects.map((eff) => (
            <Badge key={eff.id} variant="outline" className="gap-1 font-normal">
              {getEffectIcon(eff.type)}
              {EFFECT_LABELS[eff.type]}
            </Badge>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            Delay: {rule.delaySeconds ?? 6}s
          </span>
          <span className="inline-flex items-center gap-1 flex-wrap">
            <Users className="h-3 w-3" />
            Destinatários:{' '}
            {targetSetores.length === 0 ? (
              <span className="font-medium text-foreground">Todos os setores</span>
            ) : (
              targetSetores.map((s) => (
                <Badge key={s} variant="secondary" className="text-[10px] py-0 px-1.5">
                  {getSetorLabel(s)}
                </Badge>
              ))
            )}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

