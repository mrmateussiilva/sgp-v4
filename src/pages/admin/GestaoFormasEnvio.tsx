import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Edit, Trash2, Truck, ArrowLeft, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { useAuthStore } from '../../store/authStore';
import {
  getFormasEnvio,
  createFormaEnvio,
  updateFormaEnvio,
  deleteFormaEnvio,
  getOmieTransportadoras,
  sincronizarTransportadorasOmie,
  FormaEnvioEntity,
} from '../../services/api';
type FormaEnvio = FormaEnvioEntity;

export default function GestaoFormasEnvio() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [formas, setFormas] = useState<FormaEnvio[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [formaToDelete, setFormaToDelete] = useState<FormaEnvio | null>(null);
  const [syncingOmie, setSyncingOmie] = useState(false);
  const [omieTransportadoras, setOmieTransportadoras] = useState<
    Array<{ codigo_transportadora: number; nome: string; razao_social?: string; cnpj?: string; cidade?: string; estado?: string }>
  >([]);
  const sessionToken = useAuthStore((state) => state.sessionToken);

  const [form, setForm] = useState({
    id: 0,
    nome: '',
    valor: '0,00',
    prazo_dias: '0',
    ativo: true,
    observacao: '',
    omie_transportadora_id: null as number | null,
    cnpj: '',
    razao_social: '',
    cidade: '',
    estado: '',
  });

  useEffect(() => {
    loadFormas();
    getOmieTransportadoras()
      .then((res) => setOmieTransportadoras(res.transportadoras || []))
      .catch(() => setOmieTransportadoras([]));
  }, []);

  const loadFormas = async () => {
    setIsLoading(true);
    try {
      if (!sessionToken) {
        navigate('/login');
        return;
      }

      const data = await getFormasEnvio(sessionToken);
      setFormas(data);
    } catch (error) {
      toast({
        title: 'Erro',
        description: 'Não foi possível carregar as formas de envio.',
        variant: 'destructive',
      });

    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenModal = (forma?: FormaEnvio) => {
    if (forma) {
      setIsEditing(true);
      setForm({
        id: forma.id,
        nome: forma.nome,
        valor: Number(forma.valor).toFixed(2).replace('.', ','),
        prazo_dias: forma.prazo_dias.toString(),
        ativo: forma.ativo,
        observacao: forma.observacao || '',
        omie_transportadora_id: forma.omie_transportadora_id ?? null,
        cnpj: forma.cnpj || '',
        razao_social: forma.razao_social || '',
        cidade: forma.cidade || '',
        estado: forma.estado || '',
      });
    } else {
      setIsEditing(false);
      setForm({
        id: 0,
        nome: '',
        valor: '0,00',
        prazo_dias: '0',
        ativo: true,
        observacao: '',
        omie_transportadora_id: null,
        cnpj: '',
        razao_social: '',
        cidade: '',
        estado: '',
      });
    }
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setForm({
      id: 0,
      nome: '',
      valor: '0,00',
      prazo_dias: '0',
      ativo: true,
      observacao: '',
      omie_transportadora_id: null,
      cnpj: '',
      razao_social: '',
      cidade: '',
      estado: '',
    });
  };

  const handleChange = (field: string, value: any) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async () => {
    if (!form.nome.trim()) {
      toast({
        title: 'Atenção',
        description: 'Nome da forma de envio é obrigatório.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    try {
      const valor = parseFloat(form.valor.replace(',', '.')) || 0;
      const prazo = parseInt(form.prazo_dias) || 0;

      if (isEditing) {
        if (!sessionToken) {
          navigate('/login');
          return;
        }

        await updateFormaEnvio(sessionToken, {
          id: form.id,
          nome: form.nome,
          valor,
          prazo_dias: prazo,
          ativo: form.ativo,
          observacao: form.observacao || null,
          omie_transportadora_id: form.omie_transportadora_id,
          cnpj: form.cnpj || null,
          razao_social: form.razao_social || null,
          cidade: form.cidade || null,
          estado: form.estado || null,
        });
        toast({
          title: 'Sucesso',
          description: 'Forma de envio atualizada com sucesso!',
        });
      } else {
        if (!sessionToken) {
          navigate('/login');
          return;
        }

        await createFormaEnvio(sessionToken, {
          nome: form.nome,
          valor,
          prazo_dias: prazo,
          ativo: form.ativo,
          observacao: form.observacao || null,
          omie_transportadora_id: form.omie_transportadora_id,
          cnpj: form.cnpj || null,
          razao_social: form.razao_social || null,
          cidade: form.cidade || null,
          estado: form.estado || null,
        });
        toast({
          title: 'Sucesso',
          description: 'Forma de envio cadastrada com sucesso!',
        });
      }

      handleCloseModal();
      loadFormas();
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
    if (!formaToDelete) return;

    setIsLoading(true);
    try {
      if (!sessionToken) {
        navigate('/login');
        return;
      }

      await deleteFormaEnvio(sessionToken, formaToDelete.id);
      toast({
        title: 'Sucesso',
        description: 'Forma de envio excluída com sucesso!',
      });
      setShowDeleteModal(false);
      setFormaToDelete(null);
      loadFormas();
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

  const filteredFormas = formas.filter(forma =>
    forma.nome.toLowerCase().includes(searchTerm.toLowerCase())
  );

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
            <Truck className="h-8 w-8 text-primary" />
            Gestão de Formas de Envio
          </h1>
          <p className="text-muted-foreground">Configure formas de envio e vincule transportadoras do Omie</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={syncingOmie}
            onClick={async () => {
              setSyncingOmie(true);
              try {
                const res = await sincronizarTransportadorasOmie();
                await loadFormas();
                getOmieTransportadoras()
                  .then((r) => setOmieTransportadoras(r.transportadoras || []))
                  .catch(() => {});
                toast({
                  title: 'Transportadoras sincronizadas com o Omie',
                  description: `${res.atualizadas} vinculada(s)/atualizada(s) e ${res.criadas} importada(s) (${res.total_omie} no Omie).`,
                });
              } catch (err: any) {
                const detail = err?.response?.data?.detail;
                toast({
                  title: 'Falha ao sincronizar com o Omie',
                  description: typeof detail === 'string' ? detail : 'Verifique a conexão e as credenciais do Omie.',
                  variant: 'destructive',
                });
              } finally {
                setSyncingOmie(false);
              }
            }}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${syncingOmie ? 'animate-spin' : ''}`} />
            {syncingOmie ? 'Sincronizando Omie...' : 'Sincronizar Transportadoras (Omie)'}
          </Button>
          <Button onClick={() => handleOpenModal()} className="gap-2">
            <Plus className="h-4 w-4" />
            Nova Forma de Envio
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Search className="h-5 w-5 text-muted-foreground" />
            <Input
              placeholder="Buscar forma de envio..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="max-w-sm"
            />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading && formas.length === 0 ? (
            <div className="text-center py-8">Carregando...</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Vínculo Omie / CNPJ</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead className="text-center">Prazo (dias)</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredFormas.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground">
                      Nenhuma forma de envio encontrada
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredFormas.map((forma) => (
                    <TableRow key={forma.id}>
                      <TableCell className="font-medium">{forma.nome}</TableCell>
                      <TableCell className="text-xs">
                        {forma.omie_transportadora_id ? (
                          <div className="space-y-0.5">
                            <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800 text-[11px]">
                              Omie #{forma.omie_transportadora_id}
                            </Badge>
                            {(forma.cnpj || forma.cidade) && (
                              <div className="text-muted-foreground text-[11px]">
                                {forma.cnpj ? `CNPJ: ${forma.cnpj}` : ''}
                                {forma.cidade ? ` • ${forma.cidade}/${forma.estado || ''}` : ''}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">— Sem vínculo —</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        R$ {Number(forma.valor).toFixed(2).replace('.', ',')}
                      </TableCell>
                      <TableCell className="text-center">{forma.prazo_dias} dias</TableCell>
                      <TableCell className="text-center">
                        {forma.ativo ? (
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
                            onClick={() => handleOpenModal(forma)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-destructive hover:bg-destructive hover:text-white"
                            onClick={() => {
                              setFormaToDelete(forma);
                              setShowDeleteModal(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Modal de Cadastro/Edição */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Editar Forma de Envio' : 'Nova Forma de Envio'}</DialogTitle>
            <DialogDescription>
              {isEditing ? 'Atualize' : 'Cadastre'} as informações da forma de envio
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="nome">Nome *</Label>
              <Input
                id="nome"
                value={form.nome}
                onChange={(e) => handleChange('nome', e.target.value)}
                placeholder="Ex: Entrega Expressa"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="valor">Valor (R$)</Label>
                <Input
                  id="valor"
                  value={form.valor}
                  onChange={(e) => handleChange('valor', e.target.value)}
                  placeholder="0,00"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="prazo">Prazo (dias)</Label>
                <Input
                  id="prazo"
                  type="number"
                  value={form.prazo_dias}
                  onChange={(e) => handleChange('prazo_dias', e.target.value)}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="omie-transp">Transportadora vinculada no Omie (NF-e)</Label>
              <select
                id="omie-transp"
                value={form.omie_transportadora_id ?? ''}
                onChange={(e) => {
                  const val = e.target.value ? Number(e.target.value) : null;
                  const tr = val ? omieTransportadoras.find((t) => t.codigo_transportadora === val) : undefined;
                  setForm((prev) => ({
                    ...prev,
                    omie_transportadora_id: val,
                    cnpj: tr?.cnpj || (val ? prev.cnpj : ''),
                    razao_social: tr?.razao_social || (val ? prev.razao_social : ''),
                    cidade: tr?.cidade || (val ? prev.cidade : ''),
                    estado: tr?.estado || (val ? prev.estado : ''),
                  }));
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">— Nenhuma transportadora vinculada —</option>
                {omieTransportadoras.map((tr) => (
                  <option key={tr.codigo_transportadora} value={tr.codigo_transportadora}>
                    {tr.nome} {tr.cnpj ? `(CNPJ ${tr.cnpj})` : ''}
                  </option>
                ))}
              </select>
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
                Forma de envio ativa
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

      {/* Modal de Confirmação de Exclusão */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir a forma de envio "{formaToDelete?.nome}"?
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
