import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '../test-utils';
import MaterialAnalysis from '@/pages/MaterialAnalysis';
import { resourcesApi } from '@/api/endpoints/resources';
import { usePageCacheStore } from '@/store/pageCacheStore';

vi.mock('@/api/endpoints/resources', () => ({
  resourcesApi: {
    getMateriais: vi.fn().mockResolvedValue([]),
    getTiposProducao: vi.fn().mockResolvedValue([]),
    getMaterialStats: vi.fn().mockResolvedValue({
      kpis: {
        total_itens: 0,
        total_area_m2: 0,
        material_mais_usado: null,
        acabamento_mais_usado: null,
        total_ilhos: 0,
        total_itens_com_ilhos: 0,
        data_pico: null,
        m2_pico: 0,
      },
      ranking_materiais: [],
      ranking_acabamentos: [],
      por_tipo_producao: {},
    }),
    getMaterialEvolution: vi.fn().mockResolvedValue({ evolucao: [] }),
  },
  getCachedResourcesCatalogs: () => ({ tiposProducao: [] }),
}));

describe('MaterialAnalysis - fuso local (evita pular o dia após 21h BRT)', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    // Fake apenas Date para manter setTimeout real do waitFor/Testing Library
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 17, 23, 30, 0));

    usePageCacheStore.getState().setMaterialAnalysisCache({
      stats: null,
      evolution: null,
      dataInicio: '2026-12-01',
      dataFim: '2026-12-17',
      tipoProducao: 'all',
      lastQueryKey: '',
      lastFetchTime: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('usa a data local ao selecionar preset Hoje às 23:30 locais', async () => {
    render(<MaterialAnalysis />);

    const hojeBtn = await screen.findByRole('button', { name: /^hoje$/i });
    fireEvent.click(hojeBtn);

    await waitFor(() => {
      expect(resourcesApi.getMaterialStats).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data_inicio: '2026-12-17',
          data_fim: '2026-12-17',
        })
      );
    });
  });
});

