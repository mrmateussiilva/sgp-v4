import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { MaterialSalesData } from '@/services/dashboardService';
import {
  DollarSign,
  Layers,
  Award,
  Package,
  PieChart,
  Download,
} from 'lucide-react';

interface MaterialSalesChartProps {
  data: MaterialSalesData[];
  loading: boolean;
}

const PALETTE = [
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#f97316',
  '#14b8a6',
  '#6366f1',
  '#64748b',
];

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);

const formatCurrencyCompact = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    notation: 'compact',
    compactDisplay: 'short',
    style: 'currency',
    currency: 'BRL',
  }).format(value);

interface TooltipPayloadEntry {
  payload: MaterialSalesData;
  color?: string;
}

const CustomMaterialTooltip: React.FC<{ active?: boolean; payload?: TooltipPayloadEntry[] }> = ({
  active,
  payload,
}) => {
  if (!active || !payload || !payload.length) return null;
  const item = payload[0].payload;
  const color = payload[0].color || '#3b82f6';
  const precoMedio = item.quantidade > 0 ? item.totalVendido / item.quantidade : 0;

  return (
    <div className="bg-white/95 backdrop-blur-sm p-3.5 border border-slate-200/80 shadow-xl rounded-xl outline-none min-w-[220px] text-xs space-y-2">
      <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
        <span className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm" style={{ backgroundColor: color }} />
        <span className="font-bold text-slate-800 text-sm">{item.label}</span>
      </div>
      <div className="space-y-1.5 text-slate-600">
        <div className="flex justify-between items-center">
          <span className="text-slate-500">Vendido (R$):</span>
          <span className="font-bold text-slate-900">{formatCurrency(item.totalVendido)}</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-slate-500">Participação:</span>
          <span className="font-bold text-blue-600">{item.percentual.toFixed(1)}%</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-slate-500">Área Total:</span>
          <span className="font-bold text-slate-800">{item.metroQuadrado.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-slate-500">Qtd. Peças:</span>
          <span className="font-bold text-slate-800">{item.quantidade.toLocaleString('pt-BR')} un</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-slate-500">Pedidos:</span>
          <span className="font-bold text-slate-800">{item.nPedidos}</span>
        </div>
        <div className="flex justify-between items-center border-t border-slate-100 pt-1.5">
          <span className="text-slate-500">Preço Médio / Un:</span>
          <span className="font-bold text-emerald-600">{formatCurrency(precoMedio)}</span>
        </div>
      </div>
    </div>
  );
};

export function MaterialSalesChart({ data, loading }: MaterialSalesChartProps) {
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="border-slate-200">
              <CardHeader className="pb-2">
                <Skeleton className="h-4 w-28" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-36 mb-2" />
                <Skeleton className="h-3 w-20" />
              </CardContent>
            </Card>
          ))}
        </div>
        <Card className="border-slate-200">
          <CardContent className="h-[340px] pt-6">
            <Skeleton className="h-full w-full rounded-lg" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <Card className="border-slate-200 border-dashed shadow-sm">
        <CardContent className="flex flex-col items-center justify-center h-72 text-center p-6 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-500 flex items-center justify-center shadow-inner">
            <PieChart className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <p className="font-bold text-slate-800 text-base">Nenhuma venda por material encontrada</p>
            <p className="text-xs text-slate-500 max-w-sm">
              Não encontramos itens vendidos para o período e filtro selecionados.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const totalFaturado = data.reduce((sum, item) => sum + item.totalVendido, 0);
  const totalPecas = data.reduce((sum, item) => sum + item.quantidade, 0);
  const totalM2 = data.reduce((sum, item) => sum + item.metroQuadrado, 0);
  const lider = data[0] || null;
  const chartHeight = Math.max(300, Math.min(data.length, 15) * 44);

  const handleExportCsv = () => {
    const headers = ['Material', 'Vendido (R$)', 'Participação (%)', 'Área (m²)', 'Qtd Peças', 'Nº Pedidos', 'Preço Médio (R$)'];
    const rows = data.map((item) => {
      const precoMedio = item.quantidade > 0 ? item.totalVendido / item.quantidade : 0;
      return [
        `"${item.label.replace(/"/g, '""')}"`,
        item.totalVendido.toFixed(2).replace('.', ','),
        item.percentual.toFixed(1).replace('.', ','),
        item.metroQuadrado.toFixed(2).replace('.', ','),
        item.quantidade.toString(),
        item.nPedidos.toString(),
        precoMedio.toFixed(2).replace('.', ','),
      ];
    });
    const totalRow = [
      '"TOTAL GERAL"',
      totalFaturado.toFixed(2).replace('.', ','),
      '100,0',
      totalM2.toFixed(2).replace('.', ','),
      totalPecas.toString(),
      '-',
      (totalPecas > 0 ? totalFaturado / totalPecas : 0).toFixed(2).replace('.', ','),
    ];
    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';')), totalRow.join(';')].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `vendas-por-material-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 shadow-sm border-l-4 border-l-blue-500">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Vendido por Materiais
            </span>
            <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
              <DollarSign className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="pt-1">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {formatCurrency(totalFaturado)}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">
              Soma dos itens no período
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm border-l-4 border-l-emerald-500">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Área / Volume Vendido
            </span>
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
              <Layers className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="pt-1">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {totalM2.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} <span className="text-base font-semibold text-slate-500">m²</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">
              {totalPecas.toLocaleString('pt-BR')} peças no total
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm border-l-4 border-l-purple-500">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Materiais Diferentes
            </span>
            <div className="p-2 bg-purple-50 text-purple-600 rounded-lg">
              <Package className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="pt-1">
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              {data.length} <span className="text-base font-semibold text-slate-500">materiais</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1 font-medium">
              Com vendas registradas
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm border-l-4 border-l-amber-500">
          <CardHeader className="pb-1 flex flex-row items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Material Líder
            </span>
            <div className="p-2 bg-amber-50 text-amber-600 rounded-lg">
              <Award className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="pt-1">
            <div className="text-lg font-black text-slate-900 truncate">
              {lider ? lider.label : '-'}
            </div>
            <p className="text-[11px] text-amber-700 font-bold mt-1">
              {lider ? `${lider.percentual.toFixed(1)}% do total (${formatCurrency(lider.totalVendido)})` : '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-slate-200 shadow-sm overflow-hidden rounded-xl">
        <CardHeader className="bg-slate-50/50 border-b border-slate-100 flex flex-row items-center justify-between py-3.5 px-6">
          <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Faturamento por Material (Top 15)
          </CardTitle>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            className="h-8 text-xs font-semibold gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar CSV
          </Button>
        </CardHeader>
        <CardContent className="pt-6">
          <div style={{ height: `${chartHeight}px` }} className="w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.slice(0, 15)}
                layout="vertical"
                margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis
                  type="number"
                  tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={130}
                  tick={{ fontSize: 12, fontWeight: 600, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<CustomMaterialTooltip />} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="totalVendido" radius={[0, 6, 6, 0]} barSize={26}>
                  {data.slice(0, 15).map((entry, idx) => (
                    <Cell key={entry.material} fill={PALETTE[idx % PALETTE.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card className="border-slate-200 shadow-sm overflow-hidden rounded-xl">
        <CardHeader className="bg-slate-50/50 border-b border-slate-100 py-3.5 px-6">
          <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Detalhamento de Vendas por Material
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50/80 border-b border-slate-100">
                <TableHead className="font-bold text-slate-700">Material</TableHead>
                <TableHead className="text-right font-bold text-slate-700">Vendido (R$)</TableHead>
                <TableHead className="text-right font-bold text-slate-700">Participação</TableHead>
                <TableHead className="text-right font-bold text-slate-700">Área (m²)</TableHead>
                <TableHead className="text-right font-bold text-slate-700">Qtd. Peças</TableHead>
                <TableHead className="text-right font-bold text-slate-700">Pedidos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((item, idx) => (
                <TableRow key={item.material} className="hover:bg-slate-50/50">
                  <TableCell className="font-bold text-slate-800 flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                    />
                    {item.label}
                  </TableCell>
                  <TableCell className="text-right font-bold text-slate-900">
                    {formatCurrency(item.totalVendido)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Badge variant="secondary" className="font-bold text-[11px]">
                      {item.percentual.toFixed(1)}%
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right text-slate-600 font-medium">
                    {item.metroQuadrado.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²
                  </TableCell>
                  <TableCell className="text-right text-slate-600 font-medium">
                    {item.quantidade.toLocaleString('pt-BR')}
                  </TableCell>
                  <TableCell className="text-right text-slate-600 font-medium">
                    {item.nPedidos}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="bg-slate-50 font-black">
                <TableCell>TOTAL GERAL</TableCell>
                <TableCell className="text-right">{formatCurrency(totalFaturado)}</TableCell>
                <TableCell className="text-right">100,0%</TableCell>
                <TableCell className="text-right">
                  {totalM2.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²
                </TableCell>
                <TableCell className="text-right">{totalPecas.toLocaleString('pt-BR')}</TableCell>
                <TableCell className="text-right">-</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

