import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Edit, Trash2, Package, ArrowLeft, AlertTriangle, ArrowUpDown, Link2, CheckCircle2, XCircle, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { getMateriais, createMaterial, updateMaterial, deleteMaterial } from '../../services/api';
import { resourcesApi } from '@/api/endpoints/resources';
import { useAuthStore } from '../../store/authStore';

interface Material {
  id: number;
  nome: string;
  tipo: string;
  valor_metro: number | string;
  estoque_metros: number | string;
  estoque_minimo?: number | string;
  sge_produto_id?: number | null;
  ativo: boolean;
  observacao?: string;
}

type StockFilter = 'all' | 'low' | 'zero' | 'sge_linked' | 'sge_unlinked';

interface SgeStatusInfo {
  enabled: boolean;
  token_configured: boolean;
  base_url: string;
  materiais_vinculados: number;
  materiais_ativos: number;
}

interface GestaoMateriaisProps {
  embedded?: boolean;
}

const parseDecimalInput = (raw: string): number => {
  const normalized = raw.trim().replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const TIPOS_MATERIAL = ['TECIDO', 'LONA', 'TOTEM', 'PAPEL', 'ADESIVO', 'FILAMENTO'];

export default function GestaoMateriais({ embedded = false }: GestaoMateriaisProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [materiais, setMateriais] = useState<Material[]>([]);
  const [sgeStatus, setSgeStatus] = useState<SgeStatusInfo | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [isLoading, setIsLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [materialToDelete, setMaterialToDelete] = useState<Material | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Material | null>(null);
  const [adjustMode, setAdjustMode] = useState<'delta' | 'set'>('delta');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustMotivo, setAdjustMotivo] = useState('');
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [sgeLinkTarget, setSgeLinkTarget] = useState<Material | null>(null);
  const [sgeLinkValue, setSgeLinkValue] = useState('');
  const [isLinkingSge, setIsLinkingSge] = useState(false);
  const [sgeProdutos, setSgeProdutos] = useState<Array<{ id: number; nome: string; unidade?: string; saldo?: string | number }>>([]);
  const [isLoadingSgeProdutos, setIsLoadingSgeProdutos] = useState(false);
  const [sgeProdutosError, setSgeProdutosError] = useState<string | null>(null);
  const [isImportingSge, setIsImportingSge] = useState(false);
  const sessionToken = useAuthStore((state) => state.sessionToken);

  const [form, setForm] = useState({
    id: 0,
    nome: '',
    tipo: 'TECIDO',
    valor_metro: '0.00',
    estoque_metros: '0.00',
    estoque_minimo: '0.00',
    sge_produto_id: '',
    ativo: true,
    observacao: '',
  });

  useEffect(() => {
    loadMateriais();
  }, []);

  const loadMateriais = async () => {
    setIsLoading(true);
    try {
      if (!sessionToken) {
        navigate('/login');
        return;
      }

      const [data, statusData] = await Promise.all([
        getMateriais(sessionToken),
        typeof resourcesApi.getSgeStatus === 'function'
          ? resourcesApi.getSgeStatus().catch(() => null)
          : Promise.resolve(null),
      ]);
      setMateriais(data);
      if (statusData) {
        setSgeStatus(statusData);
      }
    } catch (error) {
      toast({
        title: 'Erro',
        description: 'Não foi possível carregar os materiais.',
        variant: 'destructive',
      });

    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenModal = (material?: Material) => {
    if (material) {
      setIsEditing(true);
      setForm({
        id: material.id,
        nome: material.nome,
        tipo: material.tipo,
        valor_metro: material.valor_metro.toString().replace('.', ','),
        estoque_metros: material.estoque_metros.toString().replace('.', ','),
        estoque_minimo: Number(material.estoque_minimo ?? 0).toString().replace('.', ','),
        sge_produto_id: material.sge_produto_id ? String(material.sge_produto_id) : '',
        ativo: material.ativo,
        observacao: material.observacao || '',
      });
    } else {
      setIsEditing(false);
      setForm({
        id: 0,
        nome: '',
        tipo: 'TECIDO',
        valor_metro: '0,00',
        estoque_metros: '0,00',
        estoque_minimo: '0,00',
        sge_produto_id: '',
        ativo: true,
        observacao: '',
      });
    }
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setForm({
      id: 0,
      nome: '',
      tipo: 'TECIDO',
      valor_metro: '0,00',
      estoque_metros: '0,00',
      estoque_minimo: '0,00',
      sge_produto_id: '',
      ativo: true,
      observacao: '',
    });
  };

  const handleChange = (field: string, value: any) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async () => {
    if (!form.nome.trim()) {
      toast({
        title: 'Atenção',
        description: 'Nome do material é obrigatório.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    try {
      const valor_metro = parseDecimalInput(form.valor_metro);
      const estoque_metros = parseDecimalInput(form.estoque_metros);
      const estoque_minimo = Math.max(0, parseDecimalInput(form.estoque_minimo));
      const parsedSge = Number.parseInt(form.sge_produto_id.trim(), 10);
      const sge_produto_id = Number.isFinite(parsedSge) && parsedSge > 0 ? parsedSge : null;

      if (isEditing) {
        if (!sessionToken) {
          navigate('/login');
          return;
        }

        await updateMaterial(sessionToken, {
          id: form.id,
          nome: form.nome,
          tipo: form.tipo,
          valor_metro,
          estoque_metros,
          estoque_minimo,
          sge_produto_id,
          ativo: form.ativo,
          observacao: form.observacao || null,
        });
        toast({
          title: 'Sucesso',
          description: 'Material atualizado com sucesso!',
        });
      } else {
        if (!sessionToken) {
          navigate('/login');
          return;
        }

        await createMaterial(sessionToken, {
          nome: form.nome,
          tipo: form.tipo,
          valor_metro,
          estoque_metros,
          estoque_minimo,
          sge_produto_id,
          ativo: form.ativo,
          observacao: form.observacao || null,
        });
        toast({
          title: 'Sucesso',
          description: 'Material cadastrado com sucesso!',
        });
      }

      handleCloseModal();
      loadMateriais();
    } catch (error: any) {
      toast({
        title: 'Erro',
        description: error.toString(),
        variant: 'destructive',
      });

    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!materialToDelete) return;

    setIsLoading(true);
    try {
      if (!sessionToken) {
        navigate('/login');
        return;
      }

      await deleteMaterial(sessionToken, materialToDelete.id);
      toast({
        title: 'Sucesso',
        description: 'Material excluído com sucesso!',
      });
      setShowDeleteModal(false);
      setMaterialToDelete(null);
      loadMateriais();
    } catch (error: any) {
      toast({
        title: 'Erro',
        description: error.toString(),
        variant: 'destructive',
      });

    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenAdjust = (material: Material) => {
    setAdjustTarget(material);
    setAdjustMode('delta');
    setAdjustAmount('');
    setAdjustMotivo('');
  };

  const handleConfirmAdjust = async () => {
    if (!adjustTarget || isAdjusting) return;
    const numericAmount = parseDecimalInput(adjustAmount);
    if (!adjustAmount.trim() || !Number.isFinite(numericAmount)) {
      toast({
        title: 'Informe a quantidade',
        description: 'Digite um valor numérico válido em metros.',
        variant: 'destructive',
      });
      return;
    }

    setIsAdjusting(true);
    try {
      const payload =
        adjustMode === 'delta'
          ? { delta_metros: numericAmount, motivo: adjustMotivo.trim() || undefined }
          : { novo_estoque: numericAmount, motivo: adjustMotivo.trim() || undefined };
      const updated = await resourcesApi.adjustMaterialStock(adjustTarget.id, payload);
      toast({
        title: 'Estoque atualizado',
        description: `${updated.nome}: saldo atual de ${Number(updated.estoque_metros).toFixed(2).replace('.', ',')} m.`,
      });
      setAdjustTarget(null);
      await loadMateriais();
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao ajustar estoque',
        description: typeof detail === 'string' ? detail : 'Não foi possível atualizar o estoque.',
        variant: 'destructive',
      });
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleOpenSgeLink = (material: Material) => {
    setSgeLinkTarget(material);
    setSgeLinkValue(material.sge_produto_id ? String(material.sge_produto_id) : '');
    setSgeProdutosError(null);
    if (typeof resourcesApi.getSgeProdutos === 'function') {
      setIsLoadingSgeProdutos(true);
      resourcesApi
        .getSgeProdutos()
        .then((prods) => setSgeProdutos(prods))
        .catch((err: unknown) => {
          const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
          setSgeProdutosError(typeof detail === 'string' ? detail : 'Não foi possível listar produtos do SGE.');
        })
        .finally(() => setIsLoadingSgeProdutos(false));
    }
  };

  const handleImportSge = async () => {
    if (typeof resourcesApi.importarProdutosSge !== 'function') return;
    setIsImportingSge(true);
    try {
      const res = await resourcesApi.importarProdutosSge();
      toast({
        title: 'Importação do SGE concluída',
        description: `${res.criados} criados, ${res.atualizados} atualizados (${res.total_sge} produtos no SGE).`,
      });
      await loadMateriais();
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao importar do SGE',
        description: typeof detail === 'string' ? detail : 'Não foi possível consultar os produtos do SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsImportingSge(false);
    }
  };

  const handleSaveSgeLink = async (overrideValue?: string) => {
    if (!sgeLinkTarget || !sessionToken) return;
    const raw = (overrideValue ?? sgeLinkValue).trim();
    let parsedId: number | null = null;
    if (raw !== '') {
      const n = Number.parseInt(raw, 10);
      if (!Number.isFinite(n) || n <= 0) {
        toast({
          title: 'ID inválido',
          description: 'Informe um ID numérico positivo do produto no SGE (ex.: 17).',
          variant: 'destructive',
        });
        return;
      }
      parsedId = n;
    }

    setIsLinkingSge(true);
    try {
      await updateMaterial(sessionToken, {
        id: sgeLinkTarget.id,
        nome: sgeLinkTarget.nome,
        tipo: sgeLinkTarget.tipo,
        valor_metro: Number(sgeLinkTarget.valor_metro ?? 0),
        estoque_metros: Number(sgeLinkTarget.estoque_metros ?? 0),
        estoque_minimo: Number(sgeLinkTarget.estoque_minimo ?? 0),
        sge_produto_id: parsedId,
        ativo: sgeLinkTarget.ativo,
        observacao: sgeLinkTarget.observacao || '',
      });
      toast({
        title: parsedId ? 'Vínculo SGE salvo' : 'Vínculo SGE removido',
        description: parsedId
          ? `${sgeLinkTarget.nome} vinculado ao produto SGE #${parsedId}.`
          : `${sgeLinkTarget.nome} desvinculado do SGE.`,
      });
      setSgeLinkTarget(null);
      await loadMateriais();
    } catch {
      toast({
        title: 'Erro ao vincular SGE',
        description: 'Não foi possível atualizar o vínculo com o SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsLinkingSge(false);
    }
  };

  const stockCounts = materiais.reduce(
    (acc, m) => {
      if (!m.ativo) return acc;
      acc.active += 1;
      if (m.sge_produto_id) acc.sgeLinked += 1;
      else acc.sgeUnlinked += 1;
      const saldo = Number(m.estoque_metros ?? 0);
      const minimo = Number(m.estoque_minimo ?? 0);
      if (saldo <= 1e-9) acc.zero += 1;
      else if (minimo > 0 && saldo <= minimo + 1e-9) acc.low += 1;
      return acc;
    },
    { zero: 0, low: 0, active: 0, sgeLinked: 0, sgeUnlinked: 0 }
  );

  const filteredMateriais = materiais.filter((material) => {
    const matchesSearch =
      material.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      material.tipo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (material.sge_produto_id ? `sge #${material.sge_produto_id}`.includes(searchTerm.toLowerCase()) : false);
    if (!matchesSearch) return false;

    const saldo = Number(material.estoque_metros ?? 0);
    const minimo = Number(material.estoque_minimo ?? 0);
    if (stockFilter === 'zero') return material.ativo && saldo <= 1e-9;
    if (stockFilter === 'low') return material.ativo && (saldo <= 1e-9 || (minimo > 0 && saldo <= minimo + 1e-9));
    if (stockFilter === 'sge_linked') return material.ativo && Boolean(material.sge_produto_id);
    if (stockFilter === 'sge_unlinked') return material.ativo && !material.sge_produto_id;
    return true;
  });

  const sgeActiveAndReady = Boolean(sgeStatus?.enabled && sgeStatus?.token_configured);

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-4 p-6'}>
      {!embedded && (
        <>
          <Button
            variant="ghost"
            onClick={() => navigate('/dashboard/admin')}
            className="gap-2 mb-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para Admin
          </Button>

          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold flex items-center gap-2">
                <Package className="h-8 w-8 text-primary" />
                Gestão de Materiais
              </h1>
              <p className="text-muted-foreground">Gerencie materiais, estoque e vínculo com o SGE</p>
            </div>
            <Button onClick={() => handleOpenModal()} className="gap-2">
              <Plus className="h-4 w-4" />
              Novo Material
            </Button>
          </div>
        </>
      )}

      {/* Card de Status da Integração com o SGE */}
      <Card className="border-primary/20 bg-card/80">
        <CardContent className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="h-4 w-4 text-primary" />
              <span className="font-semibold text-sm">Integração automática com SGE</span>
              {sgeStatus ? (
                sgeActiveAndReady ? (
                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white gap-1 text-xs">
                    <CheckCircle2 className="h-3 w-3" />
                    Ativa
                  </Badge>
                ) : sgeStatus.enabled ? (
                  <Badge className="bg-amber-500 hover:bg-amber-500 text-white gap-1 text-xs">
                    <AlertTriangle className="h-3 w-3" />
                    Token SGE pendente
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    <XCircle className="h-3 w-3" />
                    Desativada na API
                  </Badge>
                )
              ) : null}
              <Badge variant="outline" className="text-xs font-mono">
                {stockCounts.sgeLinked} de {stockCounts.active} ativos vinculados
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Para plugar um material ao seu estoque externo ({sgeStatus?.base_url || 'https://sge.finderbit.com.br'}), clique em{' '}
              <strong>Vincular SGE</strong> na tabela e informe o ID da URL <code>/app/produtos/&lt;id&gt;</code>.
              {sgeStatus && !sgeActiveAndReady && (
                <span>
                  {' '}Para ativar a baixa automática em produção, defina <code>SGE_AUTO_CONSUMO_ENABLED=true</code> e{' '}
                  <code>SGE_CONSUMO_TOKEN</code> no <code>.env</code> da API.
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleImportSge()}
              disabled={isImportingSge}
              className="gap-2"
            >
              <Download className="h-4 w-4" />
              {isImportingSge ? 'Importando...' : 'Importar do SGE'}
            </Button>
            {embedded && (
              <Button onClick={() => handleOpenModal()} className="gap-2">
                <Plus className="h-4 w-4" />
                Novo Material
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Resumo rápido clicável */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStockFilter('all')}
          className={`text-left rounded-lg border p-3 transition-colors ${
            stockFilter === 'all' ? 'border-primary bg-primary/5' : 'bg-card hover:bg-muted/50'
          }`}
        >
          <div className="text-xs text-muted-foreground">Total de Materiais</div>
          <div className="text-2xl font-bold mt-0.5">{materiais.length}</div>
        </button>
        <button
          type="button"
          onClick={() => setStockFilter('sge_linked')}
          className={`text-left rounded-lg border p-3 transition-colors ${
            stockFilter === 'sge_linked' ? 'border-emerald-600 bg-emerald-500/5' : 'bg-card hover:bg-muted/50'
          }`}
        >
          <div className="text-xs text-muted-foreground">Vinculados ao SGE</div>
          <div className="text-2xl font-bold text-emerald-600 mt-0.5">{stockCounts.sgeLinked}</div>
        </button>
        <button
          type="button"
          onClick={() => setStockFilter('sge_unlinked')}
          className={`text-left rounded-lg border p-3 transition-colors ${
            stockFilter === 'sge_unlinked' ? 'border-amber-500 bg-amber-500/5' : 'bg-card hover:bg-muted/50'
          }`}
        >
          <div className="text-xs text-muted-foreground">Sem vínculo SGE</div>
          <div className="text-2xl font-bold text-amber-600 mt-0.5">{stockCounts.sgeUnlinked}</div>
        </button>
        <button
          type="button"
          onClick={() => setStockFilter('low')}
          className={`text-left rounded-lg border p-3 transition-colors ${
            stockFilter === 'low' || stockFilter === 'zero' ? 'border-destructive bg-destructive/5' : 'bg-card hover:bg-muted/50'
          }`}
        >
          <div className="text-xs text-muted-foreground">Abaixo do mínimo / Zerados</div>
          <div className="text-2xl font-bold text-destructive mt-0.5">{stockCounts.low + stockCounts.zero}</div>
        </button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1">
              <Search className="h-5 w-5 text-muted-foreground" />
              <Input
                placeholder="Buscar material..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="max-w-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={stockFilter === 'all' ? 'default' : 'outline'}
                onClick={() => setStockFilter('all')}
              >
                Todos ({materiais.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={stockFilter === 'sge_linked' ? 'default' : 'outline'}
                onClick={() => setStockFilter('sge_linked')}
              >
                Vinculados SGE ({stockCounts.sgeLinked})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={stockFilter === 'sge_unlinked' ? 'default' : 'outline'}
                onClick={() => setStockFilter('sge_unlinked')}
              >
                Sem vínculo SGE ({stockCounts.sgeUnlinked})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={stockFilter === 'low' ? 'default' : 'outline'}
                onClick={() => setStockFilter('low')}
              >
                Abaixo do mínimo ({stockCounts.low + stockCounts.zero})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={stockFilter === 'zero' ? 'destructive' : 'outline'}
                onClick={() => setStockFilter('zero')}
              >
                Zerados ({stockCounts.zero})
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading && materiais.length === 0 ? (
            <div className="text-center py-8">Carregando...</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Vínculo SGE</TableHead>
                  <TableHead className="text-right">Valor/m²</TableHead>
                  <TableHead className="text-right">Estoque (m)</TableHead>
                  <TableHead className="text-right">Mínimo (m)</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMateriais.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      Nenhum material encontrado
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredMateriais.map((material) => {
                    const saldo = Number(material.estoque_metros ?? 0);
                    const minimo = Number(material.estoque_minimo ?? 0);
                    const isZero = material.ativo && saldo <= 1e-9;
                    const isLow = material.ativo && !isZero && minimo > 0 && saldo <= minimo + 1e-9;
                    return (
                    <TableRow key={material.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{material.nome}</span>
                          {isZero && (
                            <Badge variant="destructive" className="text-[10px]">
                              Zerado
                            </Badge>
                          )}
                          {isLow && (
                            <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-[10px] gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Estoque baixo
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{material.tipo}</Badge>
                      </TableCell>
                      <TableCell>
                        {material.sge_produto_id ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 px-2 text-xs gap-1"
                            onClick={() => handleOpenSgeLink(material)}
                            aria-label={`Editar vínculo SGE de ${material.nome}`}
                          >
                            <Link2 className="h-3 w-3 text-emerald-600" />
                            SGE #{material.sge_produto_id}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground"
                            onClick={() => handleOpenSgeLink(material)}
                            aria-label={`Vincular ${material.nome} ao SGE`}
                          >
                            <Link2 className="h-3 w-3" />
                            Vincular SGE
                          </Button>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        R$ {Number(material.valor_metro).toFixed(2).replace('.', ',')}
                      </TableCell>
                      <TableCell className={`text-right font-semibold ${isZero ? 'text-destructive' : isLow ? 'text-amber-600' : ''}`}>
                        {saldo.toFixed(2).replace('.', ',')}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {minimo > 0 ? minimo.toFixed(2).replace('.', ',') : '—'}
                      </TableCell>
                      <TableCell className="text-center">
                        {material.ativo ? (
                          <Badge className="bg-green-500">Ativo</Badge>
                        ) : (
                          <Badge variant="secondary">Inativo</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenAdjust(material)}
                            title="Entrada / ajuste rápido de estoque"
                            aria-label={`Ajustar estoque de ${material.nome}`}
                          >
                            <ArrowUpDown className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenModal(material)}
                            aria-label={`Editar ${material.nome}`}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-destructive hover:bg-destructive hover:text-white"
                            onClick={() => {
                              setMaterialToDelete(material);
                              setShowDeleteModal(true);
                            }}
                            aria-label={`Excluir ${material.nome}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Modal de Cadastro/Edição */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Editar Material' : 'Novo Material'}</DialogTitle>
            <DialogDescription>
              {isEditing ? 'Atualize' : 'Cadastre'} as informações do material
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="nome">Nome do Material *</Label>
                <Input
                  id="nome"
                  value={form.nome}
                  onChange={(e) => handleChange('nome', e.target.value)}
                  placeholder="Ex: Lona Frontlit 440g"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo">Tipo *</Label>
                <Select value={form.tipo} onValueChange={(value) => handleChange('tipo', value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_MATERIAL.map((tipo) => (
                      <SelectItem key={tipo} value={tipo}>
                        {tipo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="valor_metro">Valor por m² (R$)</Label>
                <Input
                  id="valor_metro"
                  value={form.valor_metro}
                  onChange={(e) => handleChange('valor_metro', e.target.value)}
                  placeholder="0,00"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="estoque_metros">Estoque (metros)</Label>
                <Input
                  id="estoque_metros"
                  value={form.estoque_metros}
                  onChange={(e) => handleChange('estoque_metros', e.target.value)}
                  placeholder="0,00"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="estoque_minimo">Estoque mínimo (m)</Label>
                <Input
                  id="estoque_minimo"
                  value={form.estoque_minimo}
                  onChange={(e) => handleChange('estoque_minimo', e.target.value)}
                  placeholder="0,00"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="sge_produto_id">ID do Produto no SGE (opcional)</Label>
              <Input
                id="sge_produto_id"
                type="number"
                min={1}
                value={form.sge_produto_id}
                onChange={(e) => handleChange('sge_produto_id', e.target.value)}
                placeholder="Ex: 17 (da URL /app/produtos/17 no SGE)"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="observacao">Observações</Label>
              <Textarea
                id="observacao"
                value={form.observacao}
                onChange={(e) => handleChange('observacao', e.target.value)}
                placeholder="Informações adicionais..."
                rows={3}
              />
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="ativo"
                checked={form.ativo}
                onCheckedChange={(checked) => handleChange('ativo', checked)}
              />
              <label
                htmlFor="ativo"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Material ativo
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={handleCloseModal}>
              Cancelar
            </Button>
            <Button onClick={handleSubmit} disabled={isLoading}>
              {isEditing ? 'Atualizar' : 'Cadastrar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Entrada / Ajuste Rápido de Estoque */}
      <Dialog open={Boolean(adjustTarget)} onOpenChange={(open) => !open && setAdjustTarget(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Ajustar Estoque — {adjustTarget?.nome}</DialogTitle>
            <DialogDescription>
              Saldo atual:{' '}
              <strong>
                {Number(adjustTarget?.estoque_metros ?? 0).toFixed(2).replace('.', ',')} m
              </strong>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={adjustMode === 'delta' ? 'default' : 'outline'}
                onClick={() => setAdjustMode('delta')}
                className="flex-1"
              >
                Entrada / Saída (+/- m)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={adjustMode === 'set' ? 'default' : 'outline'}
                onClick={() => setAdjustMode('set')}
                className="flex-1"
              >
                Definir saldo exato
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="adjust-amount">
                {adjustMode === 'delta' ? 'Quantidade a somar ou subtrair (m)' : 'Novo saldo total (m)'}
              </Label>
              <Input
                id="adjust-amount"
                noUppercase
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                placeholder={adjustMode === 'delta' ? 'Ex: 50 ou -5' : 'Ex: 120,00'}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="adjust-motivo">Motivo (opcional)</Label>
              <Input
                id="adjust-motivo"
                noUppercase
                value={adjustMotivo}
                onChange={(e) => setAdjustMotivo(e.target.value)}
                placeholder="Ex: Chegada de rolo novo, inventário..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustTarget(null)} disabled={isAdjusting}>
              Cancelar
            </Button>
            <Button onClick={() => void handleConfirmAdjust()} disabled={isAdjusting}>
              {isAdjusting ? 'Salvando...' : 'Aplicar Ajuste'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Rápido de Vínculo SGE */}
      <Dialog open={Boolean(sgeLinkTarget)} onOpenChange={(open) => !open && setSgeLinkTarget(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Vincular ao SGE — {sgeLinkTarget?.nome}</DialogTitle>
            <DialogDescription>
              Informe o ID do produto correspondente no seu sistema de estoque SGE (da URL{' '}
              <code>/app/produtos/&lt;id&gt;</code>).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {isLoadingSgeProdutos ? (
              <p className="text-xs text-muted-foreground">Carregando produtos do SGE...</p>
            ) : sgeProdutos.length > 0 ? (
              <div className="space-y-2">
                <Label htmlFor="quick-sge-select">Selecionar produto do SGE</Label>
                <Select
                  value={sgeLinkValue || undefined}
                  onValueChange={(val) => setSgeLinkValue(val)}
                >
                  <SelectTrigger id="quick-sge-select">
                    <SelectValue placeholder="Escolha um produto do SGE..." />
                  </SelectTrigger>
                  <SelectContent>
                    {sgeProdutos.map((prod) => (
                      <SelectItem key={prod.id} value={String(prod.id)}>
                        #{prod.id} — {prod.nome}
                        {prod.saldo !== undefined ? ` (saldo: ${prod.saldo} ${prod.unidade || ''})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : sgeProdutosError ? (
              <p className="text-xs text-amber-600">{sgeProdutosError}</p>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="quick-sge-id">ID do Produto no SGE</Label>
              <Input
                id="quick-sge-id"
                type="number"
                min={1}
                value={sgeLinkValue}
                onChange={(e) => setSgeLinkValue(e.target.value)}
                placeholder="Ex: 17"
              />
            </div>
          </div>

          <DialogFooter className="flex-col sm:flex-row gap-2">
            {sgeLinkTarget?.sge_produto_id ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive sm:mr-auto"
                onClick={() => void handleSaveSgeLink('')}
                disabled={isLinkingSge}
              >
                Remover vínculo
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setSgeLinkTarget(null)} disabled={isLinkingSge}>
              Cancelar
            </Button>
            <Button onClick={() => void handleSaveSgeLink()} disabled={isLinkingSge}>
              {isLinkingSge ? 'Salvando...' : 'Salvar vínculo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação de Exclusão */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir o material "{materialToDelete?.nome}"?
              Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteModal(false)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={isLoading}>
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
