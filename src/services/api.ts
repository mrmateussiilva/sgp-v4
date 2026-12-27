import { setApiUrl, getApiUrl } from '../api/client';
import { ordersApi } from '../api/endpoints/orders';
import { customersApi } from '../api/endpoints/customers';
import { resourcesApi } from '../api/endpoints/resources';
import { authApi } from '../api/endpoints/auth';
import { maquinasApi } from '../api/endpoints/maquinas';
import { printLogsApi } from '../api/endpoints/printLogs';
import { backupsApi } from '../api/endpoints/backups';
import { reposicoesApi } from '../api/endpoints/reposicoes';
import { auditApi } from '../api/endpoints/audit';

/**
 * @deprecated Legacy monolithic API service. Use individual modules from `src/api/` instead.
 * This file acts as a facade to maintain backward compatibility during refactoring.
 */
export const api = {
  // Auth
  login: authApi.login,
  logout: authApi.logout,

  // Orders
  getOrders: ordersApi.getOrders,
  getOrdersUpdatedSince: ordersApi.getOrdersUpdatedSince,
  listReposicoes: reposicoesApi.listReposicoes,
  createReposicao: reposicoesApi.createReposicao,
  getReposicoesPorPedido: reposicoesApi.getPorPedido,
  getBackups: backupsApi.getBackups,
  createManualBackup: backupsApi.createManualBackup,
  listAuditLogs: auditApi.listAuditLogs,
  getOrdersPaginated: ordersApi.getOrdersPaginated,
  getOrdersPaginatedForTable: ordersApi.getOrdersPaginated, // Alias for now, as implementation is identical in logic
  getPendingOrdersLight: ordersApi.getPendingOrdersLight,
  getPendingOrdersPaginated: ordersApi.getPendingOrdersPaginated,
  getReadyOrdersPaginated: ordersApi.getReadyOrdersPaginated,
  getReadyOrdersLight: ordersApi.getReadyOrdersLight,
  getOrderById: ordersApi.getOrderById,
  getOrderByIdFresh: ordersApi.getOrderByIdFresh,
  createOrder: ordersApi.createOrder,
  duplicateOrder: ordersApi.duplicateOrder,
  createReplacementOrder: ordersApi.createReplacementOrder,
  updateOrder: ordersApi.updateOrder,
  updateOrderMetadata: ordersApi.updateOrderMetadata,
  updateOrderStatus: ordersApi.updateOrderStatus,
  updateOrderItem: ordersApi.updateOrderItem,
  deleteOrder: ordersApi.deleteOrder,
  deleteAllOrders: ordersApi.deleteAllOrders,
  resetOrderIds: ordersApi.resetOrderIds,
  getOrdersWithFilters: ordersApi.getOrdersWithFilters,
  getOrdersWithFiltersForTable: ordersApi.getOrdersWithFilters,
  getDashboardSummary: ordersApi.getDashboardSummary,
  getTotalOrdersCount: ordersApi.getTotalOrdersCount,
  getOrderHistory: ordersApi.getOrderHistory,
  getSgeConsumoStatus: ordersApi.getSgeConsumoStatus,
  resendSgeConsumo: ordersApi.resendSgeConsumo,
  getOmieNfStatus: ordersApi.getOmieNfStatus,
  getOmieNfPreview: ordersApi.getOmieNfPreview,
  getOmieNfDanfePdf: ordersApi.getOmieNfDanfePdf,
  getOmieNfPermissoes: ordersApi.getOmieNfPermissoes,
  updateOmieNfPermissoes: ordersApi.updateOmieNfPermissoes,
  getOmieProdutos: ordersApi.getOmieProdutos,
  getOmieTransportadoras: resourcesApi.getOmieTransportadoras,
  sincronizarTransportadorasOmie: resourcesApi.sincronizarTransportadorasOmie,
  emitirOmieNf: ordersApi.emitirOmieNf,
  consultarOmieNf: ordersApi.consultarOmieNf,
  getOrderFicha: ordersApi.getOrderFicha,
  // Orders by range
  getOrdersByDeliveryDateRange: ordersApi.getOrdersByDeliveryDateRange,
  getRelatorioEnviosPedidos: ordersApi.getRelatorioEnviosPedidos,

  // Customers
  getClientes: customersApi.getClientes,
  getClienteById: customersApi.getClienteById,
  createCliente: customersApi.createCliente,
  updateCliente: customersApi.updateCliente,
  deleteCliente: customersApi.deleteCliente,
  importClientesBulk: customersApi.importClientesBulk,
  sincronizarClientesOmie: customersApi.sincronizarClientesOmie,
  buscarClientesOmie: customersApi.buscarClientesOmie,

  // Resources
  getVendedoresAtivos: resourcesApi.getVendedoresAtivos,
  getDesignersAtivos: resourcesApi.getDesignersAtivos,
  getTecidosAtivos: resourcesApi.getTecidosAtivos,
  getFilamentosAtivos: resourcesApi.getFilamentosAtivos,
  getMateriaisAtivosPorTipo: resourcesApi.getMateriaisAtivosPorTipo,
  adjustMaterialStock: resourcesApi.adjustMaterialStock,
  getMaterialStockSummary: resourcesApi.getMaterialStockSummary,
  getFormasEnvioAtivas: resourcesApi.getFormasEnvioAtivas,
  getFormasPagamentoAtivas: resourcesApi.getFormasPagamentoAtivas,

  // Templates & Reports
  getFichaTemplates: resourcesApi.getFichaTemplates,
  saveFichaTemplates: resourcesApi.saveFichaTemplates,
  saveFichaTemplatesHTML: resourcesApi.saveFichaTemplatesHTML,
  getFichaTemplateHTML: resourcesApi.getFichaTemplateHTML,
  getRelatorioTemplates: resourcesApi.getRelatorioTemplates,
  saveRelatorioTemplates: resourcesApi.saveRelatorioTemplates,
  generateReport: resourcesApi.generateReport,
  getRelatorioSemanal: resourcesApi.getRelatorioSemanal,
  getFechamentoStatistics: resourcesApi.getFechamentoStatistics,
  getFechamentoTrends: resourcesApi.getFechamentoTrends,
  getFechamentoRankings: resourcesApi.getFechamentoRankings,

  // Maquinas
  getMaquinasAtivas: maquinasApi.getAtivas,

  // Print Logs
  getPrinterLogs: printLogsApi.getPrinterLogs,
  getAllLogs: printLogsApi.getAllLogs,
  createPrintLog: printLogsApi.createPrintLog,
  getPrinterStats: printLogsApi.getPrinterStats,

  // Batch operations
  batchUpdateStatus: ordersApi.batchUpdateStatus,
  batchUndoExpedition: ordersApi.batchUndoExpedition,

  // Resources (Production Types)
  getTiposProducaoAtivos: resourcesApi.getTiposProducaoAtivos,

  // ─── Rascunhos ────────────────────────────────────────────────────────────
  salvarRascunho: ordersApi.salvarRascunho,
  atualizarRascunho: ordersApi.atualizarRascunho,
  listarRascunhos: ordersApi.listarRascunhos,
  promoverRascunho: ordersApi.promoverRascunho,
};

// Re-export deprecated standalone functions to maintain compatibility with existing imports
export { setApiUrl, getApiUrl };
export const getFichas = async () => { return []; };

// Re-export types for backwards compatibility
export type {
  DesignerEntity,
  VendedorEntity,
  FormaEnvioEntity,
  FormaPagamentoEntity,
  UserEntity,
  TipoProducaoEntity,
  MaterialEntity,
} from '../api/types';

// Global function exports matching original file
// Note: token parameter is kept for backwards compatibility but not used internally
// as authentication is now handled by apiClient interceptor
/* eslint-disable @typescript-eslint/no-explicit-any */
export const getMateriais = async (_?: string) => resourcesApi.getMateriais();
export const createMaterial = (_: string, req: any) => resourcesApi.createMaterial(req);
export const updateMaterial = (_: string, req: any) => resourcesApi.updateMaterial(req);
export const deleteMaterial = (_: string, id: number) => resourcesApi.deleteMaterial(id);

export const getVendedores = async (_?: string) => resourcesApi.getVendedores();
export const createVendedor = (_: string, req: any) => resourcesApi.createVendedor(req);
export const updateVendedor = (_: string, req: any) => resourcesApi.updateVendedor(req);
export const deleteVendedor = (_: string, id: number) => resourcesApi.deleteVendedor(id);

export const getDesigners = async (_?: string) => resourcesApi.getDesigners();
export const createDesigner = (_: string, req: any) => resourcesApi.createDesigner(req);
export const updateDesigner = (_: string, req: any) => resourcesApi.updateDesigner(req);
export const deleteDesigner = (_: string, id: number) => resourcesApi.deleteDesigner(id);

export const getFormasEnvio = async (_?: string) => resourcesApi.getFormasEnvio();
export const createFormaEnvio = (_: string, req: any) => resourcesApi.createFormaEnvio(req);
export const updateFormaEnvio = (_: string, req: any) => resourcesApi.updateFormaEnvio(req);
export const deleteFormaEnvio = (_: string, id: number) => resourcesApi.deleteFormaEnvio(id);
export const getOmieTransportadoras = () => resourcesApi.getOmieTransportadoras();
export const sincronizarTransportadorasOmie = () => resourcesApi.sincronizarTransportadorasOmie();

export const getFormasPagamento = async (_?: string) => resourcesApi.getFormasPagamento();
export const createFormaPagamento = (_: string, req: any) => resourcesApi.createFormaPagamento(req);
export const updateFormaPagamento = (_: string, req: any) => resourcesApi.updateFormaPagamento(req);
export const deleteFormaPagamento = (_: string, id: number) => resourcesApi.deleteFormaPagamento(id);

export const getUsers = async (_?: string) => resourcesApi.getUsers();
export const createUser = (_: string, req: any) => resourcesApi.createUser(req);
export const updateUser = (_: string, req: any) => resourcesApi.updateUser(req);
export const deleteUser = (_: string, id: number) => resourcesApi.deleteUser(id);

export const getTiposProducao = async (_?: string) => resourcesApi.getTiposProducao();
export const getTiposProducaoAtivos = async (_?: string) => resourcesApi.getTiposProducaoAtivos();
export const createTipoProducao = (_: string, req: any) => resourcesApi.createTipoProducao(req);
export const updateTipoProducao = (_: string, req: any) => resourcesApi.updateTipoProducao(req);
export const deleteTipoProducao = (_: string, id: number) => resourcesApi.deleteTipoProducao(id);
/* eslint-enable @typescript-eslint/no-explicit-any */

export const getOrdersByDeliveryDate = async (_: string, start: string, end: string) => {
  return ordersApi.getOrdersByDeliveryDateRange(start, end);
};
export const getOrderFicha = (_: string, id: number) => ordersApi.getOrderFicha(id);
