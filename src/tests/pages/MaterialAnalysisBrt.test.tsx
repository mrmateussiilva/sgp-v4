import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '../test-utils';
import MaterialAnalysis from '@/pages/MaterialAnalysis';
import { resourcesApi } from '@/api/endpoints/resources';
import { usePageCacheStore } from '@/store/pageCacheStore';
import { useAuthStore } from '@/store/authStore';

vi.mock('@/pages/admin/GestaoMateriais', () => ({
  default: () => <div data-testid="gestao-materiais-mock">Gestão de Materiais Mock</div>,
}));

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
    cleanup();
    vi.useRealTimers();
    globalThis.ResizeObserver = originalResizeObserver;
    useAuthStore.setState({ isAdmin: false });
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

  it('exibe abas Análise de Consumo e Gestão e Estoque para admin e oculta para não-admin', async () => {
    useAuthStore.setState({ isAdmin: false });
    const { rerender } = render(<MaterialAnalysis />);

    await screen.findByRole('heading', { name: /^Materiais$/i });
    expect(screen.queryByRole('tab', { name: /Gestão e Estoque/i })).not.toBeInTheDocument();

    useAuthStore.setState({ isAdmin: true });
    rerender(<MaterialAnalysis />);

    const gestaoTab = await screen.findByRole('tab', { name: /Gestão e Estoque/i });
    fireEvent.click(gestaoTab);

    expect(await screen.findByTestId('gestao-materiais-mock')).toBeInTheDocument();
  });
});

