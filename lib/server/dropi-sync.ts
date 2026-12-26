// Dropi → Konnexa: Dropi doesn't document notices, so each order sent through the API is asked for once an hour
// (GET orders/myorders/{id}, https://api.dropi.co/integrations/documentation) until it's delivered or returned.
// A change goes through the same path as Pregona's and LogiGho's: guide, status, novelty and "El envío cambia" flows.
import { db, patchOrderData } from '@/lib/server/db';
import { DropiError, dropiConfig, getDropiOrder, type DropiConfig, type DropiOrderView } from '@/lib/server/dropi';
import { applyShippingUpdate } from '@/lib/server/pregona-hook';
import { dropiStage } from '@/lib/shipping';
import type { OrderItem, OrderStatus } from '@/lib/types';

const SETTINGS = 'dropi_sync';
const EVERY_MS = 55 * 60_000;
const MAX_DAYS = 60;
const PER_RUN = 150;
const OPEN: OrderStatus[] = ['confirmed_by_voice', 'shipped', 'admitted'];

export interface DropiSyncState {
  lastAt?: string;
  after?: string; // the last order looked at, when they didn't all fit in one run
  checked?: number;
  moved?: number;
  failed?: number;
  error?: string | null;
}

export async function getDropiSync(): Promise<DropiSyncState> {
  const { data } = await (await db()).from('settings').select('data').eq('id', SETTINGS).maybeSingle();
  return (data?.data as DropiSyncState) || {};
}
async function saveDropiSync(s: DropiSyncState) {
  const { error } = await (await db()).from('settings').upsert({ id: SETTINGS, data: s });
  if (error) throw new Error(error.message);
}

async function readOne(id: string): Promise<OrderItem | null> {
  const { data } = await (await db()).from('orders').select('data, status').eq('id', id).maybeSingle();
  return data ? { ...(data.data as OrderItem), status: data.status as OrderStatus } : null;
}

// What Dropi says about one order. Only what changed in Dropi since the last look counts: a store may also have
// LogiGho or Pregona telling the same shipment in other words.
async function applyDropi(id: string, v: DropiOrderView): Promise<boolean> {
  const order = await readOne(id);
  if (!order?.dropi?.orderId || !OPEN.includes(order.status)) return false;
  const now = new Date().toISOString();
  const news = v.status !== (order.dropi.state || '') || (v.guide || '') !== (order.dropi.guide || '');
  if (!news) return false;
  const stage = dropiStage(v.status, Boolean(v.guide) && v.guide !== order.dropi.guide);
  if (stage) {
    const r = await applyShippingUpdate(
      order,
      { estado: v.status.replace(/_/g, ' '), novedad: '', guia: v.guide || '', transportadora: v.carrier || '', urlGuia: v.guideUrl || '', stage },
      { source: 'dropi', by: 'Dropi' },
    );
    if (!r.ok) return false;
  }
  // Kept last: if something failed before, the next look tries again.
  const fresh = await readOne(id);
  await patchOrderData(id, { dropi: { ...(fresh?.dropi || order.dropi), state: v.status, guide: v.guide, stateAt: now } });
  return true;
}

// "Actualizar" in the order.
export async function refreshDropiOrder(id: string): Promise<{ ok: true; changed: boolean; state: string; guide: string | null } | { ok: false; error: string }> {
  const cfg = await dropiConfig();
  if (!cfg) return { ok: false, error: 'Conecta Dropi primero (Integraciones → Dropi).' };
  const order = await readOne(id);
  if (!order) return { ok: false, error: 'Pedido no encontrado.' };
  if (!order.dropi?.orderId) return { ok: false, error: 'Este pedido no se envió a Dropi desde Konnexa.' };
  try {
    const v = await getDropiOrder(cfg, order.dropi.orderId);
    return { ok: true, changed: await applyDropi(id, v), state: v.status, guide: v.guide };
  } catch (e) {
    if (!(e instanceof DropiError)) console.error('Dropi:', e);
    return { ok: false, error: e instanceof DropiError ? e.message : 'No pudimos consultar el pedido en Dropi.' };
  }
}

async function toLookAt(after: string): Promise<{ id: string; dropiId: string | number }[]> {
  const { data, error } = await (await db())
    .from('orders')
    .select('id, data')
    .in('status', OPEN)
    .not('data->dropi->>orderId', 'is', null)
    .gte('created_at', new Date(Date.now() - MAX_DAYS * 86400_000).toISOString())
    .gt('id', after)
    .order('id', { ascending: true })
    .limit(PER_RUN);
  if (error) throw new Error(error.message);
  // follow: sent since Konnexa asks for the guide. Older ones only with their button, so that connecting this
  // doesn't write to customers about old news.
  return (data || []).map((r) => ({ id: r.id as string, order: r.data as OrderItem })).map(({ id, order }) => ({ id, dropiId: order.dropi?.follow ? order.dropi.orderId || '' : '' }));
}

export async function syncDropi(cfg: DropiConfig, ms = 20_000): Promise<DropiSyncState> {
  const until = Date.now() + ms;
  const prev = await getDropiSync();
  const now = new Date().toISOString();
  await saveDropiSync({ ...prev, lastAt: now }); // another run at the same time doesn't repeat it
  const all = await toLookAt(prev.after || '');
  const queue = all.slice();
  let last = prev.after || '';
  let checked = 0;
  let moved = 0;
  let failed = 0;
  let stop: string | null = null;
  const worker = async () => {
    while (queue.length && !stop && Date.now() < until) {
      const x = queue.shift()!;
      if (x.dropiId) {
        try {
          checked++;
          if (await applyDropi(x.id, await getDropiOrder(cfg, x.dropiId))) moved++;
        } catch (e) {
          failed++;
          if (!(e instanceof DropiError)) console.error('Dropi, pedido', x.id, e);
          else if (e.denied || e.busy) {
            stop = e.message;
            return;
          }
        }
      }
      if (x.id > last) last = x.id;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const done = !queue.length && !stop && all.length < PER_RUN;
  const state: DropiSyncState = { lastAt: now, after: done ? '' : last, checked, moved, failed, error: stop };
  await saveDropiSync(state);
  return state;
}

// From the scheduled check. With orders left over it goes on in the next one instead of waiting the hour.
export async function processDropiSync() {
  const cfg = await dropiConfig();
  if (!cfg) return;
  const s = await getDropiSync();
  const wait = s.after && !s.error ? 4 * 60_000 : EVERY_MS;
  if (s.lastAt && Date.now() - Date.parse(s.lastAt) < wait) return;
  await syncDropi(cfg);
}
