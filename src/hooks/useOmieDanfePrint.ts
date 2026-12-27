import { useState, useCallback } from 'react';
import { api } from '@/services/api';
import { useToast } from '@/hooks/use-toast';

export function useOmieDanfePrint() {
  const { toast } = useToast();
  const [danfeLoading, setDanfeLoading] = useState(false);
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

  const closeDanfePreview = useCallback(() => {
    setDanfePreviewOpen(false);
    setDanfePdfBlob(null);
  }, []);

  return {
    danfeLoading,
    danfePreviewOpen,
    danfePdfBlob,
    danfeTitle,
    danfeFilename,
    openDanfePreview,
    closeDanfePreview,
  };
}

