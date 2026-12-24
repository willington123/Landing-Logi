// Sending Konnexa orders to Hoko (on their own when confirmed, if the store turned it on, or with the button), and the
// guide updates Hoko posts back: tracking number, courier and the order's status.
import { db, patchOrderData, updateOrderStatus } from '@/lib/server/db';
import { GUIDE_STATES, HokoError, createHokoOrder, hokoConfig, hokoOrderDetail } from '@/lib/server/hoko';
import { noveltySince } from '@/lib/novelty';
import { isVoidStatus, type OrderItem, type OrderStatus } from '@/lib/types';

const SENDABLE = new Set(['confirmed_by_voice', 'shipped', 'admitted', 'delivered']);
type HokoState = NonNullable<OrderItem['hoko']>;

async function readOrder(id: string): Promise<OrderItem | null> {
  const { data } = await (await db()).from('orders').select('data, status').eq('id', id).maybeSingle();
  return data ? { ...(data.data as OrderItem), status: data.status as OrderItem['status'] } : null;
}
const patchHoko = (id: string, state: HokoState) => patchOrderData(id, { hoko: state });

export type HokoSendResult = { ok: true; hokoOrderId: number | string | null; courier?: string; already?: boolean } | { ok: false; error: string };

export async function sendOrderToHoko(orderId: string, opts: { force?: boolean } = {}): Promise<HokoSendResult> {
  const cfg = await hokoConfig();
  if (!cfg) return { ok: false, error: 'Conecta Hoko primero (Integraciones → Hoko).' };
  const order = await readOrder(orderId);
  if (!order) return { ok: false, error: 'Pedido no encontrado.' };
  const prev = order.hoko;
  if (prev?.orderId && !opts.force) return { ok: true, hokoOrderId: prev.orderId, already: true };
  if (prev?.sending && Date.now() - new Date(prev.sending).getTime() < 90_000) return { ok: false, error: 'Este pedido se está enviando a Hoko. Espera un momento.' };
  if (isVoidStatus(order.status)) return { ok: false, error: order.status === 'duplicate' ? 'El pedido está marcado como duplicado.' : order.status === 'no_coverage' ? 'El pedido está fuera de cobertura.' : 'El pedido está cancelado.' };
  const link = order.landingPageId ? cfg.links[order.landingPageId] : undefined;
  const fail = async (error: string) => {
    await patchHoko(orderId, { ...(prev || {}), sending: undefined, error, at: new Date().toISOString() });
    return { ok: false as const, error };
  };
  if (!link) return fail(`El producto «${order.productName}» no está vinculado a un stock de Hoko. Vincúlalo en Integraciones → Hoko.`);
  if (!order.address || !order.city) return fail('Al pedido le falta la dirección o la ciudad.');
  await patchHoko(orderId, { ...(prev || {}), sending: new Date().toISOString() });
  try {
    const r = await createHokoOrder(cfg, order, link);
    await patchHoko(orderId, { orderId: r.orderId, courier: r.courier, sentAt: new Date().toISOString(), error: null });
    return { ok: true, hokoOrderId: r.orderId, courier: r.courier };
  } catch (e: any) {
    return fail(e instanceof HokoError ? `Hoko: ${e.message}` : 'No pudimos enviar el pedido a Hoko.');
  }
}

// Called after an order is created or changes status. Never throws.
export async function autoSendToHoko(order: OrderItem, from?: string) {
  try {
    if (!SENDABLE.has(order.status) || (from && SENDABLE.has(from))) return;
    if (order.hoko?.orderId) return;
    const cfg = await hokoConfig();
    if (!cfg?.autoSend) return;
    await sendOrderToHoko(order.id);
  } catch (e) {
    console.error('Hoko:', e);
  }
}

// Hoko → Konnexa: { order_id, guide_id, last_state, guide_histories }. Returns what was done (for the log).
export async function hokoGuideUpdate(body: any): Promise<string> {
  const hokoId = String(body?.order_id ?? '').trim();
  const state = Number(body?.last_state);
  if (!hokoId) return 'Sin order_id.';
  const { data } = await (await db()).from('orders').select('id, data, status').eq('data->hoko->>orderId', hokoId).limit(1);
  const row = data?.[0];
  if (!row) return `Pedido de Hoko ${hokoId}: no está en Konnexa.`;
  const order = { ...(row.data as OrderItem), status: row.status as OrderStatus };
  const info = GUIDE_STATES[state];
  const histories: any[] = Array.isArray(body?.guide_histories) ? body.guide_histories : [];
  const lastNote = String(histories[histories.length - 1]?.description || '').slice(0, 300);
  const cfg = await hokoConfig();
  const detail = cfg ? await hokoOrderDetail(cfg, hokoId).catch(() => null) : null;
  const now = new Date().toISOString();
  await patchOrderData(order.id, {
    hoko: { ...(order.hoko || {}), guideState: Number.isFinite(state) ? state : null, guideStateName: info?.name || null, guide: detail?.guide || order.hoko?.guide || null, updatedAt: now },
    ...(detail?.guide && !order.trackingNumber ? { trackingNumber: detail.guide, carrier: detail.courier || order.hoko?.courier || order.carrier || null, guideAt: now } : {}),
    // The same novelty again (Hoko repeats its notices) doesn't reopen one already solved.
    ...(info?.novelty && !(order.hoko?.guideState === state && order.novelty && (order.novelty.fields?.novelty || '') === lastNote)
      ? { novelty: { reason: 'carrier', text: lastNote || 'Novedad en la transportadora (Hoko)', at: now, since: noveltySince(order, now), by: 'Hoko', sent: false, fields: { novelty: lastNote } } } : {}),
  });
  // Move the order forward only (never back from delivered to shipped).
  const target = info?.status;
  const rank: Partial<Record<OrderStatus, number>> = { shipped: 1, admitted: 2, delivered: 3, returned: 3 };
  if (target && target !== order.status && (rank[target] || 0) > (rank[order.status] || 0)) {
    if (target === 'admitted' && !rank[order.status]) await updateOrderStatus(order.id, 'shipped'); // the "Aviso de envío" flow still runs
    await updateOrderStatus(order.id, target);
  }
  return `Pedido ${order.orderNumber}: guía ${info?.name || `estado ${state}`}${target && target !== order.status ? ` → ${target}` : ''}.`;
}
