import { describe, it, expect, vi } from 'vitest';
import { encodeCode128 } from '@/utils/code128';
import { generateDanfeSimplificadoLabelBlob } from '@/utils/danfeSimplificadoLabel';

const addPageSpy = vi.fn();
const rectSpy = vi.fn();
const textSpy = vi.fn();

vi.mock('jspdf', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      addPage: addPageSpy,
      setDrawColor: vi.fn(),
      setLineWidth: vi.fn(),
      setFillColor: vi.fn(),
      setTextColor: vi.fn(),
      setFont: vi.fn(),
      setFontSize: vi.fn(),
      rect: rectSpy,
      line: vi.fn(),
      text: textSpy,
      splitTextToSize: (t: string) => [t],
      output: () => new Blob(['%PDF-1.4\n%etiqueta-100x150\n'], { type: 'application/pdf' }),
    })),
  };
});

describe('DANFE Simplificado - Etiqueta 100x150mm', () => {
  it('codifica chave NF-e de 44 dígitos usando Code-128C com dígito verificador e stop', () => {
    const chave44 = '35261212345678000195550010000012341000012345';
    const result = encodeCode128(chave44);

    // Start C (105) + 22 pares + 1 checksum + 1 stop (106) = 25 códigos
    expect(result.codes[0]).toBe(105);
    expect(result.codes).toHaveLength(25);
    expect(result.codes[result.codes.length - 1]).toBe(106);
    expect(result.totalModules).toBeGreaterThan(0);
  });

  it('usa Code-128B para identificadores alfanuméricos', () => {
    const result = encodeCode128('NF-123');
    expect(result.codes[0]).toBe(104);
    expect(result.codes[result.codes.length - 1]).toBe(106);
  });

  it('gera PDF de etiqueta 100x150mm com múltiplas páginas por volume', async () => {
    addPageSpy.mockClear();
    rectSpy.mockClear();
    textSpy.mockClear();

    const blob = await generateDanfeSimplificadoLabelBlob({
      numeroNf: '001234',
      serie: '1',
      chaveNfe: '35261212345678000195550010000012341000012345',
      pedidoNumero: 'SGP-77',
      destinatario: {
        nome: 'Empresa Cliente LTDA',
        cpfCnpj: '12345678000195',
        endereco: 'Av. Paulista',
        numero: '1000',
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '01310100',
      },
      transporte: {
        formaEnvio: 'Transportadora Rápida',
        quantidadeVolumes: 2,
        especieVolumes: 'CAIXA',
        pesoBruto: 4.5,
      },
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/pdf');
    // 2 volumes -> 1 addPage para a segunda etiqueta
    expect(addPageSpy).toHaveBeenCalledTimes(1);
    expect(addPageSpy).toHaveBeenCalledWith([100, 150], 'portrait');
    expect(rectSpy).toHaveBeenCalled();
    expect(textSpy).toHaveBeenCalled();
  });
});

