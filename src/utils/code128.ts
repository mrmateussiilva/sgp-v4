/**
 * Gerador Code-128 (subsets B e C) puro em TypeScript para impressão vetorial em PDF.
 * Ideal para chaves de acesso NF-e (44 dígitos numéricos em Code-128C).
 */

// Padrões de largura (barra, espaço, barra, espaço, barra, espaço) para códigos 0..106
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const START_C = 105;
const STOP_CODE = 106;

export interface Code128Result {
  codes: number[];
  bars: Array<{ isBar: boolean; width: number }>;
  totalModules: number;
}

/**
 * Codifica texto/dígitos em Code-128 (usa Code-128C automaticamente para dígitos pares).
 */
export function encodeCode128(rawValue: string): Code128Result {
  const value = rawValue.trim();
  if (!value) {
    return { codes: [], bars: [], totalModules: 0 };
  }

  const codes: number[] = [];
  const isEvenDigits = /^\d+$/.test(value) && value.length % 2 === 0;

  if (isEvenDigits) {
    codes.push(START_C);
    for (let i = 0; i < value.length; i += 2) {
      codes.push(Number.parseInt(value.slice(i, i + 2), 10));
    }
  } else {
    codes.push(START_B);
    for (let i = 0; i < value.length; i++) {
      const charCode = value.charCodeAt(i);
      const symbol = charCode >= 32 && charCode <= 126 ? charCode - 32 : 0;
      codes.push(symbol);
    }
  }

  // Dígito verificador Módulo 103
  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) {
    checksum += codes[i] * i;
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const bars: Array<{ isBar: boolean; width: number }> = [];
  let totalModules = 0;
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const width = Number(pattern[i]);
      bars.push({ isBar: i % 2 === 0, width });
      totalModules += width;
    }
  }

  return { codes, bars, totalModules };
}

