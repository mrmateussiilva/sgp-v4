import { ordersApi } from '@/api/endpoints/orders';
import { mapPedidoFromApi } from '@/api/mappers';
import { ApiPedido } from '@/api/types';
import { ordersSocket, type OrderEventMessage } from '@/lib/realtimeOrders';
import {
  cancelAllScheduledOrderEvents,
  cancelScheduledStageEvent,
  scheduleOrderEvent,
} from '@/services/actionEngine';
import { useActionStore } from '@/store/actionStore';
import { OrderWithItems } from '@/types';
import { ProductionStageKey } from '@/types/actions';
import { logger } from '@/utils/logger';

const VALID_STAGES: ProductionStageKey[] = [
  'financeiro',
  'conferencia',
  'sublimacao',
  'costura',
  'expedicao',
  'pronto',
];

function extractOrderId(rawMsg: Record<string, unknown>): number {
  const rawOrder = rawMsg.order as Record<string, unknown> | undefined;
  const parsed = Number(rawMsg.order_id ?? rawOrder?.id ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isSlimOrMissingItems(rawMsg: Record<string, unknown>): boolean {
  if (rawMsg.order_slim === true) return true;
  const rawOrder = rawMsg.order as Record<string, unknown> | undefined;
  if (!rawOrder || typeof rawOrder !== 'object') return true;
  return !Array.isArray(rawOrder.items) && !Array.isArray(rawOrder.itens);
}

function extractOrder(raw: unknown): OrderWithItems | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  if ('customer_name' in candidate && 'total_value' in candidate) {
    return candidate as unknown as OrderWithItems;
  }
  try {
    return mapPedidoFromApi(raw as ApiPedido);
  } catch (err) {
    logger.debug('[actionRealtimeService] Não foi possível mapear pedido do WebSocket:', err);
    return null;
  }
}

async function resolveFullOrder(rawMsg: Record<string, unknown>): Promise<OrderWithItems | null> {
  const inlineOrder = extractOrder(rawMsg.order);
  if (!isSlimOrMissingItems(rawMsg) && inlineOrder) {
    return inlineOrder;
  }

  const orderId = extractOrderId(rawMsg);
  if (orderId > 0) {
    try {
      return await ordersApi.getOrderByIdFresh(orderId);
    } catch (err) {
      logger.debug(
        '[actionRealtimeService] Falha ao hidratar pedido slim #%s via API; usando payload parcial:',
        orderId,
        err
      );
    }
  }

  return inlineOrder;
}

class ActionRealtimeService {
  private unsubscribe: (() => void) | null = null;
  private isStarted = false;

  start(): void {
    if (this.isStarted) return;
    this.isStarted = true;

    void useActionStore.getState().syncFromServer();
    this.unsubscribe = ordersSocket.subscribe(this.handleMessage);
    logger.debug('[actionRealtimeService] Iniciado (escutando eventos WebSocket)');
  }

  stop(): void {
    if (!this.isStarted) return;
    this.isStarted = false;
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  private handleMessage = (message: OrderEventMessage): void => {
    const rawMsg = message as unknown as Record<string, unknown>;
    const type = message.type;

    if (type === 'actions_rules_updated') {
      void useActionStore.getState().syncFromServer();
      return;
    }

    if (type === 'order_created') {
      void resolveFullOrder(rawMsg).then((order) => {
        if (order) {
          scheduleOrderEvent({ trigger: 'order_created', order });
        }
      });
      return;
    }

    if (type === 'order_deleted') {
      const orderId = extractOrderId(rawMsg);
      if (orderId > 0) {
        cancelAllScheduledOrderEvents(orderId);
      }
      const deletedOrder = extractOrder(rawMsg.order);
      if (deletedOrder) {
        scheduleOrderEvent({ trigger: 'order_deleted', order: deletedOrder });
      }
      return;
    }

    if (type === 'order_updated' || type === 'order_status_updated') {
      const uncheckedStages = Array.isArray(rawMsg.unchecked_stages)
        ? (rawMsg.unchecked_stages as string[]).filter((s): s is ProductionStageKey =>
            VALID_STAGES.includes(s as ProductionStageKey)
          )
        : [];

      const orderId = extractOrderId(rawMsg);
      if (orderId > 0) {
        for (const stage of uncheckedStages) {
          cancelScheduledStageEvent(orderId, stage);
        }
      }

      const changedStages = Array.isArray(rawMsg.changed_stages)
        ? (rawMsg.changed_stages as string[]).filter((s): s is ProductionStageKey =>
            VALID_STAGES.includes(s as ProductionStageKey)
          )
        : [];

      void resolveFullOrder(rawMsg).then((order) => {
        if (!order) return;

        if (orderId <= 0) {
          for (const stage of uncheckedStages) {
            cancelScheduledStageEvent(order.id, stage);
          }
        }

        if (type === 'order_status_updated') {
          if (changedStages.length > 0) {
            scheduleOrderEvent({
              trigger: 'stage_changed',
              order,
              changedStages,
            });
          } else {
            scheduleOrderEvent({
              trigger: 'status_changed',
              order,
            });
          }
        } else {
          scheduleOrderEvent({
            trigger: 'order_updated',
            order,
          });
        }
      });
    }
  };
}

export const actionRealtimeService = new ActionRealtimeService();
