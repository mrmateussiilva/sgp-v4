import { useEffect, useState } from 'react';
import { Package, Palette, Users, Truck, CreditCard, Settings, FileText, Monitor, Zap, Database, Repeat, ShieldCheck, Receipt, Loader2, Activity } from 'lucide-react';
import { reposicoesApi } from '@/api/endpoints/reposicoes';
import { auditApi } from '@/api/endpoints/audit';
import { resourcesApi } from '@/api/endpoints/resources';
import { api } from '@/services/api';
import { useToast } from '@/hooks/use-toast';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import type { MaterialStockSummary } from '@/api/types';
import { AdminStatusBanner } from '@/components/admin/AdminStatusBanner';
import { AdminModuleSection } from '@/components/admin/AdminModuleSection';
import { AdminModule } from '@/components/admin/AdminModuleCard';

const NF_SETORES_OPTIONS = [
  { value: 'admin', label: 'Administração' },
  { value: 'financeiro', label: 'Financeiro' },
  { value: 'vendas', label: 'Vendas' },
  { value: 'conferencia', label: 'Conferência' },
  { value: 'expedicao', label: 'Expedição' },
  { value: 'impressao', label: 'Impressão' },
  { value: 'costura', label: 'Costura' },
  { value: 'designer', label: 'Designer' },
  { value: 'geral', label: 'Geral' },
] as const;

export default function Admin() {
  const { toast } = useToast();
  const [reposicoes, setReposicoes] = useState<{ abertas: number; atrasadas: number } | null>(null);
  const [auditFailures, setAuditFailures] = useState<number | null>(null);
  const [materialSummary, setMaterialSummary] = useState<MaterialStockSummary | null>(null);
  const [nfAllowedSetores, setNfAllowedSetores] = useState<string[]>(['admin', 'financeiro']);
  const [nfPermLoading, setNfPermLoading] = useState(false);
  const [nfPermSaving, setNfPermSaving] = useState(false);

  useEffect(() => {
    let active = true;
    reposicoesApi
      .getPainel({ limit: 1 })
      .then((res) => {
        if (active) setReposicoes({ abertas: res.counts.abertas ?? 0, atrasadas: res.counts.atrasadas ?? 0 });
      })
      .catch(() => {});
    auditApi
      .listAuditLogs({ success: false, limit: 20 })
      .then((rows) => {
        if (active) setAuditFailures(rows.length);
      })
      .catch(() => {});
    if (typeof resourcesApi?.getMaterialStockSummary === 'function') {
      resourcesApi
        .getMaterialStockSummary()
        .then((summary) => {
          if (active) setMaterialSummary(summary);
        })
        .catch(() => {});
    }
    if (typeof api?.getOmieNfPermissoes === 'function') {
      setNfPermLoading(true);
      api
        .getOmieNfPermissoes()
        .then((res) => {
          if (active && Array.isArray(res?.allowed_setores)) {
            setNfAllowedSetores(res.allowed_setores);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setNfPermLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleToggleNfSetor = (setor: string, checked: boolean) => {
    setNfAllowedSetores((prev) => {
      if (checked) {
        return prev.includes(setor) ? prev : [...prev, setor];
      }
      return prev.filter((s) => s !== setor);
    });
  };

  const handleSaveNfPermissoes = async () => {
    if (nfPermSaving) return;
    setNfPermSaving(true);
    try {
      const res = await api.updateOmieNfPermissoes(nfAllowedSetores);
      setNfAllowedSetores(res.allowed_setores);
      toast({
        title: 'Permissões de NF-e atualizadas',
        description: 'Os setores autorizados a emitir notas fiscais foram salvos.',
      });
    } catch {
      toast({
        title: 'Erro ao salvar permissões',
        description: 'Não foi possível atualizar os setores autorizados.',
        variant: 'destructive',
      });
    } finally {
      setNfPermSaving(false);
    }
  };

  const materiaisAlertCount = (materialSummary?.zerados ?? 0) + (materialSummary?.abaixo_minimo ?? 0);
  const materiaisStats = !materialSummary
    ? 'Gerenciar'
    : materiaisAlertCount > 0
      ? [
          materialSummary.zerados > 0 ? `${materialSummary.zerados} zerado${materialSummary.zerados > 1 ? 's' : ''}` : null,
          materialSummary.abaixo_minimo > 0 ? `${materialSummary.abaixo_minimo} baixo${materialSummary.abaixo_minimo > 1 ? 's' : ''}` : null,
        ]
          .filter(Boolean)
          .join(' • ')
      : `${materialSummary.ativos} ativos`;

  const auditStats =
    auditFailures === null
      ? 'Acessos e ações'
      : auditFailures > 0
        ? `${auditFailures}${auditFailures >= 20 ? '+' : ''} alerta${auditFailures > 1 ? 's' : ''}`
        : 'Sem alertas';

  const reposicoesStats = !reposicoes
    ? 'Acompanhar'
    : reposicoes.atrasadas > 0
      ? `${reposicoes.abertas} abertas (${reposicoes.atrasadas} atrasadas)`
      : `${reposicoes.abertas} abertas`;

  const productionModules: AdminModule[] = [
    {
      title: 'Materiais',
      icon: Package,
      path: '/dashboard/admin/materiais',
      color: 'text-blue-600',
      stats: materiaisStats,
      status: materiaisAlertCount > 0 ? 'attention' : 'ok',
    },
    {
      title: 'Tipos de Produção',
      icon: Package,
      path: '/dashboard/admin/tipos-producao',
      color: 'text-amber-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
    {
      title: 'Máquinas',
      icon: Monitor,
      path: '/dashboard/admin/maquinas',
      color: 'text-indigo-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
    {
      title: 'Reposições',
      icon: Repeat,
      path: '/dashboard/admin/reposicoes',
      color: 'text-rose-600',
      stats: reposicoesStats,
      status: reposicoes && reposicoes.atrasadas > 0 ? 'attention' : 'ok',
    },
  ];

  const peopleModules: AdminModule[] = [
    {
      title: 'Designers',
      icon: Palette,
      path: '/dashboard/admin/designers',
      color: 'text-purple-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
    {
      title: 'Vendedores',
      icon: Users,
      path: '/dashboard/admin/vendedores',
      color: 'text-green-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
    {
      title: 'Usuários',
      icon: Settings,
      path: '/dashboard/admin/usuarios',
      color: 'text-slate-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
  ];

  const financeLogisticsModules: AdminModule[] = [
    {
      title: 'Formas de Envio',
      icon: Truck,
      path: '/dashboard/admin/formas-envio',
      color: 'text-orange-600',
      stats: 'Gerenciar',
      status: 'attention',
    },
    {
      title: 'Formas de Pagamento',
      icon: CreditCard,
      path: '/dashboard/admin/formas-pagamento',
      color: 'text-emerald-600',
      stats: 'Gerenciar',
      status: 'ok',
    },
  ];

  const systemModules: AdminModule[] = [
    {
      title: 'Actions (Beta)',
      icon: Zap,
      path: '/dashboard/actions',
      color: 'text-amber-500',
      stats: 'Gatilhos ativos',
      status: 'ok',
    },
    {
      title: 'Modelos de Relatórios',
      icon: FileText,
      path: '/dashboard/admin/template-relatorios',
      color: 'text-teal-600',
      stats: 'padrão',
      status: 'ok',
    },
    {
      title: 'Backups do Banco',
      icon: Database,
      path: '/dashboard/admin/backups',
      color: 'text-emerald-600',
      stats: 'Automático',
      status: 'ok',
    },
    {
      title: 'Trilha de Auditoria',
      icon: ShieldCheck,
      path: '/dashboard/admin/auditoria',
      color: 'text-indigo-600',
      stats: auditStats,
      status: auditFailures && auditFailures > 0 ? 'attention' : 'ok',
    },
    {
      title: 'Telemetria de Uso',
      icon: Activity,
      path: '/dashboard/admin/telemetria',
      color: 'text-cyan-600',
      stats: 'Telas e ações',
      status: 'ok',
    },
  ];


  return (
    <div className="p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold tracking-tight text-foreground uppercase">Configurações</h1>
      </div>

      <AdminStatusBanner />

      <div className="space-y-10">
        <AdminModuleSection title="Produção" modules={productionModules} />
        <div className="border-t border-muted/30" />
        <AdminModuleSection title="Financeiro & Logística" modules={financeLogisticsModules} />
        <div className="border-t border-muted/30" />
        <AdminModuleSection title="Usuários" modules={peopleModules} />
        <div className="border-t border-muted/30" />
        <AdminModuleSection title="Sistema" modules={systemModules} />
      </div>

      <Card className="border-slate-200 shadow-sm mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Receipt className="h-4 w-4 text-emerald-600" />
            Permissões de Emissão de Nota Fiscal (Omie)
          </CardTitle>
          <CardDescription>
            Escolha quais setores podem emitir/faturar NF-e pelos pedidos. Administradores sempre têm permissão.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {nfPermLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando permissões...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                {NF_SETORES_OPTIONS.map((opt) => {
                  const checked = nfAllowedSetores.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm font-medium cursor-pointer hover:bg-slate-50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(val) => handleToggleNfSetor(opt.value, val === true)}
                        aria-label={`Permitir emissão de NF-e para ${opt.label}`}
                      />
                      <span>{opt.label}</span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleSaveNfPermissoes()}
                  disabled={nfPermSaving}
                >
                  {nfPermSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Salvar Permissões NF-e
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

    </div>
  );
}






