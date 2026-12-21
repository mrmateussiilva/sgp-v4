import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Edit, Trash2, Package, ArrowLeft, AlertTriangle, ArrowUpDown, Link2, CheckCircle2, XCircle, Download, CalendarCheck, RefreshCw, History } from 'lucide-react';
import { getLocalDateString } from '@/hooks/useToday';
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
  sge_vinculos_json?: string;
  modo_baixa?: 'm2' | 'linear' | 'unidade' | string;
  largura_bobina?: number | string;
  perda_percent?: number | string;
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
  auto_consumo_por_pedido?: boolean;
}

interface SgeDailyPreview {
  data: string;
  total_pedidos_dia: number;
  pedidos_pendentes_count: number;
  pedidos_ja_descontados_count: number;
  pedidos_pendentes: Array<{ id: number; numero: string; cliente: string }>;
  itens: Array<{
    material_id?: number;
    produto_id: number;
    quantidade: string;
    materiais: string[];
    opcoes_sge?: Array<{ produto_id: number; nome: string }>;
  }>;
  pode_descontar: boolean;
}

const parseMaterialSgeVinculos = (material: Material): Array<{ produto_id: number; nome: string }> => {
  const result: Array<{ produto_id: number; nome: string }> = [];
  const seen = new Set<number>();
  try {
    const parsed = JSON.parse(material.sge_vinculos_json || '[]');
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        const pid = Number(entry?.produto_id);
        if (Number.isFinite(pid) && pid > 0 && !seen.has(pid)) {
          seen.add(pid);
          result.push({ produto_id: pid, nome: String(entry?.nome || `SGE #${pid}`) });
        }
      }
    }
  } catch {
    // ignore malformed json
  }
  const primary = Number(material.sge_produto_id ?? 0);
  if (Number.isFinite(primary) && primary > 0 && !seen.has(primary)) {
    result.unshift({ produto_id: primary, nome: `SGE #${primary}` });
  }
  return result;
};

interface GestaoMateriaisProps {
  embedded?: boolean;
}

const parseDecimalInput = (raw: string): number => {
  const normalized = raw.trim().replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const TIPOS_MATERIAL = ['TECIDO', 'LONA', 'TOTEM', 'PAPEL', 'ADESIVO', 'FILAMENTO', 'TINTA', 'AVIAMENTO', 'OUTROS'];
const PRODUCTION_TIPOS = new Set(['TECIDO', 'LONA', 'TOTEM', 'PAPEL', 'ADESIVO', 'FILAMENTO']);

interface SgeProdutoItem {
  id: number;
  nome: string;
  unidade?: string;
  saldo?: string | number;
  tipo_sugerido?: string;
  ja_importado?: boolean;
}

export default function GestaoMateriais({ embedded = false }: GestaoMateriaisProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [materiais, setMateriais] = useState<Material[]>([]);
  const [sgeStatus, setSgeStatus] = useState<SgeStatusInfo | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [tipoFilter, setTipoFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [isLoading, setIsLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [materialToDelete, setMaterialToDelete] = useState<Material | null>(null);
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<number[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Material | null>(null);
  const [adjustMode, setAdjustMode] = useState<'delta' | 'set'>('delta');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustMotivo, setAdjustMotivo] = useState('');
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [sgeLinkTarget, setSgeLinkTarget] = useState<Material | null>(null);
  const [sgeLinkValue, setSgeLinkValue] = useState('');
  const [sgeLinkSelected, setSgeLinkSelected] = useState<Array<{ produto_id: number; nome: string }>>([]);
  const [sgeLinkSearch, setSgeLinkSearch] = useState('');
  const [sgeLinkManualMode, setSgeLinkManualMode] = useState(false);
  const [isLinkingSge, setIsLinkingSge] = useState(false);
  const [sgeProdutos, setSgeProdutos] = useState<SgeProdutoItem[]>([]);
  const [isLoadingSgeProdutos, setIsLoadingSgeProdutos] = useState(false);
  const [sgeProdutosError, setSgeProdutosError] = useState<string | null>(null);
  const [isImportingSge, setIsImportingSge] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importSearch, setImportSearch] = useState('');
  const [importSelected, setImportSelected] = useState<Record<number, boolean>>({});
  const [importTipos, setImportTipos] = useState<Record<number, string>>({});
  const [isUpdatingSgeConfig, setIsUpdatingSgeConfig] = useState(false);
  const [showDailyModal, setShowDailyModal] = useState(false);
  const [dailyDate, setDailyDate] = useState(() => getLocalDateString());
  const [dailyPreview, setDailyPreview] = useState<SgeDailyPreview | null>(null);
  const [dailyEscolhas, setDailyEscolhas] = useState<Record<number, number>>({});
  const [isLoadingDaily, setIsLoadingDaily] = useState(false);
  const [isApplyingDaily, setIsApplyingDaily] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [isSyncingSaldos, setIsSyncingSaldos] = useState(false);
  const [showHistoricoModal, setShowHistoricoModal] = useState(false);
  const [historicoItems, setHistoricoItems] = useState<
    Array<{
      pedido_id: number;
      pedido_numero: string;
      cliente: string;
      referencia: string;
      status: string;
      mensagem?: string | null;
      updated_at?: string | null;
      pedido_cancelado?: boolean;
      alerta_estorno?: boolean;
    }>
  >([]);
  const [isLoadingHistorico, setIsLoadingHistorico] = useState(false);
  const [isResendingPendentes, setIsResendingPendentes] = useState(false);
  const sessionToken = useAuthStore((state) => state.sessionToken);

  const [form, setForm] = useState({
    id: 0,
    nome: '',
    tipo: 'TECIDO',
    valor_metro: '0.00',
    estoque_metros: '0.00',
    estoque_minimo: '0.00',
    sge_produto_id: '',
    modo_baixa: 'm2' as 'm2' | 'linear' | 'unidade',
    largura_bobina: '1,50',
    perda_percent: '0',
    ativo: true,
    observacao: '',
  });
  const [simLargura, setSimLargura] = useState('2,00');
  const [simAltura, setSimAltura] = useState('1,50');
  const [simQtd, setSimQtd] = useState('1');

  useEffect(() => {
    loadMateriais();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, stockFilter, tipoFilter, pageSize]);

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
      const modo = (material.modo_baixa === 'linear' || material.modo_baixa === 'unidade'
        ? material.modo_baixa
        : 'm2') as 'm2' | 'linear' | 'unidade';
      setForm({
        id: material.id,
        nome: material.nome,
        tipo: material.tipo,
        valor_metro: material.valor_metro.toString().replace('.', ','),
        estoque_metros: material.estoque_metros.toString().replace('.', ','),
        estoque_minimo: Number(material.estoque_minimo ?? 0).toString().replace('.', ','),
        sge_produto_id: material.sge_produto_id ? String(material.sge_produto_id) : '',
        modo_baixa: modo,
        largura_bobina: Number(material.largura_bobina ?? 1.5).toFixed(2).replace('.', ','),
        perda_percent: Number(material.perda_percent ?? 0).toString().replace('.', ','),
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
        modo_baixa: 'm2',
        largura_bobina: '1,50',
        perda_percent: '0',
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
      modo_baixa: 'm2',
      largura_bobina: '1,50',
      perda_percent: '0',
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
      const largura_bobina = Math.max(0.1, parseDecimalInput(form.largura_bobina) || 1.5);
      const perda_percent = Math.max(0, parseDecimalInput(form.perda_percent));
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
          modo_baixa: form.modo_baixa,
          largura_bobina,
          perda_percent,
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
          modo_baixa: form.modo_baixa,
          largura_bobina,
          perda_percent,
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
    const existingVinculos = parseMaterialSgeVinculos(material);
    setSgeLinkTarget(material);
    setSgeLinkSelected(existingVinculos);
    setSgeLinkValue(existingVinculos[0] ? String(existingVinculos[0].produto_id) : '');
    setSgeLinkSearch('');
    setSgeLinkManualMode(false);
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
    if (typeof resourcesApi.getSgeProdutos !== 'function') return;
    setShowImportModal(true);
    setImportSearch('');
    setSgeProdutosError(null);
    setIsLoadingSgeProdutos(true);
    try {
      const prods = await resourcesApi.getSgeProdutos();
      setSgeProdutos(prods);
      const nextSelected: Record<number, boolean> = {};
      const nextTipos: Record<number, string> = {};
      for (const p of prods) {
        const suggested = (p.tipo_sugerido || 'OUTROS').toUpperCase();
        nextTipos[p.id] = TIPOS_MATERIAL.includes(suggested) ? suggested : 'OUTROS';
        nextSelected[p.id] = PRODUCTION_TIPOS.has(nextTipos[p.id]);
      }
      setImportTipos(nextTipos);
      setImportSelected(nextSelected);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setSgeProdutosError(typeof detail === 'string' ? detail : 'Não foi possível consultar os produtos do SGE.');
    } finally {
      setIsLoadingSgeProdutos(false);
    }
  };

  const handleConfirmImportSge = async () => {
    if (typeof resourcesApi.importarProdutosSge !== 'function') return;
    const itens = sgeProdutos
      .filter((p) => importSelected[p.id])
      .map((p) => ({
        id: p.id,
        tipo: importTipos[p.id] || p.tipo_sugerido || 'OUTROS',
      }));
    if (itens.length === 0) {
      toast({
        title: 'Nenhum item selecionado',
        description: 'Marque ao menos um produto do SGE para importar.',
        variant: 'destructive',
      });
      return;
    }

    setIsImportingSge(true);
    try {
      const res = await resourcesApi.importarProdutosSge(itens);
      toast({
        title: 'Importação do SGE concluída',
        description: `${res.criados} criados, ${res.atualizados} atualizados (${itens.length} selecionados).`,
      });
      setShowImportModal(false);
      await loadMateriais();
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao importar do SGE',
        description: typeof detail === 'string' ? detail : 'Não foi possível importar os produtos do SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsImportingSge(false);
    }
  };

  const handleToggleAutoPorPedido = async (checked: boolean) => {
    if (typeof resourcesApi.updateSgeConfig !== 'function') return;
    setIsUpdatingSgeConfig(true);
    try {
      const res = await resourcesApi.updateSgeConfig(checked);
      setSgeStatus((prev) =>
        prev ? { ...prev, auto_consumo_por_pedido: res.auto_consumo_por_pedido } : prev
      );
      toast({
        title: res.auto_consumo_por_pedido
          ? 'Baixa automática por pedido ativada'
          : 'Baixa automática por pedido desativada',
        description: res.auto_consumo_por_pedido
          ? 'Cada pedido criado será descontado na hora no SGE.'
          : 'Os pedidos não descontam na hora — use "Descontar gastos do dia" no fim do expediente.',
      });
    } catch {
      toast({
        title: 'Erro ao salvar configuração',
        description: 'Não foi possível atualizar o modo de baixa no SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsUpdatingSgeConfig(false);
    }
  };

  const loadDailyPreview = async (targetDate: string) => {
    if (typeof resourcesApi.getSgeFechamentoDia !== 'function') return;
    setIsLoadingDaily(true);
    setDailyError(null);
    try {
      const data = await resourcesApi.getSgeFechamentoDia(targetDate);
      setDailyPreview(data);
      const defaults: Record<number, number> = {};
      for (const it of data.itens) {
        if (it.material_id) {
          defaults[it.material_id] = it.produto_id;
        }
      }
      setDailyEscolhas(defaults);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setDailyError(typeof detail === 'string' ? detail : 'Não foi possível carregar o consumo do dia.');
    } finally {
      setIsLoadingDaily(false);
    }
  };

  const handleOpenDailyModal = () => {
    const today = getLocalDateString();
    setDailyDate(today);
    setShowDailyModal(true);
    void loadDailyPreview(today);
  };

  const handleConfirmDailyFechamento = async () => {
    if (typeof resourcesApi.executarSgeFechamentoDia !== 'function') return;
    setIsApplyingDaily(true);
    setDailyError(null);
    try {
      const hasEscolhas = Object.keys(dailyEscolhas).length > 0;
      const res = await resourcesApi.executarSgeFechamentoDia(
        dailyDate,
        hasEscolhas ? dailyEscolhas : undefined
      );
      toast({
        title: 'Baixa diária concluída no SGE',
        description: res.referencia
          ? `${res.pedidos_processados} pedido(s) descontados (Ref.: ${res.referencia}).`
          : res.mensagem,
      });
      setShowDailyModal(false);
      await loadMateriais();
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      const msg = typeof detail === 'string' ? detail : 'Não foi possível executar a baixa diária no SGE.';
      setDailyError(msg);
      toast({
        title: 'Falha na baixa diária',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setIsApplyingDaily(false);
    }
  };

  const handleSyncSaldos = async () => {
    if (typeof resourcesApi.sincronizarSaldosSge !== 'function') return;
    setIsSyncingSaldos(true);
    try {
      const res = await resourcesApi.sincronizarSaldosSge();
      toast({
        title: 'Saldos sincronizados',
        description: `${res.atualizados} material(is) atualizado(s) com o saldo atual do SGE.`,
      });
      await loadMateriais();
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast({
        title: 'Falha ao sincronizar saldos',
        description: typeof detail === 'string' ? detail : 'Não foi possível consultar os saldos do SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsSyncingSaldos(false);
    }
  };

  const handleOpenHistorico = async () => {
    if (typeof resourcesApi.getSgeHistorico !== 'function') return;
    setShowHistoricoModal(true);
    setIsLoadingHistorico(true);
    try {
      const items = await resourcesApi.getSgeHistorico(50);
      setHistoricoItems(items);
    } catch {
      setHistoricoItems([]);
    } finally {
      setIsLoadingHistorico(false);
    }
  };

  const handleResendPendentes = async () => {
    if (typeof resourcesApi.reenviarPendentesSge !== 'function') return;
    setIsResendingPendentes(true);
    try {
      const res = await resourcesApi.reenviarPendentesSge();
      toast({
        title: 'Reenvio de pendências concluído',
        description:
          res.total_pendentes === 0
            ? 'Nenhum envio pendente com erro encontrado.'
            : `${res.reenviados_ok} reenviado(s) com sucesso, ${res.ainda_com_erro} ainda com erro.`,
      });
      const items = await resourcesApi.getSgeHistorico(50);
      setHistoricoItems(items);
    } catch {
      toast({
        title: 'Falha ao reenviar pendentes',
        description: 'Não foi possível reenviar os pedidos pendentes ao SGE.',
        variant: 'destructive',
      });
    } finally {
      setIsResendingPendentes(false);
    }
  };

  const handleSaveSgeLink = async (overrideValue?: string) => {
    if (!sgeLinkTarget || !sessionToken) return;
    const isClearing = overrideValue === '';
    let finalVinculos = sgeLinkSelected;
    let parsedId: number | null = null;

    if (isClearing) {
      finalVinculos = [];
      parsedId = null;
    } else if (sgeLinkManualMode || sgeProdutos.length === 0) {
      const raw = (overrideValue ?? sgeLinkValue).trim();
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
        const found = sgeProdutos.find((p) => p.id === n);
        finalVinculos = [{ produto_id: n, nome: found?.nome || `SGE #${n}` }];
      } else {
        finalVinculos = [];
      }
    } else {
      parsedId = finalVinculos[0]?.produto_id ?? null;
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
        sge_vinculos_json: JSON.stringify(finalVinculos),
        ativo: sgeLinkTarget.ativo,
        observacao: sgeLinkTarget.observacao || '',
      });
      toast({
        title: parsedId ? 'Vínculo SGE salvo' : 'Vínculo SGE removido',
        description: parsedId
          ? finalVinculos.length > 1
            ? `${sgeLinkTarget.nome} vinculado a ${finalVinculos.length} fornecedores no SGE.`
            : `${sgeLinkTarget.nome} vinculado ao produto SGE #${parsedId}.`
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

  const handleConfirmBulkDelete = async () => {
    if (!sessionToken || selectedMaterialIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      await Promise.all(selectedMaterialIds.map((id) => deleteMaterial(sessionToken, id)));
      toast({
        title: 'Materiais excluídos',
        description: `${selectedMaterialIds.length} material(is) excluído(s) com sucesso.`,
      });
      setSelectedMaterialIds([]);
      setShowBulkDeleteModal(false);
      await loadMateriais();
    } catch {
      toast({
        title: 'Erro ao excluir materiais',
        description: 'Não foi possível excluir todos os materiais selecionados.',
        variant: 'destructive',
      });
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const stockCounts = useMemo(
    () =>
      materiais.reduce(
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
      ),
    [materiais]
  );

  const filteredMateriais = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return materiais.filter((material) => {
      if (tipoFilter !== 'all' && material.tipo.toUpperCase() !== tipoFilter) return false;

      if (normalizedSearch) {
        const matchesSearch =
          material.nome.toLowerCase().includes(normalizedSearch) ||
          material.tipo.toLowerCase().includes(normalizedSearch) ||
          (material.sge_produto_id ? `sge #${material.sge_produto_id}`.includes(normalizedSearch) : false);
        if (!matchesSearch) return false;
      }

      const saldo = Number(material.estoque_metros ?? 0);
      const minimo = Number(material.estoque_minimo ?? 0);
      if (stockFilter === 'zero') return material.ativo && saldo <= 1e-9;
      if (stockFilter === 'low') return material.ativo && (saldo <= 1e-9 || (minimo > 0 && saldo <= minimo + 1e-9));
      if (stockFilter === 'sge_linked') return material.ativo && Boolean(material.sge_produto_id);
      if (stockFilter === 'sge_unlinked') return material.ativo && !material.sge_produto_id;
      return true;
    });
  }, [materiais, searchTerm, stockFilter, tipoFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMateriais.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedMateriais = useMemo(
    () => filteredMateriais.slice(startIndex, startIndex + pageSize),
    [filteredMateriais, startIndex, pageSize]
  );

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
        <CardContent className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Link2 className="h-4 w-4 text-primary" />
              <span className="font-semibold text-sm">Integração SGE</span>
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
            {sgeStatus && !sgeActiveAndReady && (
              <p className="text-xs text-muted-foreground">
                Para ativar a baixa automática em produção, defina <code>SGE_AUTO_CONSUMO_ENABLED=true</code> e{' '}
                <code>SGE_CONSUMO_TOKEN</code> no <code>.env</code> da API.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Checkbox
                id="sge-auto-por-pedido"
                checked={Boolean(sgeStatus?.auto_consumo_por_pedido)}
                disabled={isUpdatingSgeConfig || !sgeStatus}
                onCheckedChange={(checked) => void handleToggleAutoPorPedido(Boolean(checked))}
              />
              <label htmlFor="sge-auto-por-pedido" className="text-xs font-medium cursor-pointer">
                Descontar automaticamente ao criar/confirmar cada pedido
              </label>
              {sgeStatus && !sgeStatus.auto_consumo_por_pedido && (
                <Badge variant="outline" className="text-[11px] text-amber-700 border-amber-300 bg-amber-50">
                  Modo Fechamento Diário
                </Badge>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleOpenDailyModal}
              className="gap-1.5"
            >
              <CalendarCheck className="h-4 w-4" />
              Descontar gastos do dia
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleSyncSaldos()}
              disabled={isSyncingSaldos}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSaldos ? 'animate-spin' : ''}`} />
              {isSyncingSaldos ? 'Sincronizando...' : 'Sincronizar saldos'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleOpenHistorico()}
              className="gap-1.5"
            >
              <History className="h-3.5 w-3.5" />
              Histórico SGE
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleImportSge()}
              disabled={isImportingSge}
              className="gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              {isImportingSge ? 'Importando...' : 'Importar do SGE'}
            </Button>
            {embedded && (
              <Button size="sm" onClick={() => handleOpenModal()} className="gap-1.5">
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
              <Select value={tipoFilter} onValueChange={setTipoFilter}>
                <SelectTrigger className="w-[160px]" aria-label="Filtrar por tipo de material">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os tipos</SelectItem>
                  {TIPOS_MATERIAL.map((tipo) => (
                    <SelectItem key={tipo} value={tipo}>
                      {tipo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
          {selectedMaterialIds.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
              <span className="font-medium">
                {selectedMaterialIds.length} material(is) selecionado(s)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedMaterialIds([])}
                >
                  Limpar seleção
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowBulkDeleteModal(true)}
                  className="gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir selecionados ({selectedMaterialIds.length})
                </Button>
              </div>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading && materiais.length === 0 ? (
            <div className="text-center py-8">Carregando...</div>
          ) : (
            <>
              <div className="max-h-[540px] overflow-auto rounded-md border">
                <Table>
                  <TableHeader className="sticky top-0 bg-card z-10 shadow-xs">
                    <TableRow>
                      <TableHead className="w-[40px]">
                        <Checkbox
                          aria-label="Selecionar todos da página"
                          checked={
                            paginatedMateriais.length > 0 &&
                            paginatedMateriais.every((m) => selectedMaterialIds.includes(m.id))
                          }
                          onCheckedChange={(checked) => {
                            const pageIds = paginatedMateriais.map((m) => m.id);
                            if (checked) {
                              setSelectedMaterialIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                            } else {
                              setSelectedMaterialIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                            }
                          }}
                        />
                      </TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Regra de Baixa</TableHead>
                      <TableHead>Vínculo SGE</TableHead>
                      <TableHead className="text-right">Valor/m²</TableHead>
                      <TableHead className="text-right">Estoque (m)</TableHead>
                      <TableHead className="text-right">Mínimo (m)</TableHead>
                      <TableHead className="text-center">Status</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedMateriais.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                          Nenhum material encontrado
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedMateriais.map((material) => {
                        const saldo = Number(material.estoque_metros ?? 0);
                        const minimo = Number(material.estoque_minimo ?? 0);
                        const isZero = material.ativo && saldo <= 1e-9;
                        const isLow = material.ativo && !isZero && minimo > 0 && saldo <= minimo + 1e-9;
                        const isRowSelected = selectedMaterialIds.includes(material.id);
                        return (
                        <TableRow key={material.id} className={isRowSelected ? 'bg-muted/40' : undefined}>
                          <TableCell className="w-[40px] py-2.5">
                            <Checkbox
                              aria-label={`Selecionar ${material.nome}`}
                              checked={isRowSelected}
                              onCheckedChange={(checked) => {
                                setSelectedMaterialIds((prev) =>
                                  checked
                                    ? Array.from(new Set([...prev, material.id]))
                                    : prev.filter((id) => id !== material.id)
                                );
                              }}
                            />
                          </TableCell>
                          <TableCell className="font-medium py-2.5">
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
                        <div className="flex flex-wrap items-center gap-1 text-xs">
                          <Badge variant="secondary" className="text-[11px] font-normal">
                            {material.modo_baixa === 'linear'
                              ? `Linear (${Number(material.largura_bobina ?? 1.5).toFixed(2).replace('.', ',')}m)`
                              : material.modo_baixa === 'unidade'
                                ? 'Unidade'
                                : 'Área (m²)'}
                          </Badge>
                          {Number(material.perda_percent ?? 0) > 0 && (
                            <span className="text-[11px] text-muted-foreground">
                              +{Number(material.perda_percent).toString().replace('.', ',')}%
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {(() => {
                          const vinculos = parseMaterialSgeVinculos(material);
                          if (vinculos.length > 0) {
                            return (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-7 px-2 text-xs gap-1"
                                onClick={() => handleOpenSgeLink(material)}
                                aria-label={`Editar vínculo SGE de ${material.nome}`}
                              >
                                <Link2 className="h-3 w-3 text-emerald-600" />
                                SGE #{vinculos[0].produto_id}
                                {vinculos.length > 1 ? ` (+${vinculos.length - 1})` : ''}
                              </Button>
                            );
                          }
                          return (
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
                          );
                        })()}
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
              </div>

              {filteredMateriais.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span>
                      Mostrando {startIndex + 1}–{Math.min(startIndex + pageSize, filteredMateriais.length)} de{' '}
                      {filteredMateriais.length} materiais
                    </span>
                    <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                      <SelectTrigger className="w-[95px] h-8 text-xs" aria-label="Itens por página">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[10, 15, 25, 50].map((size) => (
                          <SelectItem key={size} value={String(size)} className="text-xs">
                            {size} / pág
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    >
                      Anterior
                    </Button>
                    <span>
                      Página {safePage} de {totalPages}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              )}
            </>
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

            {/* Regra de Abatimento do Estoque */}
            <div className="rounded-lg border p-3 space-y-3 bg-muted/20">
              <div className="text-xs font-semibold">Regra de Abatimento do Estoque</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="modo_baixa" className="text-xs">Modo de cálculo</Label>
                  <Select value={form.modo_baixa} onValueChange={(v) => handleChange('modo_baixa', v)}>
                    <SelectTrigger id="modo_baixa" aria-label="Modo de cálculo de baixa">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="m2">Área (m²)</SelectItem>
                      <SelectItem value="linear">Metro linear (bobina)</SelectItem>
                      <SelectItem value="unidade">Por unidade (peça)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {form.modo_baixa === 'linear' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="largura_bobina" className="text-xs">Largura da bobina (m)</Label>
                    <Input
                      id="largura_bobina"
                      value={form.largura_bobina}
                      onChange={(e) => handleChange('largura_bobina', e.target.value)}
                      placeholder="1,50"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="perda_percent" className="text-xs">Margem de perda (%)</Label>
                  <Input
                    id="perda_percent"
                    value={form.perda_percent}
                    onChange={(e) => handleChange('perda_percent', e.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>

              {/* Simulador rápido de baixa */}
              {(() => {
                const l = Math.max(0, parseDecimalInput(simLargura));
                const a = Math.max(0, parseDecimalInput(simAltura));
                const q = Math.max(1, parseDecimalInput(simQtd) || 1);
                const rolo = Math.max(0.1, parseDecimalInput(form.largura_bobina) || 1.5);
                const perda = Math.max(0, parseDecimalInput(form.perda_percent));
                let base = l * a * q;
                if (form.modo_baixa === 'unidade') {
                  base = q;
                } else if (form.modo_baixa === 'linear') {
                  if (l > 0 && a > 0) {
                    if (l <= rolo && a <= rolo) base = Math.min(l, a) * q;
                    else if (l <= rolo) base = a * q;
                    else if (a <= rolo) base = l * q;
                    else base = Math.ceil(Math.min(l, a) / rolo) * Math.max(l, a) * q;
                  } else {
                    base = 0;
                  }
                }
                const total = base * (1 + perda / 100);
                const unitLabel = form.modo_baixa === 'unidade' ? 'un' : form.modo_baixa === 'linear' ? 'm lin.' : 'm²';
                return (
                  <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-muted-foreground">Simular:</span>
                      <Input
                        aria-label="Largura simulação"
                        className="w-16 h-7 text-xs px-2"
                        value={simLargura}
                        onChange={(e) => setSimLargura(e.target.value)}
                      />
                      <span>×</span>
                      <Input
                        aria-label="Altura simulação"
                        className="w-16 h-7 text-xs px-2"
                        value={simAltura}
                        onChange={(e) => setSimAltura(e.target.value)}
                      />
                      <span>m ×</span>
                      <Input
                        aria-label="Quantidade simulação"
                        className="w-14 h-7 text-xs px-2"
                        value={simQtd}
                        onChange={(e) => setSimQtd(e.target.value)}
                      />
                      <span>un</span>
                    </div>
                    <div className="font-semibold text-primary" data-testid="simulacao-baixa-resultado">
                      Abate: {total.toFixed(2).replace('.', ',')} {unitLabel}
                    </div>
                  </div>
                );
              })()}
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
        <DialogContent className="sm:max-w-[540px] w-[calc(100vw-2rem)] overflow-hidden">
          <DialogHeader>
            <DialogTitle className="truncate pr-6">Vincular ao SGE — {sgeLinkTarget?.nome}</DialogTitle>
            <DialogDescription>
              {sgeProdutos.length > 0 && !sgeLinkManualMode
                ? 'Selecione o produto correspondente no seu estoque SGE.'
                : 'Informe o ID do produto correspondente no SGE (da URL /app/produtos/<id>).'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 min-w-0 w-full">
            {isLoadingSgeProdutos ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Carregando produtos do SGE...</p>
            ) : sgeProdutos.length > 0 && !sgeLinkManualMode ? (
              <div className="space-y-2 min-w-0 w-full">
                <Input
                  placeholder="Buscar produto do SGE por nome ou ID..."
                  value={sgeLinkSearch}
                  onChange={(e) => setSgeLinkSearch(e.target.value)}
                />
                <div className="max-h-[240px] overflow-y-auto overflow-x-hidden rounded-md border divide-y">
                  {sgeProdutos
                    .filter((prod) => {
                      const term = sgeLinkSearch.trim().toLowerCase();
                      if (!term) return true;
                      return (
                        prod.nome.toLowerCase().includes(term) ||
                        String(prod.id).includes(term)
                      );
                    })
                    .map((prod) => {
                      const isSelected = sgeLinkSelected.some((v) => v.produto_id === prod.id);
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            setSgeLinkSelected((prev) => {
                              const exists = prev.some((v) => v.produto_id === prod.id);
                              const next = exists
                                ? prev.filter((v) => v.produto_id !== prod.id)
                                : [...prev, { produto_id: prod.id, nome: prod.nome }];
                              setSgeLinkValue(next[0] ? String(next[0].produto_id) : '');
                              return next;
                            });
                          }}
                          className={`w-full max-w-full overflow-hidden text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                            isSelected
                              ? 'bg-primary/10 border-l-2 border-l-primary font-medium'
                              : 'hover:bg-muted/60'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="truncate">
                              <span className="font-mono text-xs text-muted-foreground mr-1.5">#{prod.id}</span>
                              {prod.nome}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground">
                            {prod.saldo !== undefined && (
                              <span>
                                {prod.saldo} {prod.unidade || ''}
                              </span>
                            )}
                            {isSelected && <CheckCircle2 className="h-4 w-4 text-primary" />}
                          </div>
                        </button>
                      );
                    })}
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{sgeLinkSelected.length} fornecedor(es) selecionado(s)</span>
                  <button
                    type="button"
                    onClick={() => setSgeLinkManualMode(true)}
                    className="hover:text-foreground underline"
                  >
                    Digitar ID manualmente
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {sgeProdutosError ? (
                  <p className="text-xs text-amber-600">{sgeProdutosError}</p>
                ) : null}
                <Label htmlFor="quick-sge-id">ID do Produto no SGE</Label>
                <Input
                  id="quick-sge-id"
                  type="number"
                  min={1}
                  value={sgeLinkValue}
                  onChange={(e) => setSgeLinkValue(e.target.value)}
                  placeholder="Ex: 17"
                />
                {sgeProdutos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSgeLinkManualMode(false)}
                    className="text-xs text-muted-foreground hover:text-foreground underline"
                  >
                    Voltar para a lista do SGE
                  </button>
                )}
              </div>
            )}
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

      {/* Modal de Importação Seletiva do SGE */}
      <Dialog open={showImportModal} onOpenChange={(open) => !isImportingSge && setShowImportModal(open)}>
        <DialogContent className="sm:max-w-[760px] w-[calc(100vw-2rem)] max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Importar Produtos do SGE</DialogTitle>
            <DialogDescription>
              Materiais de produção (Tecido, Lona, Adesivo, Totem, Papel, Filamento) vêm pré-selecionados.
              Insumos como Tinta e Aviamento ficam desmarcados para não poluir os tipos de produção, mas você pode ajustar o tipo ou marcar qualquer item.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <Input
              placeholder="Filtrar produtos do SGE..."
              value={importSearch}
              onChange={(e) => setImportSearch(e.target.value)}
              className="sm:max-w-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const next: Record<number, boolean> = {};
                  for (const p of sgeProdutos) {
                    const t = importTipos[p.id] || p.tipo_sugerido || 'OUTROS';
                    next[p.id] = PRODUCTION_TIPOS.has(t);
                  }
                  setImportSelected(next);
                }}
              >
                Apenas produção
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const next: Record<number, boolean> = {};
                  for (const p of sgeProdutos) next[p.id] = true;
                  setImportSelected(next);
                }}
              >
                Selecionar todos
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setImportSelected({})}
              >
                Limpar
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto border rounded-md divide-y min-h-[240px]">
            {isLoadingSgeProdutos ? (
              <div className="p-6 text-center text-sm text-muted-foreground">Carregando produtos do SGE...</div>
            ) : sgeProdutosError ? (
              <div className="p-6 text-center text-sm text-destructive">{sgeProdutosError}</div>
            ) : (
              sgeProdutos
                .filter((p) => p.nome.toLowerCase().includes(importSearch.toLowerCase()))
                .map((prod) => {
                  const checked = Boolean(importSelected[prod.id]);
                  const tipoVal = importTipos[prod.id] || 'OUTROS';
                  return (
                    <div key={prod.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) =>
                            setImportSelected((prev) => ({ ...prev, [prod.id]: Boolean(v) }))
                          }
                        />
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            #{prod.id} — {prod.nome}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Saldo SGE: {prod.saldo ?? 0} {prod.unidade || ''}
                            {prod.ja_importado ? ' • Já vinculado no SGP' : ''}
                          </div>
                        </div>
                      </label>
                      <Select
                        value={tipoVal}
                        onValueChange={(val) => setImportTipos((prev) => ({ ...prev, [prod.id]: val }))}
                      >
                        <SelectTrigger className="w-[140px] h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TIPOS_MATERIAL.map((tipo) => (
                            <SelectItem key={tipo} value={tipo} className="text-xs">
                              {tipo}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowImportModal(false)} disabled={isImportingSge}>
              Cancelar
            </Button>
            <Button onClick={() => void handleConfirmImportSge()} disabled={isImportingSge || isLoadingSgeProdutos}>
              {isImportingSge
                ? 'Importando...'
                : `Importar Selecionados (${Object.values(importSelected).filter(Boolean).length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Histórico de Baixas SGE */}
      <Dialog open={showHistoricoModal} onOpenChange={setShowHistoricoModal}>
        <DialogContent className="sm:max-w-[760px] w-[calc(100vw-2rem)] max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Histórico de Baixas no SGE</DialogTitle>
            <DialogDescription>
              Últimos envios e fechamentos diários registrados entre o SGP e o SGE.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-auto border rounded-md min-h-[200px]">
            {isLoadingHistorico ? (
              <div className="p-6 text-center text-sm text-muted-foreground">Carregando histórico...</div>
            ) : historicoItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Nenhum envio ao SGE registrado até o momento.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pedido</TableHead>
                    <TableHead>Referência SGE</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Detalhes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historicoItems.map((item) => (
                    <TableRow key={`${item.pedido_id}-${item.referencia}`}>
                      <TableCell className="text-sm font-medium whitespace-nowrap">
                        #{item.pedido_numero}
                        {item.cliente ? ` — ${item.cliente}` : ''}
                      </TableCell>
                      <TableCell className="font-mono text-xs whitespace-nowrap">{item.referencia}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant={
                              item.status === 'enviado' || item.status === 'duplicado'
                                ? 'default'
                                : item.status.startsWith('erro')
                                ? 'destructive'
                                : 'secondary'
                            }
                            className="text-xs"
                          >
                            {item.status}
                          </Badge>
                          {item.alerta_estorno && (
                            <Badge className="bg-amber-500 hover:bg-amber-500 text-white text-[10px]">
                              Estorno pendente
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {item.mensagem || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleResendPendentes()}
              disabled={isResendingPendentes || isLoadingHistorico}
              className="sm:mr-auto gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${isResendingPendentes ? 'animate-spin' : ''}`} />
              {isResendingPendentes ? 'Reenviando...' : 'Reenviar pendentes'}
            </Button>
            <Button variant="outline" onClick={() => setShowHistoricoModal(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Fechamento Diário de Materiais (SGE) */}
      <Dialog open={showDailyModal} onOpenChange={(open) => !isApplyingDaily && setShowDailyModal(open)}>
        <DialogContent className="sm:max-w-[660px] w-[calc(100vw-2rem)] max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Descontar Materiais Gastos no Dia (SGE)</DialogTitle>
            <DialogDescription>
              Consolida todos os pedidos não cancelados do dia selecionado que ainda não foram baixados no SGE e envia em um único lote.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="daily-sge-date" className="text-xs font-medium">
                Data dos pedidos:
              </Label>
              <Input
                id="daily-sge-date"
                type="date"
                value={dailyDate}
                onChange={(e) => {
                  setDailyDate(e.target.value);
                  if (e.target.value) void loadDailyPreview(e.target.value);
                }}
                className="w-[160px]"
              />
            </div>
            {dailyPreview && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{dailyPreview.pedidos_pendentes_count} pendente(s)</Badge>
                <Badge variant="secondary">{dailyPreview.pedidos_ja_descontados_count} já descontado(s)</Badge>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto border rounded-md min-h-[180px]">
            {isLoadingDaily ? (
              <div className="p-6 text-center text-sm text-muted-foreground">Calculando consumo do dia...</div>
            ) : dailyError ? (
              <div className="p-4 text-sm text-destructive">{dailyError}</div>
            ) : !dailyPreview || dailyPreview.itens.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Nenhum material pendente para descontar em {dailyDate.split('-').reverse().join('/')}.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produto SGE</TableHead>
                    <TableHead>Materiais no SGP</TableHead>
                    <TableHead className="text-right">Quantidade a descontar</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dailyPreview.itens.map((item) => {
                    const rowKey = item.material_id ?? item.produto_id;
                    const opcoes = item.opcoes_sge || [];
                    const selectedPid =
                      item.material_id && dailyEscolhas[item.material_id]
                        ? dailyEscolhas[item.material_id]
                        : item.produto_id;
                    return (
                      <TableRow key={rowKey}>
                        <TableCell className="text-xs">
                          {opcoes.length > 1 && item.material_id ? (
                            <Select
                              value={String(selectedPid)}
                              onValueChange={(val) =>
                                setDailyEscolhas((prev) => ({
                                  ...prev,
                                  [item.material_id as number]: Number(val),
                                }))
                              }
                            >
                              <SelectTrigger className="h-8 text-xs min-w-[200px]" aria-label={`Fornecedor SGE para ${item.materiais.join(', ')}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {opcoes.map((op) => (
                                  <SelectItem key={op.produto_id} value={String(op.produto_id)} className="text-xs">
                                    #{op.produto_id} — {op.nome}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className="font-mono">SGE #{item.produto_id}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{item.materiais.join(', ') || '—'}</TableCell>
                        <TableCell className="text-right font-semibold">{item.quantidade}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDailyModal(false)} disabled={isApplyingDaily}>
              Cancelar
            </Button>
            <Button
              onClick={() => void handleConfirmDailyFechamento()}
              disabled={isApplyingDaily || isLoadingDaily || !dailyPreview?.pode_descontar}
            >
              {isApplyingDaily ? 'Descontando no SGE...' : 'Confirmar Desconto do Dia no SGE'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação de Exclusão em Lote */}
      <Dialog open={showBulkDeleteModal} onOpenChange={(open) => !isBulkDeleting && setShowBulkDeleteModal(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir materiais selecionados</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir os <strong>{selectedMaterialIds.length}</strong> materiais selecionados?
              Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBulkDeleteModal(false)} disabled={isBulkDeleting}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={() => void handleConfirmBulkDelete()} disabled={isBulkDeleting}>
              {isBulkDeleting ? 'Excluindo...' : `Excluir (${selectedMaterialIds.length})`}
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
