// The one name each order status has in the whole panel, the Excel, the automations and the MCP connector.
// The customer-facing wording (the assistant) is separate: lib/server/bot.ts.
import type { OrderStatus } from '@/lib/types';

export const ORDER_STATUS_NAME: Record<OrderStatus, string> = {
  pending_call: 'Pendiente',
  retry_scheduled: 'Pendiente', // still waiting to be confirmed: a call will be tried again
  calling: 'Llamando',
  needs_review: 'Por revisar',
  unanswered: 'No contesta',
  confirmed_by_voice: 'Confirmado',
  shipped: 'Enviado',
  admitted: 'Admitido',
  delivered: 'Entregado',
  returned: 'Devuelto',
  cancelled: 'Cancelado',
  duplicate: 'Duplicado',
  no_coverage: 'Fuera de cobertura',
};
export const orderStatusName = (s: string): string => ORDER_STATUS_NAME[s as OrderStatus] || s;
