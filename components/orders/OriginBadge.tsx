// Small tag with where an order came from. Only the origins worth telling apart at a glance:
// a Shopify order, a Shopify abandoned cart recovered by WhatsApp, and the WhatsApp assistant.
import type { OrderItem } from '@/lib/types';

const STYLE: Partial<Record<NonNullable<OrderItem['source']>, { label: string; cls: string; title: string }>> = {
  shopify: { label: 'Shopify', cls: 'bg-[#5E8E3E]/10 text-[#3F6B28] ring-[#5E8E3E]/25', title: 'Pedido hecho en la tienda Shopify' },
  shopify_cart: { label: '🛒 Carrito', cls: 'bg-amber-50 text-amber-800 ring-amber-600/25', title: 'Carrito abandonado de Shopify recuperado por WhatsApp' },
  whatsapp_bot: { label: '✨ Asistente', cls: 'bg-violet-50 text-violet-700 ring-violet-600/20', title: 'Pedido tomado por el asistente de WhatsApp' },
};

export function OriginBadge({ order }: { order: Pick<OrderItem, 'source'> }) {
  const s = order.source ? STYLE[order.source] : undefined;
  if (!s) return null;
  return (
    <span title={s.title} className={`inline-flex items-center text-[10px] font-semibold font-sans px-1.5 py-0.5 rounded ring-1 ring-inset whitespace-nowrap ${s.cls}`}>
      {s.label}
    </span>
  );
}
