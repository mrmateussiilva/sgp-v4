import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Edit, Trash2, Package, ArrowLeft, AlertTriangle, ArrowUpDown } from 'lucide-react';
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

type StockFilter = 'all' | 'low' | 'zero';

const parseDecimalInput = (raw: string): number => {
  const normalized = raw.trim().replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
};

const TIPOS_MATERIAL = ['TECIDO', 'LONA', 'TOTEM', 'PAPEL', 'ADESIVO', 'FILAMENTO'];

export default function GestaoMateriais() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [materiais, setMateriais] = useState<Material[]>([]);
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

      const data = await getMateriais(sessionToken);
      setMateriais(data);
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

  const stockCounts = materiais.reduce(
    (acc, m) => {
      if (!m.ativo) return acc;
      const saldo = Number(m.estoque_metros ?? 0);
      const minimo = Number(m.estoque_minimo ?? 0);
      if (saldo <= 1e-9) acc.zero += 1;
      else if (minimo > 0 && saldo <= minimo + 1e-9) acc.low += 1;
      return acc;
    },
    { zero: 0, low: 0 }
  );

  const filteredMateriais = materiais.filter((material) => {
    const matchesSearch =
      material.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      material.tipo.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;

    const saldo = Number(material.estoque_metros ?? 0);
    const minimo = Number(material.estoque_minimo ?? 0);
    if (stockFilter === 'zero') return material.ativo && saldo <= 1e-9;
    if (stockFilter === 'low') return material.ativo && (saldo <= 1e-9 || (minimo > 0 && saldo <= minimo + 1e-9));
    return true;
  });

  return (
    <div className="space-y-4 p-6">
      <Button
        variant="ghost"
        onClick={() => navigate('/dashboard/admin')}
        className="gap-2 mb-4"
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
          <p className="text-muted-foreground">Gerencie materiais, tecidos e lonas</p>
        </div>
        <Button onClick={() => handleOpenModal()} className="gap-2">
          <Plus className="h-4 w-4" />
          Novo Material
        </Button>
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
                    <TableCell colSpan={7} className="text-center text-muted-foreground">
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
                          {material.sge_produto_id ? (
                            <Badge variant="secondary" className="text-[10px]">
                              SGE #{material.sge_produto_id}
                            </Badge>
                          ) : null}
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
