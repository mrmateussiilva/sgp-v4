import { useState, useEffect, useRef, useMemo, ChangeEvent } from 'react';
import { Plus, Search, Pencil, Trash2, Eye, Upload, Users, ShoppingBag, RefreshCw } from 'lucide-react';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { api } from '../services/api';
import { usePageCacheStore } from '../store/pageCacheStore';
import { ClienteHistoricoModal } from '@/components/ClienteHistoricoModal';

// Lazy load de papaparse
const loadPapa = async () => {
  const module = await import('papaparse');
  return module.default;
};
import {
  BulkClienteImportItem,
  BulkClienteImportResult,
  Cliente,
  CreateClienteRequest,
} from '../types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { InputWithMask } from '@/components/ui/input-mask';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

export default function Clientes() {
  const { toast } = useToast();
  const [syncingOmie, setSyncingOmie] = useState(false);
  
  const clientesCache = usePageCacheStore((state) => state.clientesCache);
  const setClientesCache = usePageCacheStore((state) => state.setClientesCache);

  const [clientes, setClientes] = useState<Cliente[]>(() => clientesCache.clientes);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState(() => clientesCache.searchTerm);
  
  // Modal de criar/editar
  const [showModal, setShowModal] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const [form, setForm] = useState<CreateClienteRequest>({
    nome: '',
    cep: '',
    cidade: '',
    estado: '',
    telefone: '',
    cpf_cnpj: '',
    email: '',
    endereco: '',
    numero: '',
    bairro: '',
    inscricao_estadual: '',
  });
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [salvando, setSalvando] = useState(false);
  
  // Validações em tempo real
  const [erros, setErros] = useState({
    nome: '',
    cep: '',
    cidade: '',
    estado: '',
    telefone: '',
  });
  
  // Modal de visualização e histórico do cliente
  const [showViewModal, setShowViewModal] = useState(false);
  const [clienteParaVisualizar, setClienteParaVisualizar] = useState<Cliente | null>(null);
  const [historicoTab, setHistoricoTab] = useState<'resumo' | 'pedidos' | 'cadastro'>('resumo');
  
  // Modal de exclusão
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [clienteParaExcluir, setClienteParaExcluir] = useState<Cliente | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  // Importação em massa
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [csvRows, setCsvRows] = useState<BulkClienteImportItem[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParseErrors, setCsvParseErrors] = useState<string[]>([]);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importSummary, setImportSummary] = useState<BulkClienteImportResult | null>(null);
  
  // Paginação
  const [currentPage, setCurrentPage] = useState(() => clientesCache.currentPage);
  const itemsPerPage = 10;

  useEffect(() => {
    setClientesCache({ searchTerm, currentPage });
  }, [searchTerm, currentPage, setClientesCache]);

  const nomeInputRef = useRef<HTMLInputElement>(null);

  // Autofocus no campo nome quando o modal abrir
  useEffect(() => {
    if (showModal) {
      const t = setTimeout(() => nomeInputRef.current?.focus(), 100);
      return () => clearTimeout(t);
    }
  }, [showModal]);

  const formatOptionalField = (value?: string | null) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : '-';
  };

  useEffect(() => {
    carregarClientes();
  }, []);

  useEffect(() => {
    const handleSoftRefresh = () => {
      carregarClientes(true);
    };
    window.addEventListener('sgp:soft-refresh', handleSoftRefresh);
    return () => window.removeEventListener('sgp:soft-refresh', handleSoftRefresh);
  }, []);

  const carregarClientes = async (forceRefresh = false) => {
    const cached = usePageCacheStore.getState().clientesCache;
    if (cached.clientes.length === 0) {
      setLoading(true);
    }
    try {
      const lista = await api.getClientes(forceRefresh);
      setClientes(lista);
      setClientesCache({
        clientes: lista,
        lastFetchTime: Date.now(),
      });
    } catch (error) {
      toast({
        title: "Erro",
        description: "Não foi possível carregar os clientes.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const resetImportState = () => {
    setCsvRows([]);
    setCsvFileName('');
    setCsvParseErrors([]);
    setImportSummary(null);
  };

  const handleImportDialogToggle = (open: boolean) => {
    if (!open) {
      resetImportState();
    }
    setImportDialogOpen(open);
  };

  const normalizeCsvValue = (value: unknown): string => {
    if (typeof value === 'string') {
      return value.trim();
    }
    if (typeof value === 'number') {
      return value.toString().trim();
    }
    return '';
  };

  const normalizeOptionalCsvValue = (value: unknown, transform?: (input: string) => string): string | null => {
    const normalized = normalizeCsvValue(value);
    if (!normalized) {
      return null;
    }
    return transform ? transform(normalized) : normalized;
  };

  const handleCsvFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) {
      resetImportState();
      return;
    }

    setCsvFileName(file.name);
    setCsvParseErrors([]);
    setCsvRows([]);
    setImportSummary(null);

    const Papa = await loadPapa();
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.trim().toLowerCase(),
      complete: (result) => {
        const parseErrors = result.errors.map(
          (err) => `Linha ${err.row ?? '?'}: ${err.message}`
        );

        const parsedRows: BulkClienteImportItem[] = [];
        const rowErrors: string[] = [...parseErrors];

        result.data.forEach((row, index) => {
          const linha = index + 2; // considerando linha de cabeçalho
          const nome = normalizeCsvValue(row['nome']);

          if (!nome) {
            rowErrors.push(`Linha ${linha}: campo "nome" é obrigatório.`);
            return;
          }

          const estadoValor = normalizeOptionalCsvValue(row['estado'], (value) => value.toUpperCase());
          if (estadoValor && estadoValor.length !== 2) {
            rowErrors.push(`Linha ${linha}: estado deve ter exatamente 2 letras (ex: SP).`);
            return;
          }

          parsedRows.push({
            nome,
            cep: normalizeOptionalCsvValue(row['cep']),
            cidade: normalizeOptionalCsvValue(row['cidade']),
            estado: estadoValor,
            telefone: normalizeOptionalCsvValue(row['telefone']),
          });
        });

        setCsvRows(parsedRows);
        setCsvParseErrors(rowErrors);
      },
      error: (error) => {
        setCsvParseErrors([`Falha ao ler o arquivo: ${error.message}`]);
        setCsvRows([]);
      },
    });

    // Permitir reprocessar o mesmo arquivo
    event.target.value = '';
  };

  const handleImportClientes = async () => {
    if (csvRows.length === 0) {
      const mensagem = 'Nenhum registro válido encontrado. Verifique o arquivo e tente novamente.';
      setCsvParseErrors((prev) => (
        prev.includes(mensagem) ? prev : [...prev, mensagem]
      ));
      return;
    }

    setImportSummary(null);
    setImportingCsv(true);

    try {
      const resultado = await api.importClientesBulk(csvRows);
      setImportSummary(resultado);

      const sucesso = resultado.imported.length;
      const falhas = resultado.errors.length;

      if (sucesso > 0) {
        toast({
          title: "Importação concluída",
          description: `${sucesso} cliente(s) importado(s) com sucesso.`,
        });
      }

      if (falhas > 0) {
        toast({
          title: "Importação parcial",
          description: `${falhas} linha(s) apresentaram erros e não foram importadas.`,
          variant: "destructive",
        });
      }

      await carregarClientes();
    } catch (error) {
      toast({
        title: "Erro ao importar",
        description: "Não foi possível importar os clientes. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setImportingCsv(false);
    }
  };

  const buscarCep = async (cep: string) => {
    const cepLimpo = cep.replace(/\D/g, '');
    
    if (cepLimpo.length === 0) {
      setErros(prev => ({ ...prev, cep: '' }));
      return;
    }

    if (cepLimpo.length !== 8) {
      setErros(prev => ({ ...prev, cep: 'CEP deve ter 8 dígitos' }));
      return;
    }

    setBuscandoCep(true);
    setErros(prev => ({ ...prev, cep: '' }));
    
    try {
      const response = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await response.json();
      
      if (!data.erro) {
        setForm(prev => ({
          ...prev,
          cidade: data.localidade,
          estado: data.uf,
          endereco: prev.endereco || data.logradouro || '',
          bairro: prev.bairro || data.bairro || '',
        }));
        
        toast({
          title: "CEP encontrado!",
          description: `${data.localidade} - ${data.uf}`,
        });
      } else {
        setErros(prev => ({ ...prev, cep: 'CEP não encontrado' }));
        toast({
          title: "CEP não encontrado",
          description: "Verifique o CEP digitado.",
          variant: "destructive",
        });
      }
    } catch (error) {
      setErros(prev => ({ ...prev, cep: 'Erro ao buscar CEP' }));
    } finally {
      setBuscandoCep(false);
    }
  };

  const validarCampo = (campo: string, valor: string) => {
    let erro = '';

    switch (campo) {
      case 'nome':
        if (!valor.trim()) {
          erro = 'Nome é obrigatório';
        } else if (valor.trim().length < 3) {
          erro = 'Nome deve ter no mínimo 3 caracteres';
        }
        break;
      
      case 'cep': {
        const cepLimpo = valor.replace(/\D/g, '');
        if (!valor.trim()) {
          erro = '';
        } else if (cepLimpo.length !== 8) {
          erro = 'CEP deve ter 8 dígitos';
        }
        break;
      }
      
      case 'cidade':
        erro = '';
        break;
      
      case 'estado':
        if (!valor.trim()) {
          erro = '';
        } else if (!/^[A-Z]{2}$/.test(valor.trim())) {
          erro = 'Estado deve ter 2 letras maiúsculas (ex: SP)';
        }
        break;
      
      case 'telefone': {
        const telLimpo = valor.replace(/\D/g, '');
        if (!valor.trim()) {
          erro = '';
        } else if (telLimpo.length !== 11) {
          erro = 'Telefone deve ter 11 dígitos';
        }
        break;
      }
    }

    setErros(prev => ({ ...prev, [campo]: erro }));
    return erro === '';
  };

  const handleFormChange = (campo: string, valor: string) => {
    const valorNormalizado =
      campo === 'estado' ? valor.toUpperCase() : valor;

    setForm(prev => ({ ...prev, [campo]: valorNormalizado }));
    
    // Validar em tempo real
    if (valorNormalizado) {
      validarCampo(campo, valorNormalizado);
    } else {
      setErros(prev => ({ ...prev, [campo]: '' }));
    }

    // Buscar CEP automaticamente quando completo
    if (campo === 'cep' && valorNormalizado) {
      const cepLimpo = valorNormalizado.replace(/\D/g, '');
      if (cepLimpo.length === 8) {
        buscarCep(valorNormalizado);
      }
    }
  };

  const abrirModal = (cliente?: Cliente) => {
    if (cliente) {
      setForm({
        nome: cliente.nome ?? '',
        cep: cliente.cep ?? '',
        cidade: cliente.cidade ?? '',
        estado: cliente.estado ?? '',
        telefone: cliente.telefone ?? '',
        cpf_cnpj: cliente.cpf_cnpj ?? '',
        email: cliente.email ?? '',
        endereco: cliente.endereco ?? '',
        numero: cliente.numero ?? '',
        bairro: cliente.bairro ?? '',
        inscricao_estadual: cliente.inscricao_estadual ?? '',
      });
      setEditando(cliente.id);
    } else {
      setForm({
        nome: '',
        cep: '',
        cidade: '',
        estado: '',
        telefone: '',
        cpf_cnpj: '',
        email: '',
        endereco: '',
        numero: '',
        bairro: '',
        inscricao_estadual: '',
      });
      setEditando(null);
    }
    setErros({ nome: '', cep: '', cidade: '', estado: '', telefone: '' });
    setShowModal(true);
  };

  // Atalho Ctrl+Shift+N para novo cliente (após abrirModal para evitar hoisting)
  const clienteShortcuts = useMemo(() => [
    {
      key: 'n',
      ctrl: true,
      shift: true,
      action: () => abrirModal(),
      description: 'Novo cliente',
      enabled: !showModal,
    },
  ], [showModal]);
  useKeyboardShortcuts(clienteShortcuts);

  const salvarCliente = async () => {
    // Validar todos os campos
    const nomeValido = validarCampo('nome', form.nome);
    const cepValido = validarCampo('cep', form.cep ?? '');
    const cidadeValida = validarCampo('cidade', form.cidade ?? '');
    const estadoValido = validarCampo('estado', form.estado ?? '');
    const telefoneValido = validarCampo('telefone', form.telefone ?? '');

    if (!nomeValido || !cepValido || !cidadeValida || !estadoValido || !telefoneValido) {
      toast({
        title: "Erro de validação",
        description: "Corrija os erros antes de salvar.",
        variant: "destructive",
      });
      return;
    }

    setSalvando(true);

    try {
      if (editando) {
        await api.updateCliente({
          id: editando,
          ...form
        });
        
        toast({
          title: "Cliente atualizado!",
          description: "Cliente atualizado com sucesso!",
        });
      } else {
        await api.createCliente(form);
        
        toast({
          title: "Cliente cadastrado!",
          description: "Cliente cadastrado com sucesso!",
        });
      }
      
      setShowModal(false);
      setForm({ nome: '', cep: '', cidade: '', estado: '', telefone: '' });
      setEditando(null);
      
      // Recarregar lista do banco
      await carregarClientes();
    } catch (error) {
      toast({
        title: "Erro",
        description: "Não foi possível salvar o cliente.",
        variant: "destructive",
      });
    } finally {
      setSalvando(false);
    }
  };

  const confirmarExclusao = async () => {
    if (!clienteParaExcluir) return;

    setExcluindo(true);

    try {
      await api.deleteCliente(clienteParaExcluir.id);
      
      toast({
        title: "Cliente excluído!",
        description: "Cliente excluído com sucesso!",
      });
      
      setShowDeleteModal(false);
      setClienteParaExcluir(null);
      
      // Recarregar lista do banco
      await carregarClientes();
    } catch (error) {
      toast({
        title: "Erro",
        description: "Não foi possível excluir o cliente.",
        variant: "destructive",
      });
    } finally {
      setExcluindo(false);
    }
  };

  // Filtrar clientes
  const searchTermLower = searchTerm.toLowerCase();
  const clientesFiltrados = clientes.filter((cliente) => {
    const nomeMatch = cliente.nome?.toLowerCase().includes(searchTermLower);
    const cidadeMatch = (cliente.cidade ?? '').toLowerCase().includes(searchTermLower);
    const telefoneMatch = (cliente.telefone ?? '').includes(searchTerm);
    return Boolean(nomeMatch || cidadeMatch || telefoneMatch);
  });

  // Paginação
  const totalPages = Math.ceil(clientesFiltrados.length / itemsPerPage);
  const clientesPaginados = clientesFiltrados.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Clientes</h1>
          <p className="text-muted-foreground">Gerencie os clientes do sistema</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="outline"
            onClick={async () => {
              if (syncingOmie) return;
              setSyncingOmie(true);
              try {
                const res = await api.sincronizarClientesOmie();
                await carregarClientes(true);
                toast({
                  title: 'Clientes sincronizados com o Omie',
                  description: `${res.atualizados} atualizado(s) com CPF/CNPJ/endereço e ${res.criados} importado(s) (${res.total_omie} no Omie).`,
                });
              } catch (err: unknown) {
                const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
                toast({
                  title: 'Não foi possível sincronizar com o Omie',
                  description: typeof detail === 'string' ? detail : 'Verifique sua conexão e as credenciais do Omie.',
                  variant: 'destructive',
                });
              } finally {
                setSyncingOmie(false);
              }
            }}
            disabled={syncingOmie}
            aria-label="Sincronizar com Omie"
            className="gap-2"
          >
            <RefreshCw className={cn('h-4 w-4', syncingOmie && 'animate-spin')} />
            {syncingOmie ? 'Sincronizando Omie...' : 'Sincronizar com Omie'}
          </Button>
          <Button
            variant="outline"
            onClick={() => handleImportDialogToggle(true)}
            aria-label="Importar CSV"
            className="gap-2"
          >
            <Upload className="h-4 w-4" />
            Importar CSV
          </Button>
          <Button
            onClick={() => abrirModal()}
            className="gap-2"
            title="Novo cliente (Ctrl+Shift+N)"
            aria-label="Novo cliente"
          >
            <Plus className="h-4 w-4" />
            Novo Cliente
          </Button>
        </div>
      </div>

      {/* Busca */}
      <Card className="border-l-4 border-l-blue-500 shadow-md">
        <CardHeader className="bg-gradient-to-r from-blue-50 to-blue-100/50">
          <CardTitle className="text-blue-900">Buscar Clientes</CardTitle>
          <CardDescription>Pesquise por nome, cidade ou telefone</CardDescription>
        </CardHeader>
        <CardContent className="pt-4 bg-blue-50/20">
          <div className="relative">
            <Label htmlFor="clientes-search" className="sr-only">
              Buscar clientes
            </Label>
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              id="clientes-search"
              placeholder="Digite para buscar..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 bg-white border-blue-200"
            />
          </div>
        </CardContent>
      </Card>

      {/* Tabela de Clientes */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[80px]">ID</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead className="w-[120px]">CEP</TableHead>
                  <TableHead>Cidade</TableHead>
                  <TableHead className="w-[60px]">UF</TableHead>
                  <TableHead className="w-[150px]">Telefone</TableHead>
                  <TableHead className="text-right w-[120px]">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <>
                    {[...Array(5)].map((_, i) => (
                      <TableRow key={i}>
                        <TableCell><Skeleton className="h-5 w-8" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-8" /></TableCell>
                        <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                        <TableCell><Skeleton className="h-8 w-20 ml-auto" /></TableCell>
                      </TableRow>
                    ))}
                  </>
                ) : clientesPaginados.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-12">
                      <div className="flex flex-col items-center gap-3">
                        <Users className="h-12 w-12 text-muted-foreground" />
                        <p className="font-medium text-foreground">
                          {searchTerm ? 'Nenhum cliente encontrado' : 'Nenhum cliente cadastrado'}
                        </p>
                        <p className="text-sm text-muted-foreground max-w-sm">
                          {searchTerm ? 'Tente outro termo de busca.' : 'Cadastre o primeiro cliente para começar.'}
                        </p>
                        {!searchTerm && (
                          <Button onClick={() => abrirModal()} className="gap-2 mt-1">
                            <Plus className="h-4 w-4" />
                            Cadastrar cliente
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  clientesPaginados.map((cliente) => (
                    <TableRow key={cliente.id} className="hover:bg-muted/50">
                      <TableCell className="font-medium">#{cliente.id}</TableCell>
                      <TableCell className="font-medium">{cliente.nome}</TableCell>
                      <TableCell>{formatOptionalField(cliente.cep)}</TableCell>
                      <TableCell>{formatOptionalField(cliente.cidade)}</TableCell>
                      <TableCell className="font-semibold">
                        {formatOptionalField(cliente.estado)}
                      </TableCell>
                      <TableCell>{formatOptionalField(cliente.telefone)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            title="O que o cliente pede & histórico de produtos"
                            aria-label={`Ver histórico de pedidos e produtos de ${cliente.nome}`}
                            onClick={() => {
                              setClienteParaVisualizar(cliente);
                              setHistoricoTab('resumo');
                              setShowViewModal(true);
                            }}
                            className="h-8 w-8 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                          >
                            <ShoppingBag className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Visualizar cliente ${cliente.nome}`}
                            title="Visualizar detalhes do cliente"
                            onClick={() => {
                              setClienteParaVisualizar(cliente);
                              setHistoricoTab('cadastro');
                              setShowViewModal(true);
                            }}
                            className="h-8 w-8 text-slate-600 hover:text-slate-700"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Editar cliente ${cliente.nome}`}
                            onClick={() => abrirModal(cliente)}
                            className="h-8 w-8"
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Excluir cliente ${cliente.nome}`}
                            onClick={() => {
                              setClienteParaExcluir(cliente);
                              setShowDeleteModal(true);
                            }}
                            className="h-8 w-8 text-destructive hover:text-destructive"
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
          </div>
        </CardContent>
      </Card>

      {/* Paginação */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Mostrando {(currentPage - 1) * itemsPerPage + 1} a {Math.min(currentPage * itemsPerPage, clientesFiltrados.length)} de {clientesFiltrados.length} clientes
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
            >
              Anterior
            </Button>
            <span className="flex items-center px-3 text-sm">
              Página {currentPage} de {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}

      {/* Modal de Importação */}
      <Dialog open={importDialogOpen} onOpenChange={handleImportDialogToggle}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Importar clientes via CSV</DialogTitle>
            <DialogDescription>
              O arquivo deve conter cabeçalhos <code>nome</code>, <code>cep</code>, <code>cidade</code>, <code>estado</code> e <code>telefone</code>.
              Apenas o campo nome é obrigatório.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="csvFile">Importar arquivo CSV</Label>
              <Input
                id="csvFile"
                type="file"
                accept=".csv"
                onChange={handleCsvFileChange}
              />
              {csvFileName && (
                <p className="text-sm text-muted-foreground">
                  Arquivo selecionado: <span className="font-medium">{csvFileName}</span>
                </p>
              )}
            </div>

            {csvParseErrors.length > 0 && (
              <div className="bg-destructive/10 border border-destructive/30 rounded-md p-3 text-sm text-destructive max-h-40 overflow-y-auto space-y-1">
                {csvParseErrors.map((erro, index) => (
                  <p key={`${erro}-${index}`}>{erro}</p>
                ))}
              </div>
            )}

            {csvRows.length > 0 && (
              <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-2">
                <p>
                  <span className="font-semibold">{csvRows.length}</span> linha(s) preparada(s) para importação.
                </p>
                {!importSummary && (
                  <p className="text-muted-foreground">
                    Revise as mensagens acima antes de confirmar a importação.
                  </p>
                )}
                {importSummary && (
                  <div className="space-y-1">
                    <p>
                      Importados com sucesso:{' '}
                      <span className="font-semibold">{importSummary.imported.length}</span>
                    </p>
                    <p>
                      Linhas com erro:{' '}
                      <span className="font-semibold">{importSummary.errors.length}</span>
                    </p>
                  </div>
                )}
              </div>
            )}

            {importSummary && importSummary.errors.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-md p-3 text-sm text-amber-900 max-h-48 overflow-y-auto space-y-1">
                {importSummary.errors.map((erro) => (
                  <p key={`${erro.index}-${erro.message}`}>
                    Linha {erro.index + 2}{erro.nome ? ` (${erro.nome})` : ''}: {erro.message}
                  </p>
                ))}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleImportDialogToggle(false)}
              disabled={importingCsv}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleImportClientes}
              disabled={importingCsv || csvRows.length === 0}
            >
              {importingCsv ? 'Importando...' : 'Importar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Criar/Editar Cliente */}
      <Dialog open={showModal} onOpenChange={(open) => {
        setShowModal(open);
        if (!open) {
          setErros({ nome: '', cep: '', cidade: '', estado: '', telefone: '' });
        }
      }}>
        <DialogContent
          className="sm:max-w-[550px]"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
              e.preventDefault();
              salvarCliente();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl">
              {editando ? 'Editar Cliente' : 'Novo Cliente'}
            </DialogTitle>
            <DialogDescription>
              {editando ? 'Atualize os dados do cliente' : 'Preencha os dados do novo cliente'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Nome */}
            <div className="space-y-2">
              <Label htmlFor="nome" className="font-medium">
                Nome Completo *
              </Label>
              <Input
                ref={nomeInputRef}
                id="nome"
                value={form.nome}
                onChange={(e) => handleFormChange('nome', e.target.value)}
                onBlur={() => validarCampo('nome', form.nome)}
                placeholder="Digite o nome completo"
                className={cn(
                  "bg-white",
                  erros.nome && "border-destructive focus-visible:ring-destructive"
                )}
              />
              {erros.nome && (
                <p className="text-sm text-destructive">{erros.nome}</p>
              )}
            </div>

            {/* CEP */}
            <div className="space-y-2">
              <Label htmlFor="cep" className="font-medium">CEP</Label>
              <div className="flex gap-2">
                <div className="flex-1">
                  <InputWithMask
                    id="cep"
                    mask="99999-999"
                    value={form.cep ?? ''}
                    onChange={(e) => handleFormChange('cep', e.target.value)}
                    onBlur={() => validarCampo('cep', form.cep ?? '')}
                    placeholder="00000-000"
                    className={cn(
                      "bg-white",
                      erros.cep && "border-destructive"
                    )}
                  />
                  {erros.cep && (
                    <p className="text-sm text-destructive mt-1">{erros.cep}</p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => buscarCep(form.cep ?? '')}
                  disabled={buscandoCep}
                  className="min-w-[100px]"
                >
                  {buscandoCep ? 'Buscando...' : 'Buscar CEP'}
                </Button>
              </div>
            </div>

            {/* Cidade e Estado */}
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2 space-y-2">
                <Label htmlFor="cidade" className="font-medium">Cidade</Label>
                <Input
                  id="cidade"
                  value={form.cidade ?? ''}
                  onChange={(e) => handleFormChange('cidade', e.target.value)}
                  onBlur={() => validarCampo('cidade', form.cidade ?? '')}
                  placeholder="São Paulo"
                  className={cn(
                    "bg-white",
                    erros.cidade && "border-destructive"
                  )}
                />
                {erros.cidade && (
                  <p className="text-sm text-destructive">{erros.cidade}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="estado" className="font-medium">UF</Label>
                <Input
                  id="estado"
                  value={form.estado ?? ''}
                  onChange={(e) => handleFormChange('estado', e.target.value.toUpperCase())}
                  onBlur={() => validarCampo('estado', form.estado ?? '')}
                  placeholder="SP"
                  maxLength={2}
                  className={cn(
                    "bg-white uppercase",
                    erros.estado && "border-destructive"
                  )}
                />
                {erros.estado && (
                  <p className="text-sm text-destructive">{erros.estado}</p>
                )}
              </div>
            </div>

            {/* Telefone */}
            <div className="space-y-2">
              <Label htmlFor="telefone" className="font-medium">Telefone</Label>
              <InputWithMask
                id="telefone"
                mask="(99) 99999-9999"
                value={form.telefone ?? ''}
                onChange={(e) => handleFormChange('telefone', e.target.value)}
                onBlur={() => validarCampo('telefone', form.telefone ?? '')}
                placeholder="(00) 00000-0000"
                className={cn(
                  "bg-white",
                  erros.telefone && "border-destructive"
                )}
              />
              {erros.telefone && (
                <p className="text-sm text-destructive">{erros.telefone}</p>
              )}
            </div>

            {/* Dados Fiscais (Omie NF-e) */}
            <div className="pt-2 border-t space-y-3">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Dados Fiscais (Opcional — para NF-e no Omie)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cpf_cnpj" className="text-xs">CPF / CNPJ</Label>
                  <Input
                    id="cpf_cnpj"
                    value={form.cpf_cnpj ?? ''}
                    onChange={(e) => handleFormChange('cpf_cnpj', e.target.value)}
                    placeholder="000.000.000-00 ou CNPJ"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs">E-mail (NF-e)</Label>
                  <Input
                    id="email"
                    type="email"
                    value={form.email ?? ''}
                    onChange={(e) => handleFormChange('email', e.target.value)}
                    placeholder="contato@empresa.com"
                    className="bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="endereco" className="text-xs">Endereço</Label>
                  <Input
                    id="endereco"
                    value={form.endereco ?? ''}
                    onChange={(e) => handleFormChange('endereco', e.target.value)}
                    placeholder="Rua / Avenida"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="numero" className="text-xs">Número</Label>
                  <Input
                    id="numero"
                    value={form.numero ?? ''}
                    onChange={(e) => handleFormChange('numero', e.target.value)}
                    placeholder="123"
                    className="bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="bairro" className="text-xs">Bairro</Label>
                  <Input
                    id="bairro"
                    value={form.bairro ?? ''}
                    onChange={(e) => handleFormChange('bairro', e.target.value)}
                    placeholder="Centro"
                    className="bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inscricao_estadual" className="text-xs">Inscrição Estadual</Label>
                  <Input
                    id="inscricao_estadual"
                    value={form.inscricao_estadual ?? ''}
                    onChange={(e) => handleFormChange('inscricao_estadual', e.target.value)}
                    placeholder="Opcional"
                    className="bg-white"
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setShowModal(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarCliente} disabled={salvando}>
              {salvando ? 'Salvando...' : (editando ? 'Atualizar' : 'Cadastrar')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Histórico, Produtos e Detalhes do Cliente */}
      <ClienteHistoricoModal
        cliente={clienteParaVisualizar}
        isOpen={showViewModal}
        onClose={() => {
          setShowViewModal(false);
          setClienteParaVisualizar(null);
        }}
        defaultTab={historicoTab}
      />

      {/* Modal de Exclusão */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar Exclusão</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir o cliente <strong>{clienteParaExcluir?.nome}</strong>?
              Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setShowDeleteModal(false)}
              disabled={excluindo}
            >
              Cancelar
            </Button>
            <Button 
              variant="destructive" 
              onClick={confirmarExclusao}
              disabled={excluindo}
            >
              {excluindo ? 'Excluindo...' : 'Excluir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
