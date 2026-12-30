import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { useToast } from '@/hooks/use-toast';
import { trackAction } from '@/services/telemetryService';
import {
  generateDanfeSimplificadoLabelBlob,
  type DanfeSimplificadoLabelData,
} from '@/utils/danfeSimplificadoLabel';

export function useOmieDanfePrint() {
  const { toast } = useToast();
  const [danfeLoading, setDanfeLoading] = useState(false);
  const [etiquetaLoading, setEtiquetaLoading] = useState(false);
  const [danfePreviewOpen, setDanfePreviewOpen] = useState(false);
  const [danfePdfBlob, setDanfePdfBlob] = useState<Blob | null>(null);
  const [danfeTitle, setDanfeTitle] = useState('DANFE — NF-e');
  const [danfeFilename, setDanfeFilename] = useState('DANFE.pdf');

  const openDanfePreview = useCallback(
    async (orderId: number, numeroLabel?: string | null) => {
      if (danfeLoading) return;
      const label = String(numeroLabel || orderId).trim();
      setDanfeLoading(true);
      setDanfePdfBlob(null);
      setDanfeTitle(`DANFE — NF-e ${label}`);
      setDanfeFilename(`DANFE-${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      setDanfePreviewOpen(true);

      try {
        const blob = await api.getOmieNfDanfePdf(orderId);
        setDanfePdfBlob(blob);
        trackAction('omie_danfe_direct_print', 'print', { order_id: orderId }, true);
      } catch (err: unknown) {
        setDanfePreviewOpen(false);
        const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
        toast({
          title: 'Erro ao carregar DANFE',
          description: detail || 'Não foi possível baixar o PDF do DANFE no Omie.',
          variant: 'destructive',
        });
      } finally {
        setDanfeLoading(false);
      }
    },
    [danfeLoading, toast]
  );

  const openDanfeEtiquetaDirect = useCallback(
    async (data: DanfeSimplificadoLabelData) => {
      if (etiquetaLoading) return;
      const label = String(data.numeroNf || data.pedidoNumero || 'NF').trim();
      setEtiquetaLoading(true);
      setDanfePdfBlob(null);
      setDanfeTitle(`Etiqueta DANFE 100×150 — NF-e ${label}`);
      setDanfeFilename(`Etiqueta-DANFE-${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      setDanfePreviewOpen(true);

      try {
        const blob = await generateDanfeSimplificadoLabelBlob(data);
        setDanfePdfBlob(blob);
        trackAction('omie_etiqueta_100x150', 'print', { numero_nf: data.numeroNf }, true);
      } catch {
        setDanfePreviewOpen(false);
        toast({
          title: 'Erro ao gerar etiqueta DANFE',
          description: 'Não foi possível gerar o PDF da etiqueta 100×150mm.',
          variant: 'destructive',
        });
      } finally {
        setEtiquetaLoading(false);
      }
    },
    [etiquetaLoading, toast]
  );

  const openDanfeEtiquetaFromOrder = useCallback(
    async (orderId: number, numeroLabel?: string | null) => {
      if (etiquetaLoading) return;
      const label = String(numeroLabel || orderId).trim();
      setEtiquetaLoading(true);
      setDanfePdfBlob(null);
      setDanfeTitle(`Etiqueta DANFE 100×150 — NF-e ${label}`);
      setDanfeFilename(`Etiqueta-DANFE-${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      setDanfePreviewOpen(true);

      try {
        const prev = await api.getOmieNfPreview(orderId);
        const blob = await generateDanfeSimplificadoLabelBlob({
          numeroNf: prev.nf.numero_nf || numeroLabel,
          chaveNfe: prev.nf.chave_nfe,
          pedidoNumero: prev.pedido_numero || String(orderId),
          destinatario: {
            nome: prev.cliente_fiscal.nome,
            cpfCnpj: prev.cliente_fiscal.cpf_cnpj,
            inscricaoEstadual: prev.cliente_fiscal.inscricao_estadual,
            endereco: prev.cliente_fiscal.endereco,
            numero: prev.cliente_fiscal.numero,
            bairro: prev.cliente_fiscal.bairro,
            cidade: prev.cliente_fiscal.cidade,
            estado: prev.cliente_fiscal.estado,
            cep: prev.cliente_fiscal.cep,
            telefone: prev.cliente_fiscal.telefone,
          },
          transporte: {
            formaEnvio: prev.transporte?.forma_envio_pedido,
            quantidadeVolumes: prev.transporte?.quantidade_volumes,
            especieVolumes: prev.transporte?.especie_volumes,
            pesoBruto: prev.transporte?.peso_bruto,
          },
        });
        setDanfePdfBlob(blob);
      } catch {
        setDanfePreviewOpen(false);
        toast({
          title: 'Erro ao gerar etiqueta DANFE',
          description: 'Não foi possível carregar os dados fiscais para a etiqueta.',
          variant: 'destructive',
        });
      } finally {
        setEtiquetaLoading(false);
      }
    },
    [etiquetaLoading, toast]
  );

  const closeDanfePreview = useCallback(() => {
    setDanfePreviewOpen(false);
    setDanfePdfBlob(null);
  }, []);

  return {
    danfeLoading,
    etiquetaLoading,
    danfePreviewOpen,
    danfePdfBlob,
    danfeTitle,
    danfeFilename,
    openDanfePreview,
    openDanfeEtiquetaDirect,
    openDanfeEtiquetaFromOrder,
    closeDanfePreview,
  };
}
