import { useEffect, useState } from 'react';
import { Package, Palette, Users, Truck, CreditCard, Settings, FileText, Monitor, Zap, Database, Repeat, ShieldCheck } from 'lucide-react';
import { reposicoesApi } from '@/api/endpoints/reposicoes';
import { auditApi } from '@/api/endpoints/audit';
import { resourcesApi } from '@/api/endpoints/resources';
import type { MaterialStockSummary } from '@/api/types';
import { AdminStatusBanner } from '@/components/admin/AdminStatusBanner';
import { AdminModuleSection } from '@/components/admin/AdminModuleSection';
import { AdminModule } from '@/components/admin/AdminModuleCard';

export default function Admin() {
  const [reposicoes, setReposicoes] = useState<{ abertas: number; atrasadas: number } | null>(null);
  const [auditFailures, setAuditFailures] = useState<number | null>(null);
  const [materialSummary, setMaterialSummary] = useState<MaterialStockSummary | null>(null);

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
    return () => {
      active = false;
    };
  }, []);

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

    </div>
  );
}






