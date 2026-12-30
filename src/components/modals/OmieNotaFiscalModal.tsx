import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Tag,
} from 'lucide-react';
import { OrderWithItems } from '@/types';
import { api } from '@/services/api';
import { trackAction } from '@/services/telemetryService';
import type { OmieNotaFiscalPreview, OmieNotaFiscalStatus, OmieProduto } from '@/api/endpoints/orders';
import type { OmieClienteResumo } from '@/api/endpoints/customers';
import { useToast } from '@/hooks/use-toast';
import { PrintPreviewModal } from '@/components/PrintPreviewModal';
import { useOmieDanfePrint } from '@/hooks/useOmieDanfePrint';

const TIPO_OMIE_PREFIX: Record<string, string> = {
  painel: 'p01',
  totem: 't01',
  lona: 'l01',
  adesivo: 'a01',
};

function matchOmieProdutoForTipo(
  tipoProducao: string | null | undefined,
  produtos: OmieProduto[]
): OmieProduto | undefined {
  if (!tipoProducao || produtos.length === 0) return undefined;
  const norm = tipoProducao.trim().toLowerCase();
  const preferredCode = TIPO_OMIE_PREFIX[norm];
  if (preferredCode) {
    const byCode = produtos.find((p) => p.codigo.trim().toLowerCase() === preferredCode);
    if (byCode) return byCode;
  }
  return produtos.find((p) => p.descricao.toLowerCase().includes(norm));
}

interface OmieNotaFiscalModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: OrderWithItems | null;
  onStatusUpdated?: (orderId: number, status: OmieNotaFiscalStatus) => void;
}

export const OmieNotaFiscalModal: React.FC<OmieNotaFiscalModalProps> = ({
  isOpen,
  onClose,
  order,
  onStatusUpdated,
}) => {
  const { toast } = useToast();
  const {
    danfeLoading,
    etiquetaLoading,
    danfePreviewOpen,
    danfePdfBlob,
    danfeTitle,
    danfeFilename,
    openDanfePreview,
    openDanfeEtiquetaDirect,
    closeDanfePreview,
  } = useOmieDanfePrint();
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [consulting, setConsulting] = useState(false);
  const [nfStatus, setNfStatus] = useState<OmieNotaFiscalStatus | null>(null);
  const [clienteFiscal, setClienteFiscal] = useState<OmieNotaFiscalPreview['cliente_fiscal']>({
    nome: '',
    cpf_cnpj: '',
    email: '',
    cep: '',
    cidade: '',
    estado: '',
    endereco: '',
    numero: '',
    bairro: '',
    inscricao_estadual: '',
    telefone: '',
  });
  const [itens, setItens] = useState<OmieNotaFiscalPreview['itens']>([]);
  const [valorFrete, setValorFrete] = useState('0');
  const [dadosAdicionais, setDadosAdicionais] = useState('');
  const [numeroPedidoCliente, setNumeroPedidoCliente] = useState('');
  const [faturarAgora, setFaturarAgora] = useState(false);
  const [camposFaltantes, setCamposFaltantes] = useState<string[]>([]);
  const [omieProdutos, setOmieProdutos] = useState<OmieProduto[]>([]);
  const [omieProdutosOffline, setOmieProdutosOffline] = useState(false);
  const [showOmieCliSearch, setShowOmieCliSearch] = useState(false);
  const [omieCliQuery, setOmieCliQuery] = useState('');
  const [omieCliLoading, setOmieCliLoading] = useState(false);
  const [omieCliResults, setOmieCliResults] = useState<OmieClienteResumo[]>([]);
  const [omieTransportadoras, setOmieTransportadoras] = useState<
    Array<{ codigo_transportadora: number; nome: string; razao_social?: string; cnpj?: string; cidade?: string; estado?: string }>
  >([]);
  const [transporte, setTransporte] = useState<NonNullable<OmieNotaFiscalPreview['transporte']>>({
    codigo_transportadora: null,
    modalidade: '0',
    quantidade_volumes: 1,
    especie_volumes: 'VOLUME',
    peso_bruto: 0,
    peso_liquido: 0,
    forma_envio_pedido: '',
  });

  useEffect(() => {
    if (!isOpen || !order?.id) return;
    let active = true;
    setLoading(true);
    Promise.all([
      api.getOmieNfPreview(order.id),
      api.getOmieProdutos ? api.getOmieProdutos().catch(() => null) : Promise.resolve(null),
      api.getOmieTransportadoras ? api.getOmieTransportadoras().catch(() => null) : Promise.resolve(null),
    ])
      .then(([prev, prodsRes, transpRes]) => {
        if (!active) return;
        const prods = prodsRes?.produtos || [];
        const transps = transpRes?.transportadoras || [];
        setOmieProdutos(prods);
        setOmieProdutosOffline(Boolean(prodsRes?.offline));
        setOmieTransportadoras(transps);

        const enrichedItens = prev.itens.map((it) => {
          if (it.codigo_produto) return it;
          const matched = matchOmieProdutoForTipo(it.tipo_producao, prods);
          if (!matched) return it;
          return {
            ...it,
            codigo_produto: matched.codigo_produto,
            ncm: matched.ncm || it.ncm,
            cfop: matched.cfop || it.cfop,
          };
        });

        const baseTr: NonNullable<OmieNotaFiscalPreview['transporte']> = prev.transporte || {
          codigo_transportadora: null,
          modalidade: Number(prev.valor_frete ?? 0) > 0 ? '0' : '9',
          quantidade_volumes: 1,
          especie_volumes: 'VOLUME',
          peso_bruto: 0,
          peso_liquido: 0,
          forma_envio_pedido: order.forma_envio || '',
        };
        if (!baseTr.codigo_transportadora && baseTr.forma_envio_pedido && transps.length > 0) {
          const fNorm = baseTr.forma_envio_pedido.trim().toLowerCase();
          const matchedTr = transps.find(
            (t) =>
              t.nome.trim().toLowerCase() === fNorm ||
              (t.razao_social || '').trim().toLowerCase() === fNorm ||
              t.nome.trim().toLowerCase().includes(fNorm) ||
              fNorm.includes(t.nome.trim().toLowerCase())
          );
          if (matchedTr) {
            baseTr.codigo_transportadora = matchedTr.codigo_transportadora;
            if (baseTr.modalidade === '9') {
              baseTr.modalidade = '0';
            }
          }
        }

        setNfStatus(prev.nf);
        setClienteFiscal(prev.cliente_fiscal);
        setItens(enrichedItens);
        setValorFrete(String(prev.valor_frete ?? 0));
        setTransporte(baseTr);
        setDadosAdicionais(prev.dados_adicionais_nf || '');
        setNumeroPedidoCliente(
          prev.numero_pedido_cliente || prev.pedido_numero || order.numero || String(order.id)
        );
        setFaturarAgora(Boolean(prev.auto_faturar_default));
        setCamposFaltantes(prev.campos_faltantes || []);
      })
      .catch(() => {
        if (!active) return;
        toast({
          title: 'Erro ao carregar prévia da NF-e',
          description: 'Não foi possível buscar os dados fiscais do pedido.',
          variant: 'destructive',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, order?.id, toast]);

  const subtotalItens = useMemo(
    () =>
      itens.reduce(
        (acc, it) => acc + Number(it.quantidade || 0) * Number(it.valor_unitario || 0),
        0
      ),
    [itens]
  );
  const freteNum = Math.max(0, Number.parseFloat(valorFrete.replace(',', '.')) || 0);
  const totalNota = subtotalItens + freteNum;

  const handleEmitir = async () => {
    if (!order?.id || submitting) return;
    setSubmitting(true);
    try {
      const updated = await api.emitirOmieNf(order.id, {
        faturar: faturarAgora,
        cliente_fiscal: clienteFiscal,
        itens,
        valor_frete: freteNum,
        transporte,
        dados_adicionais_nf: dadosAdicionais,
        numero_pedido_cliente: numeroPedidoCliente.trim().slice(0, 30),
      });
      setNfStatus(updated);
      setCamposFaltantes([]);
      onStatusUpdated?.(order.id, updated);
      trackAction('omie_nf_emitir', 'nf', {
        order_id: order.id,
        status: updated.status,
        faturar: faturarAgora,
      }, true);
      const toastTitle =
        updated.status === 'faturada'
          ? 'NF-e emitida no Omie'
          : updated.status === 'pendente_envio' || updated.status === 'erro_rede'
            ? 'Salvo localmente (sem conexão com o Omie)'
            : 'Pedido enviado ao Omie';
      toast({
        title: toastTitle,
        description: updated.mensagem || 'Nota Fiscal processada com sucesso.',
      });
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      trackAction('omie_nf_emitir', 'nf', {
        order_id: order.id,
        faturar: faturarAgora,
      }, false);
      toast({
        title: 'Não foi possível emitir NF no Omie',
        description: typeof detail === 'string' ? detail : 'Verifique os dados fiscais e credenciais do Omie.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConsultar = async () => {
    if (!order?.id || consulting) return;
    setConsulting(true);
    try {
      const updated = await api.consultarOmieNf(order.id);
      setNfStatus(updated);
      onStatusUpdated?.(order.id, updated);
      toast({
        title: 'Status da NF atualizado',
        description: updated.mensagem || 'Consulta ao Omie concluída.',
      });
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      trackAction('omie_nf_emitir', 'nf', {
        order_id: order.id,
        faturar: faturarAgora,
      }, false);
      toast({
        title: 'Falha ao consultar Omie',
        description: typeof detail === 'string' ? detail : 'Não foi possível consultar a NF agora.',
        variant: 'destructive',
      });
    } finally {
      setConsulting(false);
    }
  };

  const updateItem = (idx: number, field: keyof OmieNotaFiscalPreview['itens'][number], value: string) => {
    setItens((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        if (field === 'quantidade' || field === 'valor_unitario') {
          return { ...it, [field]: Number.parseFloat(value.replace(',', '.')) || 0 };
        }
        return { ...it, [field]: value };
      })
    );
  };

  const handleSelectOmieProduto = (idx: number, codigoProdutoStr: string) => {
    const cod = codigoProdutoStr ? Number(codigoProdutoStr) : null;
    const prod = cod ? omieProdutos.find((p) => p.codigo_produto === cod) : undefined;
    setItens((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        return {
          ...it,
          codigo_produto: cod,
          ncm: prod?.ncm || it.ncm,
          cfop: prod?.cfop || it.cfop,
        };
      })
    );
  };

  const handleBuscarClienteOmie = async (queryText?: string) => {
    const q = (queryText ?? omieCliQuery).trim();
    setOmieCliLoading(true);
    try {
      const res = await api.buscarClientesOmie(q);
      setOmieCliResults(res.clientes || []);
      if (res.offline) {
        toast({
          title: 'Omie offline',
          description: 'Não foi possível buscar clientes no Omie agora.',
          variant: 'destructive',
        });
      }
    } catch {
      setOmieCliResults([]);
    } finally {
      setOmieCliLoading(false);
    }
  };

  const handleApplyOmieCliente = (cli: OmieClienteResumo) => {
    setClienteFiscal((prev) => ({
      ...prev,
      cpf_cnpj: cli.cpf_cnpj || prev.cpf_cnpj,
      email: cli.email || prev.email,
      cep: cli.cep || prev.cep,
      cidade: cli.cidade || prev.cidade,
      estado: cli.estado || prev.estado,
      endereco: cli.endereco || prev.endereco,
      numero: cli.numero || prev.numero,
      bairro: cli.bairro || prev.bairro,
      inscricao_estadual: cli.inscricao_estadual || prev.inscricao_estadual,
      telefone: cli.telefone || prev.telefone,
    }));
    setCamposFaltantes([]);
    setShowOmieCliSearch(false);
    toast({
      title: 'Dados fiscais preenchidos do Omie',
      description: `${cli.nome}${cli.cpf_cnpj ? ` (${cli.cpf_cnpj})` : ''} aplicado ao destinatário.`,
    });
  };

  const isFaturada = nfStatus?.status === 'faturada';

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent className="sm:max-w-[780px] w-[calc(100vw-2rem)] max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            Emitir Nota Fiscal (Omie) — Pedido #{order?.numero || order?.id}
          </DialogTitle>
          <DialogDescription>
            Revise ou edite os dados fiscais, itens e valores antes de enviar ao Omie.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando prévia da nota...
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {/* Status atual */}
            {nfStatus && nfStatus.status !== 'nao_emitida' && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  isFaturada
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <div>
                  <span className="font-semibold">
                    {isFaturada
                      ? `NF-e Emitida${nfStatus.numero_nf ? ` Nº ${nfStatus.numero_nf}` : ''}`
                      : nfStatus.status === 'pendente_envio' || nfStatus.status === 'erro_rede'
                        ? 'Aguardando conexão com o Omie (salvo localmente)'
                        : `Status: ${nfStatus.status}`}
                  </span>
                  {nfStatus.mensagem && <p className="mt-0.5">{nfStatus.mensagem}</p>}
                  {nfStatus.chave_nfe && (
                    <p className="font-mono text-[10px] mt-0.5">Chave: {nfStatus.chave_nfe}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {(isFaturada || nfStatus.numero_nf || nfStatus.chave_nfe) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={etiquetaLoading}
                      onClick={() =>
                        void openDanfeEtiquetaDirect({
                          numeroNf: nfStatus.numero_nf,
                          chaveNfe: nfStatus.chave_nfe,
                          pedidoNumero: numeroPedidoCliente || order?.numero || String(order?.id || ''),
                          destinatario: {
                            nome: clienteFiscal.nome,
                            cpfCnpj: clienteFiscal.cpf_cnpj,
                            inscricaoEstadual: clienteFiscal.inscricao_estadual,
                            endereco: clienteFiscal.endereco,
                            numero: clienteFiscal.numero,
                            bairro: clienteFiscal.bairro,
                            cidade: clienteFiscal.cidade,
                            estado: clienteFiscal.estado,
                            cep: clienteFiscal.cep,
                            telefone: clienteFiscal.telefone,
                          },
                          transporte: {
                            formaEnvio: transporte.forma_envio_pedido,
                            quantidadeVolumes: transporte.quantidade_volumes,
                            especieVolumes: transporte.especie_volumes,
                            pesoBruto: transporte.peso_bruto,
                          },
                        })
                      }
                      className="h-7 text-xs border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                    >
                      {etiquetaLoading ? (
                        <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                      ) : (
                        <Tag className="h-3 w-3 mr-1" />
                      )}
                      Etiqueta 100×150
                    </Button>
                  )}
                  {(isFaturada || nfStatus.link_danfe) && order?.id && (
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={danfeLoading}
                      onClick={() =>
                        void openDanfePreview(order.id, nfStatus.numero_nf || order.numero || String(order.id))
                      }
                      className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700"
                    >
                      {danfeLoading ? (
                        <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                      ) : (
                        <Printer className="h-3 w-3 mr-1" />
                      )}
                      Imprimir DANFE
                    </Button>
                  )}
                  {nfStatus.link_danfe && (
                    <Button type="button" size="sm" variant="outline" asChild className="h-7 text-xs">
                      <a href={nfStatus.link_danfe} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3 mr-1" />
                        Link Externo
                      </a>
                    </Button>
                  )}
                  {nfStatus.link_xml && (
                    <Button type="button" size="sm" variant="outline" asChild className="h-7 text-xs">
                      <a href={nfStatus.link_xml} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3 mr-1" />
                        Baixar XML
                      </a>
                    </Button>
                  )}
                  {nfStatus.status === 'pedido_criado' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={consulting}
                      onClick={() => void handleConsultar()}
                      className="h-7 text-xs"
                    >
                      <RefreshCw className={`h-3 w-3 mr-1 ${consulting ? 'animate-spin' : ''}`} />
                      Atualizar NF
                    </Button>
                  )}
                </div>
              </div>
            )}

            {camposFaltantes.length > 0 && !isFaturada && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Campos obrigatórios faltantes: {camposFaltantes.join(', ')}. Preencha abaixo antes de emitir.</span>
              </div>
            )}

            {/* Dados Fiscais do Destinatário */}
            <div className="rounded-lg border p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Destinatário (Cliente)
                </div>
                {!isFaturada && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => {
                      const next = !showOmieCliSearch;
                      setShowOmieCliSearch(next);
                      if (next && omieCliResults.length === 0) {
                        const initialQ = clienteFiscal.nome || '';
                        setOmieCliQuery(initialQ);
                        void handleBuscarClienteOmie(initialQ);
                      }
                    }}
                  >
                    <Search className="h-3 w-3 mr-1" />
                    Buscar cliente no Omie
                  </Button>
                )}
              </div>
              {showOmieCliSearch && !isFaturada && (
                <div className="rounded-md border bg-muted/20 p-2 space-y-2">
                  <div className="flex gap-2">
                    <Input
                      value={omieCliQuery}
                      onChange={(e) => setOmieCliQuery(e.target.value)}
                      placeholder="Buscar no Omie por nome ou CPF/CNPJ..."
                      className="h-7 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={omieCliLoading}
                      onClick={() => void handleBuscarClienteOmie()}
                      className="h-7 text-xs shrink-0"
                    >
                      {omieCliLoading ? 'Buscando...' : 'Buscar'}
                    </Button>
                  </div>
                  {omieCliResults.length > 0 ? (
                    <div className="max-h-32 overflow-y-auto divide-y rounded border bg-background">
                      {omieCliResults.map((c, i) => (
                        <button
                          key={`${c.codigo_cliente_omie ?? i}`}
                          type="button"
                          onClick={() => handleApplyOmieCliente(c)}
                          className="w-full text-left px-2 py-1.5 text-xs hover:bg-muted/60 flex items-center justify-between gap-2"
                        >
                          <span className="font-medium truncate">{c.nome}</span>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            {c.cpf_cnpj || 'Sem CPF/CNPJ'} {c.cidade ? `• ${c.cidade}/${c.estado}` : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    !omieCliLoading && (
                      <p className="text-[11px] text-muted-foreground">
                        Nenhum cliente encontrado no Omie para essa busca.
                      </p>
                    )
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-nome" className="text-xs">Razão Social / Nome</Label>
                  <Input
                    id="omie-cli-nome"
                    value={clienteFiscal.nome}
                    disabled
                    className="h-8 text-xs bg-muted/40"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-doc" className="text-xs">CPF / CNPJ *</Label>
                  <Input
                    id="omie-cli-doc"
                    value={clienteFiscal.cpf_cnpj || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, cpf_cnpj: e.target.value }))}
                    placeholder="00.000.000/0001-00"
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-email" className="text-xs">E-mail (NF-e)</Label>
                  <Input
                    id="omie-cli-email"
                    value={clienteFiscal.email || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, email: e.target.value }))}
                    placeholder="fiscal@cliente.com"
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-cep" className="text-xs">CEP *</Label>
                  <Input
                    id="omie-cli-cep"
                    value={clienteFiscal.cep || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, cep: e.target.value }))}
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label htmlFor="omie-cli-end" className="text-xs">Endereço</Label>
                  <Input
                    id="omie-cli-end"
                    value={clienteFiscal.endereco || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, endereco: e.target.value }))}
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-num" className="text-xs">Número</Label>
                  <Input
                    id="omie-cli-num"
                    value={clienteFiscal.numero || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, numero: e.target.value }))}
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-cidade" className="text-xs">Cidade *</Label>
                  <Input
                    id="omie-cli-cidade"
                    value={clienteFiscal.cidade || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, cidade: e.target.value }))}
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="omie-cli-uf" className="text-xs">UF *</Label>
                  <Input
                    id="omie-cli-uf"
                    maxLength={2}
                    value={clienteFiscal.estado || ''}
                    onChange={(e) => setClienteFiscal((p) => ({ ...p, estado: e.target.value.toUpperCase() }))}
                    className="h-8 text-xs uppercase"
                    disabled={isFaturada}
                  />
                </div>
              </div>
            </div>

            {/* Itens da Nota */}
            <div className="rounded-lg border p-3 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Itens da Nota ({itens.length})
              </div>
              <div className="space-y-2">
                {itens.map((item, idx) => (
                  <div key={idx} className="space-y-2 border-b pb-3 last:border-b-0 last:pb-0 text-xs">
                    {omieProdutos.length > 0 && (
                      <div className="space-y-1">
                        <Label htmlFor={`omie-prod-${idx}`} className="text-[11px] text-muted-foreground">
                          Produto cadastrado no Omie (ex: p01, t01)
                        </Label>
                        <select
                          id={`omie-prod-${idx}`}
                          aria-label={`Produto Omie item ${idx + 1}`}
                          value={item.codigo_produto ?? ''}
                          onChange={(e) => handleSelectOmieProduto(idx, e.target.value)}
                          disabled={isFaturada}
                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="">— Automático / Padrão (sem vínculo) —</option>
                          {omieProdutos.map((p) => (
                            <option key={p.codigo_produto} value={p.codigo_produto}>
                              {p.codigo ? `${p.codigo} — ` : ''}{p.descricao}
                              {p.ncm ? ` (NCM ${p.ncm})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {omieProdutosOffline && omieProdutos.length === 0 && idx === 0 && (
                      <p className="text-[11px] text-amber-700">
                        Lista de produtos do Omie indisponível offline; usando NCM/CFOP configurados abaixo.
                      </p>
                    )}
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-12 sm:col-span-5 space-y-1">
                        <Label className="text-[11px]">Descrição</Label>
                        <Input
                          value={item.descricao}
                          onChange={(e) => updateItem(idx, 'descricao', e.target.value)}
                          className="h-8 text-xs"
                          disabled={isFaturada}
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1 space-y-1">
                        <Label className="text-[11px]">Qtd</Label>
                        <Input
                          type="number"
                          min={1}
                          step="any"
                          value={item.quantidade}
                          onChange={(e) => updateItem(idx, 'quantidade', e.target.value)}
                          className="h-8 text-xs px-2"
                          disabled={isFaturada}
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">V. Unit (R$)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={item.valor_unitario}
                          onChange={(e) => updateItem(idx, 'valor_unitario', e.target.value)}
                          className="h-8 text-xs px-2"
                          disabled={isFaturada}
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">NCM</Label>
                        <Input
                          value={item.ncm}
                          onChange={(e) => updateItem(idx, 'ncm', e.target.value)}
                          className="h-8 text-xs px-2"
                          disabled={isFaturada}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-2 space-y-1">
                        <Label className="text-[11px]">CFOP</Label>
                        <Input
                          value={item.cfop}
                          onChange={(e) => updateItem(idx, 'cfop', e.target.value)}
                          className="h-8 text-xs px-2"
                          disabled={isFaturada}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">
                        Detalhamento do item na NF-e (medidas, material, acabamento, observação)
                      </Label>
                      <Input
                        value={item.dados_adicionais_item || ''}
                        onChange={(e) => updateItem(idx, 'dados_adicionais_item', e.target.value)}
                        placeholder="Ex: Material: Tactel | Medidas: 3x2m (6 m²) | Acabamento: Overloque, Ilhós"
                        className="h-7 text-[11px]"
                        disabled={isFaturada}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Transporte e Volumes (DANFE) */}
            <div className="rounded-lg border p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Transporte e Volumes (DANFE)
                </div>
                {transporte.forma_envio_pedido && (
                  <span className="text-[11px] text-muted-foreground">
                    Envio do pedido: <strong>{transporte.forma_envio_pedido}</strong>
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
                <div className="sm:col-span-5 space-y-1">
                  <Label htmlFor="omie-transp-nf" className="text-[11px]">Transportadora (Omie)</Label>
                  <select
                    id="omie-transp-nf"
                    aria-label="Transportadora Omie"
                    value={transporte.codigo_transportadora ?? ''}
                    onChange={(e) => {
                      const cod = e.target.value ? Number(e.target.value) : null;
                      setTransporte((prev) => ({
                        ...prev,
                        codigo_transportadora: cod,
                        modalidade: cod && prev.modalidade === '9' ? '0' : prev.modalidade,
                      }));
                    }}
                    disabled={isFaturada}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">— Sem transportadora vinculada —</option>
                    {omieTransportadoras.map((tr) => (
                      <option key={tr.codigo_transportadora} value={tr.codigo_transportadora}>
                        {tr.nome} {tr.cnpj ? `(CNPJ ${tr.cnpj})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <Label htmlFor="omie-mod-frete" className="text-[11px]">Modalidade do Frete</Label>
                  <select
                    id="omie-mod-frete"
                    aria-label="Modalidade do Frete"
                    value={transporte.modalidade}
                    onChange={(e) => setTransporte((prev) => ({ ...prev, modalidade: e.target.value }))}
                    disabled={isFaturada}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="0">0 — Remetente (CIF)</option>
                    <option value="1">1 — Destinatário (FOB)</option>
                    <option value="2">2 — Terceiros</option>
                    <option value="9">9 — Sem Transporte / Retirada</option>
                  </select>
                </div>
                <div className="sm:col-span-1 space-y-1">
                  <Label htmlFor="omie-vol-qtd" className="text-[11px]">Volumes</Label>
                  <Input
                    id="omie-vol-qtd"
                    type="number"
                    min={0}
                    value={transporte.quantidade_volumes}
                    onChange={(e) =>
                      setTransporte((prev) => ({
                        ...prev,
                        quantidade_volumes: Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0),
                      }))
                    }
                    className="h-8 text-xs px-2"
                    disabled={isFaturada || transporte.modalidade === '9'}
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <Label htmlFor="omie-vol-esp" className="text-[11px]">Espécie</Label>
                  <Input
                    id="omie-vol-esp"
                    value={transporte.especie_volumes || ''}
                    onChange={(e) => setTransporte((prev) => ({ ...prev, especie_volumes: e.target.value }))}
                    placeholder="VOLUME"
                    className="h-8 text-xs px-2"
                    disabled={isFaturada || transporte.modalidade === '9'}
                  />
                </div>
              </div>
            </div>

            {/* Frete, Observações e Resumo */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-2">
                <div className="space-y-1">
                  <Label htmlFor="omie-num-ped-cli" className="text-xs">
                    Nº Pedido do Cliente no Omie (xPed)
                  </Label>
                  <Input
                    id="omie-num-ped-cli"
                    maxLength={30}
                    value={numeroPedidoCliente}
                    onChange={(e) => setNumeroPedidoCliente(e.target.value)}
                    placeholder="Ex.: 000123"
                    className="h-8 text-xs"
                    disabled={isFaturada}
                  />
                </div>
                <Label htmlFor="omie-obs" className="text-xs">Dados adicionais na NF-e</Label>
                <Textarea
                  id="omie-obs"
                  rows={2}
                  value={dadosAdicionais}
                  onChange={(e) => setDadosAdicionais(e.target.value)}
                  className="text-xs"
                  disabled={isFaturada}
                />
                {!isFaturada && (
                  <div className="flex items-center gap-2 pt-1">
                    <Checkbox
                      id="omie-faturar-agora"
                      checked={faturarAgora}
                      onCheckedChange={(c) => setFaturarAgora(Boolean(c))}
                    />
                    <label htmlFor="omie-faturar-agora" className="text-xs cursor-pointer">
                      Faturar NF-e automaticamente após criar no Omie
                    </label>
                  </div>
                )}
              </div>

              <div className="rounded-lg border p-3 bg-muted/20 space-y-2 text-xs">
                <div className="font-semibold">Resumo da Nota</div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal itens:</span>
                  <span>R$ {subtotalItens.toFixed(2).replace('.', ',')}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="omie-frete" className="text-xs text-muted-foreground">Frete (R$):</Label>
                  <Input
                    id="omie-frete"
                    value={valorFrete}
                    onChange={(e) => setValorFrete(e.target.value)}
                    className="w-24 h-7 text-xs text-right"
                    disabled={isFaturada}
                  />
                </div>
                <div className="pt-2 border-t flex justify-between font-bold text-sm">
                  <span>Total NF-e:</span>
                  <Badge variant="default" className="text-xs">
                    R$ {totalNota.toFixed(2).replace('.', ',')}
                  </Badge>
                </div>
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Fechar
          </Button>
          {!isFaturada && (
            <Button type="button" onClick={() => void handleEmitir()} disabled={loading || submitting}>
              {submitting
                ? 'Enviando ao Omie...'
                : nfStatus?.status === 'pedido_criado'
                  ? 'Confirmar e Faturar NF-e no Omie'
                  : nfStatus?.status === 'pendente_envio' || nfStatus?.status === 'erro_rede'
                    ? 'Reenviar para o Omie'
                    : 'Confirmar e Emitir NF-e no Omie'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <PrintPreviewModal
      isOpen={danfePreviewOpen}
      onClose={closeDanfePreview}
      pdfBlob={danfePdfBlob}
      title={danfeTitle}
      filename={danfeFilename}
    />
  </>
  );
};

