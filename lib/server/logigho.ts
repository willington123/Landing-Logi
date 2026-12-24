// LogiGho → Konnexa: LogiGho (Logi Connect → Mis conexiones → Avisos automáticos) posts a notice every time a guide
// changes: created, in transit, novelty, delivered… Konnexa finds the order, saves the guide, its link and the status,
// moves the order forward and starts the "El envío cambia" flows (the customer's WhatsApp) — the same as Pregona's.
// Notices are signed with Standard Webhooks (HMAC-SHA256, the store's "whsec_…" key, saved encrypted).
// LogiGho doesn't send our order id: the order is found by its guide number, by a reference if there is one, or by
// the customer's phone ("Incluir datos del destinatario" must be on for that).
import { createHmac, timingSafeEqual } from 'crypto';
import { db } from '@/lib/server/db';
import { decrypt } from '@/lib/server/secrets';
import { storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { samePhone } from '@/lib/server/wa-store';
import { normalizePhone } from '@/lib/phone';
import { applyShippingUpdate, findByExterno, linkOf } from '@/lib/server/pregona-hook';
import { guideForms, isClosedText, isPaidGuide, sameGuide, shipStageOf, type ShipStage } from '@/lib/shipping';
import { VOID_STATUS_FILTER, type OrderItem, type OrderStatus } from '@/lib/types';

export interface LogiGhoStored {
  secret?: string; // encrypted "whsec_…"
  log?: { at: string; result: string }[];
  done?: string[]; // last webhook-id values applied (LogiGho may send a notice twice). Not the ones without an order: «Reenviar» in LogiGho tries them again
  connectedAt: string;
  api?: { id: string; secret: string; key: string; stores?: string[]; at: string }; // sealed keys of the API (lib/server/logigho-api.ts)
}

export const SECRET_RE = /^whsec_[A-Za-z0-9+/=_-]{16,200}$/;

// ---------- signature (Standard Webhooks) ----------

// webhook-signature: "v1,<base64> v1,<base64>…" = base64(HMAC-SHA256(base64-decoded key, "<id>.<timestamp>.<body>")).
export function signatureOk(secret: string, id: string, timestamp: string, body: string, header: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || !id || !timestamp || !header) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 5 * 60) return false; // old or replayed
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = Buffer.from(createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64'));
  return header.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) return false;
    const got = Buffer.from(sig);
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

// ---------- event → shipping stage ----------

const EVENT_STAGE: Record<string, ShipStage | null> = {
  'pedido.creado': 'guide',
  'pedido.etiqueta_lista': 'guide',
  'pedido.en_transito': 'transit',
  'pedido.con_novedad': 'novelty',
  'pedido.novedad_detalle': 'novelty',
  'pedido.entregado': 'delivered',
  'pedido.devolucion': 'returned',
  'pedido.perdido': 'novelty',
  'pedido.anulado': null, // noted, but nothing is sent to the customer
  'pedido.estado_actualizado': null, // the carrier's own words decide (e.g. "en reparto")
};

// When the type doesn't say it: the carrier's words, then LogiGho's category. INICIAL = the carrier hasn't moved it, so
// something like "En bodega" there is the store's, unless the words say it was admitted, picked up, in transit or
// entered the carrier's warehouse ("Ingreso a bodega", "Centro acopio").
const CATEGORY_STAGE: Record<string, ShipStage> = { INICIAL: 'guide', EN_TRANSITO: 'transit', NOVEDAD: 'novelty', ENTREGADO: 'delivered', DEVOLUCION: 'returned' };
function stageByCategory(categoria: string, texto: string, novedad: string): ShipStage | null {
  const said = isPaidGuide(texto) ? 'delivered' : shipStageOf(texto, novedad);
  const cat = categoria.toUpperCase();
  if (cat === 'INICIAL' && said === 'transit' && !/tr[aá]nsito|en camino|admitid|admisi[oó]n|recogid|recolectad|ingres\w* a (la )?bodega|acopio/i.test(texto)) return 'guide';
  return said || CATEGORY_STAGE[cat] || null;
}

const clean = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// ---------- finding the order ----------

const read = (rows: { data: unknown; status: string }[] | null) => (rows || []).map((r) => ({ ...(r.data as OrderItem), status: r.status as OrderStatus }));
const ACTIVE: OrderStatus[] = ['confirmed_by_voice', 'shipped', 'admitted', 'delivered', 'returned'];

export async function findOrderForGuide(guia: string, refs: string[], phone: string): Promise<{ order: OrderItem; by: string } | null> {
  const d = await db();
  if (guia) {
    const { data } = await d.from('orders').select('data, status').in('data->>trackingNumber', guideForms(guia)).limit(1);
    const hit = read(data)[0];
    if (hit) return { order: hit, by: 'guía' };
  }
  for (const ref of refs) {
    if (!/^[\w.#-]{2,60}$/.test(ref)) continue;
    const r = ref.replace(/^#/, '');
    // Our id, Pregona's idExterno or the order number in any form: "SH-1497", "sh-1497", "#1497", "1497", "LP-…".
    // A bare number may be LogiGho's own id: it's read as a Shopify order only when written "#1497".
    const byNumber = /^\d+$/.test(r) && !ref.startsWith('#') ? null : await findByExterno(r).catch(() => null);
    if (byNumber) return { order: byNumber, by: 'referencia' };
    const { data } = await d.from('orders').select('data, status').eq('data->pregona->>id', r).limit(1);
    const hit = read(data)[0];
    if (hit) return { order: hit, by: 'referencia' };
  }
  const ph = normalizePhone(phone || '');
  if (ph && ph.length >= 10) {
    const { data } = await d
      .from('orders')
      .select('data, status')
      .gte('created_at', new Date(Date.now() - 30 * 86400_000).toISOString())
      .not('status', 'in', VOID_STATUS_FILTER)
      .order('created_at', { ascending: false })
      .limit(1500);
    const mine = read(data).filter((o) => samePhone(o, ph) && (!o.trackingNumber || sameGuide(o.trackingNumber, guia)));
    // The newest confirmed one without a guide yet, else the newest of the customer's.
    const best = mine.find((o) => ACTIVE.includes(o.status) && !o.trackingNumber) || mine.find((o) => ACTIVE.includes(o.status)) || mine[0];
    if (best) return { order: best, by: 'celular del cliente' };
  }
  return null;
}

// ---------- one notice ----------

// What a LogiGho notice says, in Konnexa's terms.
export function parseNotice(body: any) {
  const tipo = clean(body?.tipo, 60);
  const data = body?.data || {};
  const p = data.pedido || {};
  const guia = clean(p.guia, 60);
  const estadoTexto = clean(p.estado?.texto || (typeof p.estado === 'string' ? p.estado : ''), 120);
  const categoria = clean(p.estado?.categoria, 40);
  const n = data.novedad || {};
  const novedad = clean(n.motivo || n.subEstado || (/NOVEDAD/i.test(categoria) || tipo === 'pedido.con_novedad' ? estadoTexto : ''), 300);
  const transportadora = clean(p.transportadora, 60);
  const urlGuia = linkOf(clean(p.urlEtiqueta || p.url_guia || '', 500));
  const refs = [p.referencia, p.numeroPedido, p.pedido, p.orden, p.idExterno, p.id_externo].map((v) => clean(v, 60)).filter(Boolean);
  const phone = clean(data.destinatario?.telefono, 30);
  // "Archivada": how it ended is in the category, in the dates or in the state before.
  const closed = isClosedText(estadoTexto);
  const last = clean(p.estadoAnterior?.categoria, 40).toUpperCase();
  const lastStage = CATEGORY_STAGE[last] || shipStageOf(clean(p.estadoAnterior?.texto, 120));
  const ended = [EVENT_STAGE[tipo], CATEGORY_STAGE[categoria.toUpperCase()], p.fechas?.devolucion ? 'returned' : null, p.fechas?.entrega ? 'delivered' : null, lastStage].find((s) => s === 'delivered' || s === 'returned') as ShipStage | undefined;
  const unsure = closed && !ended && lastStage === 'novelty';
  const stage = closed ? ended || null : (tipo in EVENT_STAGE ? EVENT_STAGE[tipo] : null) || (tipo === 'pedido.anulado' ? null : stageByCategory(categoria, estadoTexto, novedad));
  const estado = estadoTexto || (tipo === 'pedido.creado' ? 'Guía generada' : '');
  return { tipo, guia, estado, novedad, transportadora, urlGuia, refs, phone, stage, unsure };
}

export async function logiGhoUpdate(body: any): Promise<{ ok: boolean; status: number; result: string }> {
  const { tipo, guia, estado, novedad, transportadora, urlGuia, refs, phone, stage, unsure } = parseNotice(body);
  if (!guia) return { ok: false, status: 400, result: `Aviso ${tipo || 'sin tipo'}: no trae número de guía.` };
  const found = await findOrderForGuide(guia, refs, phone);
  if (!found)
    return {
      ok: false,
      status: 404,
      result: `Guía ${guia}: no encontré el pedido en Konnexa${phone ? '' : ' (activa «Incluir datos del destinatario» en LogiGho para buscarlo por el celular)'}.`,
    };
  if (tipo === 'pedido.anulado') return { ok: true, status: 200, result: `Pedido ${found.order.orderNumber}: LogiGho anuló la guía ${guia} (no se cambió nada en Konnexa).` };
  const r = await applyShippingUpdate(found.order, { estado, novedad, guia, transportadora, urlGuia, stage, unsure }, { source: 'logigho', by: 'LogiGho' });
  return { ...r, result: `${r.result}${found.by !== 'guía' ? ` (encontrado por ${found.by})` : ''}` };
}

// ---------- log ----------

export async function noteLogiGho(result: string, quietMinutes = 0) {
  const line = result.slice(0, 300);
  await updateIntegrations((st) => {
    if (!st.logigho) return st;
    const top = st.logigho.log?.[0];
    if (quietMinutes && top && top.result === line && Date.now() - new Date(top.at).getTime() < quietMinutes * 60_000) return st;
    return { ...st, logigho: { ...st.logigho, log: [{ at: new Date().toISOString(), result: line }, ...(st.logigho.log || [])].slice(0, 15) } };
  }).catch(() => {});
}

export async function logiGhoSecret(orgId: string): Promise<{ connected: boolean; secret: string | null; seen: string[] }> {
  const s = (await storedIntegrations(orgId)).logigho;
  return { connected: Boolean(s), secret: s?.secret ? decrypt(s.secret) || null : null, seen: s?.done || [] };
}

export async function rememberNotice(id: string) {
  await updateIntegrations((st) => (st.logigho ? { ...st, logigho: { ...st.logigho, done: [id, ...(st.logigho.done || []).filter((x) => x !== id)].slice(0, 100) } } : st)).catch(() => {});
}
