// Pregona ↔ Konnexa, the calls Pregona makes to us (it doesn't sign them: the store's secret goes with each call):
// - GET  /api/pregona/pedidos/<org>  → whether an order is confirmed (Pregona reads it before dispatching).
// - POST /api/pregona/webhook/<org>  → the carrier's status of a sale: guide generated, in transit, novelty, delivered…
// A shipping update saves the guide and the status, moves the order forward and starts the store's flows
// ("El envío cambia" → WhatsApp to the customer).
import { noveltySince } from '@/lib/novelty';
import { randomBytes, timingSafeEqual } from 'crypto';
import { db, patchOrderData, updateOrderStatus } from '@/lib/server/db';
import { closedStage, isClosedText, sameGuide, STAGE_STATUS, shipStageLabel, shipStageOf, type ShipStage } from '@/lib/shipping';
import { statusLabel } from '@/lib/flows';
import { isVoidStatus, type OrderItem, type OrderStatus } from '@/lib/types';

export const newPregonaHookKey = () => randomBytes(24).toString('base64url');

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const hookKeyOk = (given: string, stored?: string) => Boolean(stored && given && same(given, stored));

const clean = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// ---------- reading an order ----------

// What Pregona reads: our status in its words. CONFIRMADO = the customer confirmed, it can be dispatched.
const STATE: Record<OrderStatus, string> = {
  pending_call: 'PENDIENTE',
  retry_scheduled: 'PENDIENTE',
  calling: 'PENDIENTE',
  needs_review: 'PENDIENTE',
  unanswered: 'PENDIENTE',
  confirmed_by_voice: 'CONFIRMADO',
  shipped: 'ENVIADO',
  admitted: 'ENVIADO',
  delivered: 'ENTREGADO',
  returned: 'DEVUELTO',
  cancelled: 'CANCELADO',
  duplicate: 'CANCELADO',
  no_coverage: 'CANCELADO',
} as Record<OrderStatus, string>;

export function pregonaOrderView(o: OrderItem) {
  const estado = STATE[o.status] || 'PENDIENTE';
  return {
    id_externo: o.pregona?.idExterno || o.id,
    id_pregona: o.pregona?.id || null,
    pedido: o.orderNumber,
    estado,
    confirmado: ['CONFIRMADO', 'ENVIADO', 'ENTREGADO', 'DEVUELTO'].includes(estado),
    confirmado_en: o.confirmedAt || null,
    cancelado: estado === 'CANCELADO',
    guia: o.trackingNumber || null,
    url_guia: o.trackingUrl || null,
    transportadora: o.carrier || null,
  };
}

const read = (rows: { data: unknown; status: string }[] | null) => (rows || []).map((r) => ({ ...(r.data as OrderItem), status: r.status as OrderStatus }));

// By id_externo ("ord-…", our order id unless an older send used another one). Parts of a split sale ("…-1") too.
// Also by the order number the store sees: "SH-1492"/"sh-1492" (Shopify), "#1492" or "1492", "LP-56133" (landing,
// WhatsApp or manual orders) — the newest order with that number.
export async function findByExterno(idExterno: string): Promise<OrderItem | null> {
  const id = clean(idExterno, 100).replace(/^#/, '');
  if (!/^[\w.-]{1,100}$/.test(id)) return null;
  // Pregona may show our id with its page's prefix in front: "SEC-ord-mxw2i4u7-cmliw" → "ord-mxw2i4u7-cmliw".
  const ours = id.match(/(?:^|[-_])(ord-[\w-]+)$/i)?.[1];
  const tries = Array.from(new Set([id, id.replace(/-\d{1,2}$/, ''), ...(ours ? [ours, ours.replace(/-\d{1,2}$/, '')] : [])]));
  for (const x of tries) {
    const { data } = await (await db()).from('orders').select('data, status').eq('id', x).limit(1);
    const hit = read(data)[0];
    if (hit) return hit;
    const { data: d2 } = await (await db()).from('orders').select('data, status').eq('data->pregona->>idExterno', x).limit(1);
    const hit2 = read(d2)[0];
    if (hit2) return hit2;
  }
  return findByNumber(id);
}

async function findByNumber(id: string): Promise<OrderItem | null> {
  const numbers = /^\d{1,20}$/.test(id) ? [`SH-${id}`] : [id];
  for (const n of numbers) {
    const pattern = n.replace(/[\\%_]/g, (c) => `\\${c}`); // exact match, any letter case
    const { data } = await (await db())
      .from('orders')
      .select('data, status')
      .ilike('data->>orderNumber', pattern)
      .order('created_at', { ascending: false })
      .limit(1);
    const hit = read(data)[0];
    if (hit) return hit;
  }
  return null;
}

// Several at once (?ids=a,b,c), or the last orders sent to Pregona.
export async function pregonaOrders(ids: string[]): Promise<OrderItem[]> {
  if (ids.length) {
    const out: OrderItem[] = [];
    for (const id of ids.slice(0, 100)) {
      const o = await findByExterno(id);
      if (o) out.push(o);
    }
    return out;
  }
  const { data } = await (await db()).from('orders').select('data, status').not('data->pregona', 'is', null).order('created_at', { ascending: false }).limit(200);
  return read(data);
}

// ---------- shipping updates ----------

const pick = (b: any, keys: string[], max: number) => {
  for (const k of keys) {
    const v = b?.[k];
    if (v !== undefined && v !== null && String(v).trim()) return clean(v, max);
  }
  return '';
};

// The guide's link: only a real web address (http/https), so nothing else ends up in a message to the customer.
export function linkOf(v: string): string {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

const RANK: Partial<Record<OrderStatus, number>> = { shipped: 1, admitted: 2, delivered: 3, returned: 3 };

// Body: { id_externo, guia, transportadora, estado, novedad?, url_guia?, fecha? } (a few other spellings are accepted too).
// Returns what was done, for the log in Integraciones.
export async function pregonaShippingUpdate(body: any): Promise<{ ok: boolean; status: number; result: string }> {
  const idExterno = pick(body, ['id_externo', 'idExterno', 'external_id', 'pedido', 'order_id'], 100);
  if (!idExterno) return { ok: false, status: 400, result: 'Falta id_externo.' };
  const estado = pick(body, ['estado', 'estado_transportadora', 'status', 'estado_guia'], 120);
  const novedad = pick(body, ['novedad', 'detalle_novedad', 'novelty'], 300);
  const guia = pick(body, ['guia', 'numero_guia', 'guide', 'tracking'], 60);
  const transportadora = pick(body, ['transportadora', 'carrier', 'courier'], 60);
  const urlGuia = linkOf(pick(body, ['url_guia', 'link_guia', 'guia_url', 'tracking_url'], 500));
  if (!estado && !guia && !novedad && !urlGuia) return { ok: false, status: 400, result: `${idExterno}: falta estado, guía, link o novedad.` };
  const order = await findByExterno(idExterno);
  if (!order) return { ok: false, status: 404, result: `${idExterno}: no está en Konnexa.` };

  return applyShippingUpdate(order, { estado, novedad, guia, transportadora, urlGuia }, { source: 'pregona', by: 'Pregona' });
}

export interface ShippingFields {
  estado: string;
  novedad: string;
  guia: string;
  transportadora: string;
  urlGuia: string;
  unsure?: boolean; // a closed guide whose previous state was a novelty: don't guess how it ended
  stage?: ShipStage | null; // when the sender already says what kind of change it is (LogiGho's event type)
}

// One carrier update on one order (Pregona, LogiGho): save the guide, its link and the status, move the order
// forward and start the "El envío cambia" flows. Repeats change nothing.
export async function applyShippingUpdate(order: OrderItem, f: ShippingFields, from: { source: string; by: string }): Promise<{ ok: boolean; status: number; result: string }> {
  const { estado, novedad, guia, transportadora, urlGuia } = f;
  const before = order.shipStatus ? [order.shipStatus, ...(order.shipStatus.history || [])] : [];
  const stage: ShipStage | null = f.stage || (isClosedText(estado) && !f.unsure ? closedStage(before) : null) || shipStageOf(estado, novedad) || (guia && !order.trackingNumber ? 'guide' : null);
  const now = new Date().toISOString();
  const text = estado || (stage ? shipStageLabel(stage) : 'Actualización');
  const prev = order.shipStatus;
  // The same update twice (the sender retries): nothing to do.
  const newUrl = Boolean(urlGuia && urlGuia !== order.trackingUrl);
  if (prev && prev.text === text && (prev.novelty || '') === novedad && (!guia || sameGuide(guia, order.trackingNumber)) && !newUrl)
    return { ok: true, status: 200, result: `Pedido ${order.orderNumber}: sin cambios (${text}).` };
  const entry = { at: now, text, stage, novelty: novedad || null };
  const newGuide = guia && !sameGuide(guia, order.trackingNumber); // written another way (zeros, spaces): the order keeps its own
  await patchOrderData(order.id, {
    shipStatus: { stage, text, novelty: novedad || null, at: now, source: from.source, history: [entry, ...(prev?.history || [])].slice(0, 20) },
    ...(newGuide ? { trackingNumber: guia, guideAt: now } : {}),
    ...(newUrl ? { trackingUrl: urlGuia } : {}),
    ...(transportadora && (newGuide || !order.carrier) ? { carrier: transportadora } : {}),
    ...(stage === 'novelty' ? { novelty: { reason: 'carrier', text: novedad || text, at: now, since: noveltySince(order, now), by: from.by, sent: false, fields: { novelty: novedad || text, guide: guia || order.trackingNumber || '', carrier: transportadora || order.carrier || '' } } } : {}),
  });
  // Move the order forward only (never back from delivered to shipped). Its own flows run here ("Aviso de envío").
  const target = stage ? STAGE_STATUS[stage] : null;
  let moved = '';
  // Its status now: another notice may have moved it since it was read.
  const { data: row } = target ? await (await db()).from('orders').select('status').eq('id', order.id).maybeSingle() : { data: null };
  const current = (row?.status as OrderStatus) || order.status;
  if (target && !isVoidStatus(current) && target !== current && (RANK[target] || 0) > (RANK[current] || 0)) {
    // The carrier took it before any notice of its guide: it goes through "Enviado", so the "Aviso de envío" flow still runs.
    if (target === 'admitted' && !RANK[current]) await updateOrderStatus(order.id, 'shipped');
    await updateOrderStatus(order.id, target);
    moved = ` → pedido ${statusLabel(target)}`;
  }
  // "El envío cambia" flows (guide generated, in transit, novelty…): the customer hears about it.
  if (stage) {
    const fresh = { ...order, status: target && moved ? target : order.status, shipStatus: { stage, text, novelty: novedad || null, at: now, source: from.source }, trackingNumber: newGuide ? guia : order.trackingNumber, trackingUrl: urlGuia || order.trackingUrl, carrier: transportadora || order.carrier } as OrderItem;
    await (await import('@/lib/server/flows')).emitFlowEvent({ type: 'shipping_update', order: fresh, stage, key: stage === 'novelty' ? (novedad || text).slice(0, 80) : '' });
  }
  return { ok: true, status: 200, result: `Pedido ${order.orderNumber}: ${text}${guia ? ` · guía ${guia}` : ''}${newUrl ? ' · link de la guía' : ''}${novedad ? ` · novedad: ${novedad}` : ''}${moved}${!stage && isClosedText(estado) && (order.status === 'shipped' || order.status === 'admitted') ? ' · revisa si se entregó o se devolvió' : ''}.` };
}

// ---------- who is calling ----------

// The store exists and the call carries its secret (Authorization: Bearer <llave>, or ?k=<llave>).
export async function pregonaCaller(req: Request, orgId: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const org = String(orgId || '');
  if (!/^[\w-]{1,80}$/.test(org)) return { ok: false, status: 404, error: 'tienda no encontrada' };
  const { rawDb } = await import('@/lib/server/supabase');
  const { data } = await rawDb().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!data) return { ok: false, status: 404, error: 'tienda no encontrada' };
  const { storedIntegrations } = await import('@/lib/server/integrations');
  const s = (await storedIntegrations(org)).pregona;
  const auth = req.headers.get('authorization') || '';
  const given = (/^Bearer\s+(\S+)$/i.exec(auth)?.[1] || new URL(req.url).searchParams.get('k') || '').trim();
  const what = req.method === 'GET' ? 'lectura de pedidos' : 'aviso de envío';
  if (!s?.hookKey) return { ok: false, status: 403, error: 'Pregona no está conectado en esta tienda' };
  if (!hookKeyOk(given, s.hookKey)) {
    // Shown in Integraciones → Pregona, so a wrong or old key is visible (never the key itself).
    const { runWithOrg } = await import('@/lib/server/tenant');
    await runWithOrg(org, () => notePregonaHook(`Llamada rechazada (${what}): ${given ? 'la llave no es la de ahora (¿se cambió con «Nueva»?)' : 'llegó sin llave'}.`, 10)).catch(() => {});
    return { ok: false, status: 401, error: 'llave no válida' };
  }
  return { ok: true };
}

// Pregona reads our orders every few minutes: keep only when it last did (at most one write a minute).
export async function notePregonaRead() {
  const { storedIntegrations, updateIntegrations } = await import('@/lib/server/integrations');
  const { currentOrgId } = await import('@/lib/server/tenant');
  const last = (await storedIntegrations(await currentOrgId())).pregona?.lastReadAt;
  if (last && Date.now() - new Date(last).getTime() < 60_000) return;
  await updateIntegrations((st) => (st.pregona ? { ...st, pregona: { ...st.pregona, lastReadAt: new Date().toISOString() } } : st)).catch(() => {});
}

// Last calls received, to check the setup from Integraciones → Pregona. quietMinutes: skip the same line if it's
// already the newest one and that recent (rejected calls repeat every few minutes).
export async function notePregonaHook(result: string, quietMinutes = 0) {
  const { updateIntegrations } = await import('@/lib/server/integrations');
  const line = result.slice(0, 300);
  await updateIntegrations((st) => {
    if (!st.pregona) return st;
    const top = st.pregona.hookLog?.[0];
    if (quietMinutes && top && top.result === line && Date.now() - new Date(top.at).getTime() < quietMinutes * 60_000) return st;
    return { ...st, pregona: { ...st.pregona, hookLog: [{ at: new Date().toISOString(), result: line }, ...(st.pregona.hookLog || [])].slice(0, 15) } };
  }).catch(() => {});
}
