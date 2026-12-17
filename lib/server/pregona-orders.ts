// Sending Konnexa orders to Pregona (on their own when the store turned it on, or with the button in the order),
// and cancelling them there when the order is cancelled in Konnexa.
import { db, patchOrderData } from '@/lib/server/db';
import { PregonaError, buildSale, cancelSale, postSale, pregonaConfig, pregonaExternalId, pregonaMissing } from '@/lib/server/pregona';
import type { OrderItem } from '@/lib/types';

const CONFIRMED = new Set(['confirmed_by_voice', 'shipped', 'delivered']);
type PregonaState = NonNullable<OrderItem['pregona']>;

async function readOrder(id: string): Promise<OrderItem | null> {
  const { data } = await (await db()).from('orders').select('data, status').eq('id', id).maybeSingle();
  return data ? { ...(data.data as OrderItem), status: data.status as OrderItem['status'] } : null;
}
const patchPregona = (id: string, state: PregonaState, extra: Record<string, unknown> = {}) => patchOrderData(id, { pregona: state, ...extra });

export type PregonaSendResult = { ok: true; state: PregonaState; already?: boolean } | { ok: false; error: string; state?: PregonaState };

// Missing data typed in the order (barrio, and the optional cédula) is saved on the order first.
export async function sendOrderToPregona(orderId: string, fix: { document?: string; neighborhood?: string } = {}): Promise<PregonaSendResult> {
  const cfg = await pregonaConfig();
  if (!cfg) return { ok: false, error: 'Conecta Pregona primero (Integraciones → Pregona).' };
  let order = await readOrder(orderId);
  if (!order) return { ok: false, error: 'Pedido no encontrado.' };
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
  if (order.status === 'cancelled') return { ok: false, error: 'El pedido está cancelado.' };
  const link = order.landingPageId ? cfg.links[order.landingPageId] : undefined;
  const fail = async (error: string) => {
    const state = { ...(prev || {}), sending: undefined, error, at: new Date().toISOString() };
    await patchPregona(orderId, state);
    return { ok: false as const, error, state };
  };
  const missing = pregonaMissing(order, link);
  if (missing.length || !link) return fail(`Falta ${missing.join(', ')}.`);
  const idExterno = pregonaExternalId(order);
  await patchPregona(orderId, { ...(prev || {}), idExterno, sending: new Date().toISOString() });
  try {
    const r = await postSale(cfg, buildSale(cfg, order, link));
    const state: PregonaState = { idExterno, id: r.id, estado: r.estado, repetida: r.repetida, problemas: r.problemas, storeId: link.storeId, sentAt: new Date().toISOString(), error: null };
    await patchPregona(orderId, state);
    return { ok: true, state };
  } catch (e: any) {
    return fail(e instanceof PregonaError ? e.message : 'No pudimos enviar el pedido a Pregona.');
  }
}

// Called after an order is created or changes status. Never throws.
export async function autoPregona(order: OrderItem, from?: string) {
  try {
    if (order.status === 'cancelled') {
      if (from && from !== 'cancelled' && order.pregona?.id && !order.pregona.cancel?.cancelled) await cancelInPregona(order);
      return;
    }
    if (order.pregona?.id || order.pregona?.estado) return; // already there (APROBADA or FRENADA: fixed by hand)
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
