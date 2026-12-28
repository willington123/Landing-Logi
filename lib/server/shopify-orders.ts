// Shopify orders → Konnexa. With "Traer pedidos de Shopify" on, each "Creación de pedido" webhook (orders/create)
// becomes an order in Pedidos (Por confirmar, contraentrega) and, optionally, the customer gets a WhatsApp
// confirmation template: the store's confirmation template or another one chosen for Shopify. Its buttons work
// like a landing order's: the first confirms the order, the second cancels it.
import { createOrder, db, patchOrderData } from '@/lib/server/db';
import { getShopifySettings, phoneOf, cleanCity } from '@/lib/server/shopify-carts';
import { sendOrderConfirmation } from '@/lib/server/wa-actions';
import { onNewOrder } from '@/lib/server/voice-actions';
import { localPhoneDigits } from '@/lib/order-form';
import { access } from '@/lib/server/billing';
import { currentOrgId } from '@/lib/server/tenant';
import type { OrderItem } from '@/lib/types';

const clean = (v: unknown, max = 160) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v: unknown) => Math.round(Number(v) || 0);
const titleCase = (v: string) => v.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());

// null = the store doesn't bring orders (the caller keeps its usual answer).
export async function importShopifyOrder(body: any): Promise<{ kept: boolean; why: string } | null> {
  const s = await getShopifySettings();
  if (!s.importOrders) return null;
  if ((await access(await currentOrgId())).noSales) return { kept: false, why: 'Tu plan es solo para agendar: los pedidos de Shopify no se traen.' };
  const shopifyId = clean(body?.id, 40);
  const ref = clean(body?.name, 30) || `#${clean(body?.order_number, 20)}`;
  if (!shopifyId) return { kept: false, why: 'Pedido sin identificador.' };
  if (body?.test) return { kept: false, why: `Pedido de prueba de Shopify ${ref}: no se trae.` };
  if (s.onlyCod !== false && ['paid', 'refunded', 'partially_refunded'].includes(String(body?.financial_status || ''))) {
    return { kept: false, why: `Pedido ${ref} pagado en línea: no se trae (solo contraentrega).` };
  }

  // Shopify repeats a webhook when it doesn't get an answer in time: one order per Shopify order.
  const { data: dup } = await (await db()).from('orders').select('id').eq('data->>shopifyId', shopifyId).limit(1);
  if (dup?.length) return { kept: false, why: `Pedido ${ref} ya estaba en Konnexa.` };

  const ship = body?.shipping_address || body?.billing_address || {};
  const items = (Array.isArray(body?.line_items) ? body.line_items : [])
    .slice(0, 20)
    .map((li: any) => ({
      title: clean([li.title, li.variant_title].filter(Boolean).join(' - '), 120),
      qty: Math.max(1, Number(li.quantity) || 1),
      price: Math.round(Number(li.price) || 0),
      productId: li.product_id ? String(li.product_id) : undefined,
      variantId: li.variant_id ? String(li.variant_id) : undefined,
    }))
    .filter((li: { title: string }) => li.title);
  if (!items.length) return { kept: false, why: `Pedido ${ref} sin productos.` };
  const phone = phoneOf(body);
  const country = /mex/i.test(ship.country || '') ? 'México' : 'Colombia';
  const name = clean([ship.first_name || body?.customer?.first_name, ship.last_name || body?.customer?.last_name].filter(Boolean).join(' '), 120)
    .replace(/(^|\s)['-]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const now = new Date().toISOString();
  const order: OrderItem = {
    id: `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    orderNumber: `SH-${clean(body?.order_number, 20) || shopifyId.slice(-6)}`,
    landingPageId: '',
    productName: items.map((i: { title: string }) => i.title).join(' + ').slice(0, 160),
    comboName: items.map((i: { title: string; qty: number }) => `${i.qty} x ${i.title}`).join(', ').slice(0, 200),
    units: items.reduce((n: number, i: { qty: number }) => n + i.qty, 0),
    totalAmount: money(body?.total_price),
    customerName: name ? titleCase(name) : 'Cliente Shopify',
    phone: phone ? localPhoneDigits(phone, country) : '',
    email: clean(body?.email || body?.contact_email, 120) || undefined,
    department: clean(ship.province, 80),
    city: cleanCity(ship.city),
    address: clean([ship.address1, ship.address2].filter(Boolean).join(', '), 200),
    notes: clean([`Pedido de Shopify ${ref}.`, body?.note].filter(Boolean).join(' '), 300),
    paymentMethod: 'cash_on_delivery',
    status: 'pending_call',
    source: 'shopify',
    shopifyId,
    shopifyName: ref,
    shopifyItems: items,
    utmSource: clean(body?.source_name, 40) === 'web' || !body?.source_name ? 'shopify' : `shopify-${clean(body.source_name, 30)}`,
    createdAt: now,
  };
  await createOrder(order);

  let note = '';
  if (s.confirmOrders !== false) {
    if (!phone) note = ' Sin celular: no se envió confirmación.';
    else {
      const whatsapp = await sendOrderConfirmation(order, { currency: clean(body?.currency, 5) || 'COP', country, template: s.confirmTemplate || null }).catch((e: any) => ({
        ok: false,
        error: e?.message || String(e),
        at: now,
      }));
      if (whatsapp) {
        await patchOrderData(order.id, { whatsapp }).catch(() => {});
        note = whatsapp.ok ? ' Confirmación enviada por WhatsApp.' : ` No se envió la confirmación: ${whatsapp.error}`;
      } else note = ' No hay plantilla de confirmación elegida.';
    }
  }
  // AI confirmation call (if the store uses calls), like any other new order.
  await onNewOrder(order).catch(() => {});
  return { kept: true, why: `Pedido ${ref} traído como ${order.orderNumber}.${note}` };
}
