import { encodeCode128 } from './code128';

export interface DanfeSimplificadoLabelData {
  numeroNf?: string | null;
  serie?: string | null;
  chaveNfe?: string | null;
  pedidoNumero?: string | null;
  dataEmissao?: string | null;
  destinatario: {
    nome: string;
    cpfCnpj?: string | null;
    inscricaoEstadual?: string | null;
    endereco?: string | null;
    numero?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    estado?: string | null;
    cep?: string | null;
    telefone?: string | null;
  };
  transporte?: {
    formaEnvio?: string | null;
    quantidadeVolumes?: number | null;
    especieVolumes?: string | null;
    pesoBruto?: number | null;
  };
}

const formatChaveNfe = (chave: string): string => {
  const digits = chave.replace(/\D/g, '');
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
};

const formatCep = (cep?: string | null): string => {
  const digits = (cep || '').replace(/\D/g, '');
  if (digits.length === 8) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  return cep || '-';
};

const formatCpfCnpj = (doc?: string | null): string => {
  const digits = (doc || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  return doc || '-';
};

/**
 * Gera PDF de Etiqueta Térmica 100x150mm (DANFE Simplificado - padrão Amazon/Shopee).
 */
export async function generateDanfeSimplificadoLabelBlob(
  data: DanfeSimplificadoLabelData
): Promise<Blob> {
  const jsPDFModule = await import('jspdf');
  const jsPDF = jsPDFModule.default;

  const totalVolumes = Math.max(1, Number(data.transporte?.quantidadeVolumes || 1) || 1);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [100, 150],
  });

  const margin = 4;
  const contentWidth = 100 - margin * 2; // 92mm
  const rawChave = (data.chaveNfe || '').replace(/\D/g, '');
  const barcodeInput = rawChave.length === 44 ? rawChave : String(data.numeroNf || data.pedidoNumero || '000000');
  const encoded = encodeCode128(barcodeInput);

  for (let vol = 1; vol <= totalVolumes; vol++) {
    if (vol > 1) {
      doc.addPage([100, 150], 'portrait');
    }

    let y = margin;

    // Moldura externa
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.4);
    doc.rect(margin, margin, contentWidth, 150 - margin * 2);

    // 1. Cabeçalho
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, y, contentWidth, 11, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('DANFE SIMPLIFICADO - ETIQUETA', margin + 2.5, y + 4.8);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text('1 - SAÍDA', margin + 2.5, y + 9);
    doc.setFont('helvetica', 'bold');
    doc.text(`VOL: ${vol}/${totalVolumes}`, margin + contentWidth - 2.5, y + 9, { align: 'right' });

    y += 11;
    doc.setTextColor(0, 0, 0);

    // 2. Identificação NF-e + Pedido SGP
    doc.setLineWidth(0.3);
    doc.line(margin, y + 12, margin + contentWidth, y + 12);
    doc.line(margin + contentWidth / 2, y, margin + contentWidth / 2, y + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('NF-e Nº / SÉRIE', margin + 2, y + 3.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `${data.numeroNf || '-'} / ${data.serie || '1'}`,
      margin + 2,
      y + 9.5
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('PEDIDO SGP', margin + contentWidth / 2 + 2, y + 3.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`#${data.pedidoNumero || '-'}`, margin + contentWidth / 2 + 2, y + 9.5);

    y += 12;

    // 3. Código de Barras da Chave de Acesso
    if (encoded.totalModules > 0) {
      const quietZone = 3;
      const drawableWidth = contentWidth - quietZone * 2;
      const moduleWidth = drawableWidth / encoded.totalModules;
      const barHeight = 16;
      let cursorX = margin + quietZone;
      const barY = y + 3;

      doc.setFillColor(0, 0, 0);
      for (const seg of encoded.bars) {
        const w = seg.width * moduleWidth;
        if (seg.isBar) {
          doc.rect(cursorX, barY, w, barHeight, 'F');
        }
        cursorX += w;
      }
      y += barHeight + 5;
    } else {
      y += 4;
    }

    // Chave de acesso formatada
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text('CHAVE DE ACESSO', margin + contentWidth / 2, y + 1.5, { align: 'center' });
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.2);
    const chaveText = rawChave.length === 44 ? formatChaveNfe(rawChave) : (data.chaveNfe || 'Chave não disponível');
    const chaveLines = doc.splitTextToSize(chaveText, contentWidth - 4);
    doc.text(chaveLines, margin + contentWidth / 2, y + 5, { align: 'center' });
    y += 5 + chaveLines.length * 3.2;

    doc.line(margin, y, margin + contentWidth, y);
    y += 3;

    // 4. Destinatário (bloco principal estilo Amazon/Shopee)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('DESTINATÁRIO', margin + 2.5, y + 1.5);
    y += 5.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    const nomeLines = doc.splitTextToSize((data.destinatario.nome || '-').toUpperCase(), contentWidth - 5);
    doc.text(nomeLines, margin + 2.5, y);
    y += nomeLines.length * 4.5 + 1;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const docText = `CPF/CNPJ: ${formatCpfCnpj(data.destinatario.cpfCnpj)}${
      data.destinatario.inscricaoEstadual ? `  |  IE: ${data.destinatario.inscricaoEstadual}` : ''
    }`;
    doc.text(docText, margin + 2.5, y);
    y += 4.5;

    const enderecoPartes = [
      [data.destinatario.endereco, data.destinatario.numero].filter(Boolean).join(', '),
      data.destinatario.bairro,
    ]
      .filter(Boolean)
      .join(' - ');
    if (enderecoPartes) {
      const endLines = doc.splitTextToSize(enderecoPartes, contentWidth - 5);
      doc.setFontSize(8.5);
      doc.text(endLines, margin + 2.5, y);
      y += endLines.length * 4 + 1;
    }

    const cidadeUf = [data.destinatario.cidade, data.destinatario.estado].filter(Boolean).join(' / ');
    if (cidadeUf) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(cidadeUf.toUpperCase(), margin + 2.5, y);
      y += 5;
    }

    // CEP em destaque grande
    const cepBoxY = Math.max(y, 102);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin + 2, cepBoxY, contentWidth - 4, 12, 'F');
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin + 2, cepBoxY, contentWidth - 4, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('CEP', margin + 4.5, cepBoxY + 4.5);
    doc.setFontSize(14);
    doc.text(formatCep(data.destinatario.cep), margin + 4.5, cepBoxY + 10);

    // 5. Rodapé de Transporte / Expedição
    const footerY = 120;
    doc.setDrawColor(0, 0, 0);
    doc.line(margin, footerY, margin + contentWidth, footerY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('TRANSPORTE / ENVIO:', margin + 2.5, footerY + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const transpLabel = (data.transporte?.formaEnvio || 'Não informado').toUpperCase();
    doc.text(doc.splitTextToSize(transpLabel, contentWidth - 5), margin + 2.5, footerY + 9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const extraInfo = [
      data.transporte?.especieVolumes ? `Espécie: ${data.transporte.especieVolumes}` : '',
      data.transporte?.pesoBruto && data.transporte.pesoBruto > 0 ? `Peso: ${data.transporte.pesoBruto} kg` : '',
      data.dataEmissao ? `Emissão: ${data.dataEmissao}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    if (extraInfo) {
      doc.text(extraInfo, margin + 2.5, 142);
    }
  }

  return doc.output('blob');
}

