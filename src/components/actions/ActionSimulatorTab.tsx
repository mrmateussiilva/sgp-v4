import { useState } from 'react';
import { Play, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { evaluateOrderEvent } from '@/services/actionEngine';
import { OrderStatus, OrderWithItems } from '@/types';
import { ActionTriggerType, ProductionStageKey } from '@/types/actions';
import { useToast } from '@/hooks/use-toast';
import { STAGE_LABELS, TRIGGER_LABELS } from './constants';

export function ActionSimulatorTab() {
  const { toast } = useToast();
  const [simTrigger, setSimTrigger] = useState<ActionTriggerType>('order_created');
  const [simStage, setSimStage] = useState<ProductionStageKey>('pronto');
  const [simNumero, setSimNumero] = useState('9501');
  const [simCliente, setSimCliente] = useState('Visual Eventos & Festas');
  const [simFormaEnvio, setSimFormaEnvio] = useState('RETIRADA NO BALCÃO');
  const [simValorTotal, setSimValorTotal] = useState('1250');
  const [simTecido, setSimTecido] = useState('Malha Sublimática');
  const [simLargura, setSimLargura] = useState('4,00');
  const [simAltura, setSimAltura] = useState('2,50');
  const [simQuantidade, setSimQuantidade] = useState('3');
  const [simSameDay, setSimSameDay] = useState(true);
  const [running, setRunning] = useState(false);

  const handleRunSimulation = async () => {
    setRunning(true);
    try {
      const today = new Date().toISOString().split('T')[0];
      const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];
      const valorNum = Number(simValorTotal.replace(',', '.')) || 0;
      const qtyNum = Math.max(1, Number(simQuantidade) || 1);

      const mockOrder: OrderWithItems = {
        id: Number(simNumero) || 9501,
        numero: simNumero,
        customer_name: simCliente,
        cliente: simCliente,
        address: 'Uberlândia - MG',
        cidade_cliente: 'Uberlândia',
        estado_cliente: 'MG',
        telefone_cliente: '(34) 99999-0000',
        data_entrada: today,
        data_entrega: simSameDay ? today : tomorrow,
        total_value: valorNum,
        valor_total: valorNum,
        valor_frete: 0,
        status: OrderStatus.EmProcessamento,
        prioridade: 'NORMAL',
        forma_envio: simFormaEnvio,
        financeiro: simStage === 'financeiro',
        conferencia: simStage === 'conferencia',
        sublimacao: simStage === 'sublimacao',
        costura: simStage === 'costura',
        expedicao: simStage === 'expedicao',
        pronto: simStage === 'pronto',
        items: [
          {
            id: 1,
            order_id: Number(simNumero) || 9501,
            item_name: 'Item Simulado',
            tipo_producao: 'painel',
            largura: simLargura,
            altura: simAltura,
            quantity: qtyNum,
            quantidade_paineis: String(qtyNum),
            unit_price: valorNum / qtyNum,
            subtotal: valorNum,
            vendedor: 'Simulador',
            tecido: simTecido,
          },
        ],
      };

      const logs = await evaluateOrderEvent({
        trigger: simTrigger,
        order: mockOrder,
        changedStages: simTrigger === 'stage_changed' ? [simStage] : [],
        simulated: true,
        respectDelay: false,
      });

      toast({
        title: logs.length > 0 ? `${logs.length} regra(s) disparada(s)` : 'Nenhuma regra acionada',
        description:
          logs.length > 0
            ? 'Confira os detalhes na aba Histórico de Execuções.'
            : 'Nenhuma regra ativa correspondeu ao cenário simulado.',
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Sparkles className="h-5 w-5 text-amber-500" />
          Simulador Interativo de Eventos
        </CardTitle>
        <CardDescription>
          Teste suas regras ativas com um pedido fictício sem alterar o banco de dados nem enviar webhooks reais.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label>Evento Simulado</Label>
            <Select
              value={simTrigger}
              onValueChange={(v) => setSimTrigger(v as ActionTriggerType)}
            >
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

          {simTrigger === 'stage_changed' && (
            <div className="space-y-1.5">
              <Label>Etapa Marcada</Label>
              <Select
                value={simStage}
                onValueChange={(v) => setSimStage(v as ProductionStageKey)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(STAGE_LABELS)
                    .filter(([k]) => k !== 'any')
                    .map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Número do Pedido</Label>
            <Input value={simNumero} onChange={(e) => setSimNumero(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label>Cliente</Label>
            <Input value={simCliente} onChange={(e) => setSimCliente(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label>Forma de Envio</Label>
            <Input value={simFormaEnvio} onChange={(e) => setSimFormaEnvio(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label>Valor Total (R$)</Label>
            <Input value={simValorTotal} onChange={(e) => setSimValorTotal(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label>Tecido / Material</Label>
            <Input value={simTecido} onChange={(e) => setSimTecido(e.target.value)} />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Largura</Label>
              <Input value={simLargura} onChange={(e) => setSimLargura(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Altura</Label>
              <Input value={simAltura} onChange={(e) => setSimAltura(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Qtd</Label>
              <Input value={simQuantidade} onChange={(e) => setSimQuantidade(e.target.value)} />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border px-3 py-2">
            <Label className="text-sm">Entrega no mesmo dia</Label>
            <Switch checked={simSameDay} onCheckedChange={setSimSameDay} />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button onClick={handleRunSimulation} disabled={running}>
            <Play className="h-4 w-4 mr-2" />
            {running ? 'Simulando...' : 'Executar Simulação'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
