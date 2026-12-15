import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Circle } from 'lucide-react';
import { backupsApi, type ApiHealthResponse } from '@/api/endpoints/backups';

export function AdminStatusBanner() {
    const navigate = useNavigate();
    const [health, setHealth] = useState<ApiHealthResponse | null>(null);

    useEffect(() => {
        let active = true;
        backupsApi
            .getHealthStatus()
            .then((data) => {
                if (active) setHealth(data);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

    const dbOk = !health || health.checks?.database === 'ok';
    const backupStatus = health?.backup?.status ?? health?.checks?.backup;
    const backupOk = !backupStatus || backupStatus === 'ok' || backupStatus === 'not_applicable';
    const isHealthy = dbOk && backupOk;

    const rehearsalFailed = health?.backup?.last_rehearsal?.ok === false;
    const latestAge = health?.backup?.latest_backup?.age_hours;
    const backupText = !health
        ? 'verificando...'
        : backupStatus === 'ok' && typeof latestAge === 'number'
            ? latestAge < 1
                ? `backup há ${Math.max(1, Math.round(latestAge * 60))} min`
                : `backup há ${latestAge.toFixed(1)} h`
            : backupStatus === 'warning'
                ? rehearsalFailed
                    ? 'último teste de restauração FALHOU'
                    : !health.backup?.latest_backup
                        ? 'nenhum backup encontrado'
                        : typeof latestAge === 'number'
                            ? `backup desatualizado (há ${latestAge.toFixed(1)} h, limite ${health.backup?.stale_hours ?? 24} h)`
                            : 'backup desatualizado ou pendente'
                : `API v${health.version}`;

    return (
        <div className="flex items-center gap-2 py-1 text-xs border-b border-border/50 mb-6 font-medium">
            <span className="text-muted-foreground uppercase tracking-widest text-[10px] font-bold">Status:</span>
            <div className="flex items-center gap-1.5">
                <Circle className={`h-2 w-2 fill-current ${isHealthy ? 'text-emerald-500' : 'text-amber-500'}`} />
                <span className="text-foreground">
                    {!dbOk ? 'Banco instável' : isHealthy ? 'Sincronizado' : 'Atenção'}
                </span>
            </div>
            <span className="text-muted-foreground">• {backupText}</span>
            <button
                type="button"
                onClick={() => navigate('/dashboard/admin/backups')}
                className="ml-auto text-primary hover:underline font-semibold"
            >
                Gerenciar backups
            </button>
        </div>
    );
}


