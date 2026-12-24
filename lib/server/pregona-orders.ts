// Sending Konnexa orders to Pregona (only the ones created in Konnexa: Shopify orders reach Pregona from Shopify) (on their own when the store turned it on, or with the button in the order),
// and cancelling them there when the order is cancelled in Konnexa.
import { db, patchOrderData } from '@/lib/server/db';
import { PregonaError, buildSale, cancelSale, postSale, pregonaConfig, pregonaMissing, pregonaPlan } from '@/lib/server/pregona';
import { isVoidStatus, type OrderItem } from '@/lib/types';

const CONFIRMED = new Set(['confirmed_by_voice', 'shipped', 'admitted', 'delivered']);
type PregonaState = NonNullable<OrderItem['pregona']>;

async function readOrder(id: string): Promise<OrderItem | null> {
  const { data } = await (await db()).from('orders').select('data, status').eq('id', id).maybeSingle();
  return data ? { ...(data.data as OrderItem), status: data.status as OrderItem['status'] } : null;
}
// The id Pregona keeps for a new sale: the order number the store sees (CA-46950), so both sides talk about the same
// number. Order numbers are random and could repeat in a store: then our internal id's end goes after it.
async function newExternalId(order: OrderItem): Promise<string> {
  const num = String(order.orderNumber || '').trim().replace(/^#/, '');
  if (!/^[A-Za-z0-9][\w-]{2,40}$/.test(num) || /-\d{1,2}$/.test(num)) return order.id;
  const { data } = await (await db()).from('orders').select('id').neq('id', order.id).or(`data->>orderNumber.eq.${num},data->pregona->>idExterno.eq.${num}`).limit(1);
  return data?.length ? `${num}-${order.id.slice(-5)}` : num;
}

const patchPregona = (id: string, state: PregonaState, extra: Record<string, unknown> = {}) => patchOrderData(id, { pregona: state, ...extra });

export type PregonaSendResult = { ok: true; state: PregonaState; already?: boolean } | { ok: false; error: string; state?: PregonaState };

// Missing data typed in the order (barrio, and the optional cédula) is saved on the order first.
export async function sendOrderToPregona(orderId: string, fix: { document?: string; neighborhood?: string } = {}): Promise<PregonaSendResult> {
  const cfg = await pregonaConfig();
  if (!cfg) return { ok: false, error: 'Conecta Pregona primero (Integraciones → Pregona).' };
  let order = await readOrder(orderId);
  if (!order) return { ok: false, error: 'Pedido no encontrado.' };
  if (order.source === 'shopify') return { ok: false, error: 'Los pedidos de Shopify llegan a Pregona directo desde Shopify: Konnexa solo envía los pedidos creados en Konnexa.' };
  const extra: Record<string, unknown> = {};
  const doc = (fix.document || '').replace(/\D/g, '').slice(0, 15);
  const barrio = (fix.neighborhood || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (doc) extra.document = doc;
  if (barrio) extra.neighborhood = barrio;
  if (doc || barrio) {
    await patchOrderData(orderId, extra);
    order = { ...order, ...extra };
  }
  const prev = order.pregona;
  // An approved sale isn't updated by sending it again: changes are made in Pregona.
  if (prev?.estado === 'APROBADA') return { ok: true, state: prev, already: true };
  if (prev?.sending && Date.now() - new Date(prev.sending).getTime() < 90_000) return { ok: false, error: 'Este pedido se está enviando a Pregona. Espera un momento.' };
  if (isVoidStatus(order.status)) return { ok: false, error: order.status === 'duplicate' ? 'El pedido está marcado como duplicado.' : order.status === 'no_coverage' ? 'El pedido está fuera de cobertura.' : 'El pedido está cancelado.' };
  const plan = pregonaPlan(cfg, order);
  const fail = async (error: string) => {
    const state = { ...(prev || {}), sending: undefined, error, at: new Date().toISOString() };
    await patchPregona(orderId, state);
    return { ok: false as const, error, state };
  };
  const missing = pregonaMissing(order, plan);
  if (missing.length || !plan.ok) return fail(`Falta ${missing.join(', ')}.`);
  const idExterno = prev?.idExterno || (await newExternalId(order));
  await patchPregona(orderId, { ...(prev || {}), idExterno, sending: new Date().toISOString() });
  try {
    const r = await postSale(cfg, buildSale(cfg, { ...order, pregona: { ...(prev || {}), idExterno } }, plan));
    const state: PregonaState = { idExterno, id: r.id, estado: r.estado, repetida: r.repetida, problemas: r.problemas, storeId: plan.storeId, sentAt: new Date().toISOString(), error: null };
    await patchPregona(orderId, state);
    return { ok: true, state };
  } catch (e: any) {
    return fail(e instanceof PregonaError ? e.message : 'No pudimos enviar el pedido a Pregona.');
  }
}

// Called after an order is created or changes status. Never throws.
export async function autoPregona(order: OrderItem, from?: string) {
  try {
    if (isVoidStatus(order.status)) {
      if (from && !isVoidStatus(from) && order.pregona?.id && !order.pregona.cancel?.cancelled) await cancelInPregona(order);
      return;
    }
    if (order.pregona?.id || order.pregona?.estado) return; // already there (APROBADA or FRENADA: fixed by hand)
    if (order.source === 'shopify') return; // Shopify sends its own orders to Pregona
    const cfg = await pregonaConfig();
    if (!cfg || cfg.autoSend === 'off') return;
    const now = from === undefined; // just created
    if (cfg.autoSend === 'created' ? !now : !(CONFIRMED.has(order.status) && !(from && CONFIRMED.has(from)))) return;
    await sendOrderToPregona(order.id);
  } catch (e) {
    console.error('Pregona:', e);
  }
}

export async function cancelInPregona(order: OrderItem) {
  const cfg = await pregonaConfig();
  const p = order.pregona;
  if (!cfg || !p?.storeId) return;
  const at = new Date().toISOString();
  try {
    const r = await cancelSale(cfg, p.idExterno || order.id, p.storeId);
    const reason = r.missing ? 'No estaba en Pregona.' : r.cancelled ? null : r.reason || 'Ya tiene guía: pide en Pregona que anulen la guía.';
    await patchPregona(order.id, { ...p, ...(r.cancelled ? { estado: 'CANCELADA' } : {}), cancel: { at, cancelled: r.cancelled, reason } });
  } catch (e: any) {
    await patchPregona(order.id, { ...p, cancel: { at, cancelled: false, reason: e instanceof PregonaError ? e.message : 'No pudimos cancelar en Pregona.' } });
  }
}
