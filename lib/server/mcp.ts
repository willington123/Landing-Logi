// Konnexa MCP: a read-only connector so Claude (claude.ai, Claude Desktop, Claude Code) or any MCP client can ask
// about a store's orders: how many, in which status, confirmed sales, cancellations, by day, product or city.
// Transport: Streamable HTTP, stateless, plain JSON answers (no SSE). One address per store, opened by its key.
import { openNovelty } from '@/lib/novelty';
import { randomBytes } from 'crypto';
import { db } from '@/lib/server/db';
import { confirmationRate } from '@/lib/order-filters';
import { statusLabel } from '@/lib/flows';
import { shipStageLabel } from '@/lib/shipping';
import type { OrderItem } from '@/lib/types';

export const newMcpKey = () => `kx_${randomBytes(24).toString('base64url')}`;

export interface McpStored {
  key: string; // shown to managers: it goes inside the connector's address
  connectedAt: string;
  lastUsedAt?: string;
  log?: { at: string; result: string }[];
}

// ---------- dates (Colombia, UTC-5, no daylight saving) ----------

const OFFSET_MS = 5 * 3600_000;
const DAY = 86400_000;
const dayOf = (iso: string) => new Date(new Date(iso).getTime() - OFFSET_MS).toISOString().slice(0, 10);
const startOf = (day: string) => new Date(`${day}T05:00:00.000Z`);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const PERIODS = ['hoy', 'ayer', '7_dias', '30_dias', 'este_mes', 'mes_pasado', '90_dias'] as const;

export class McpInputError extends Error {}

// { periodo } or { desde, hasta } (YYYY-MM-DD, both included) → the range in UTC and in words.
export function rangeOf(a: any, fallback: (typeof PERIODS)[number] = 'hoy'): { from: Date; to: Date; desde: string; hasta: string } {
  const today = dayOf(new Date().toISOString());
  const shift = (d: string, n: number) => new Date(startOf(d).getTime() + n * DAY + OFFSET_MS).toISOString().slice(0, 10);
  let desde: string;
  let hasta: string;
  const d = String(a?.desde || '').trim();
  const h = String(a?.hasta || '').trim();
  if (d || h) {
    if ((d && !DAY_RE.test(d)) || (h && !DAY_RE.test(h))) throw new McpInputError('Las fechas van como AAAA-MM-DD, por ejemplo 2026-12-01.');
    desde = d || h;
    hasta = h || today;
  } else {
    const p = PERIODS.includes(a?.periodo) ? a.periodo : fallback;
    const month = today.slice(0, 7);
    if (p === 'hoy') [desde, hasta] = [today, today];
    else if (p === 'ayer') desde = hasta = shift(today, -1);
    else if (p === '7_dias') [desde, hasta] = [shift(today, -6), today];
    else if (p === '30_dias') [desde, hasta] = [shift(today, -29), today];
    else if (p === '90_dias') [desde, hasta] = [shift(today, -89), today];
    else if (p === 'este_mes') [desde, hasta] = [`${month}-01`, today];
    else {
      const last = shift(`${month}-01`, -1);
      [desde, hasta] = [`${last.slice(0, 7)}-01`, last];
    }
  }
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  const from = startOf(desde);
  const to = new Date(startOf(hasta).getTime() + DAY - 1);
  if (to.getTime() - from.getTime() > 400 * DAY) throw new McpInputError('El rango máximo es de 400 días.');
  return { from, to, desde, hasta };
}

// ---------- reading orders ----------

const MAX_ROWS = 20000;

async function ordersBetween(from: Date, to: Date): Promise<OrderItem[]> {
  const out: OrderItem[] = [];
  for (let i = 0; i < MAX_ROWS; i += 1000) {
    const { data, error } = await (await db())
      .from('orders')
      .select('data, status')
      .gte('created_at', from.toISOString())
      .lte('created_at', to.toISOString())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(i, i + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) out.push({ ...(r.data as OrderItem), status: (r.status || (r.data as any)?.status) as any });
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Groups the panel uses. "Por despachar" = confirmed, waiting for its guide (en preparación).
const GROUPS: Record<string, string[]> = {
  pendientes: ['pending_call', 'calling', 'retry_scheduled', 'needs_review', 'unanswered'],
  por_despachar: ['confirmed_by_voice'],
  enviados: ['shipped'],
  admitidos: ['admitted'],
  entregados: ['delivered'],
  devueltos: ['returned'],
  cancelados: ['cancelled'],
  duplicados: ['duplicate'],
  fuera_de_cobertura: ['no_coverage'],
};
const CONFIRMED = new Set(['confirmed_by_voice', 'shipped', 'admitted', 'delivered', 'returned']);
const groupOf = (s: string) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(s)) || 'pendientes';
const amount = (o: OrderItem) => Math.round(Number(o.totalAmount) || 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

function tally(list: OrderItem[]) {
  const valid = list.filter((o) => o.status !== 'duplicate');
  const noCoverage = list.filter((o) => o.status === 'no_coverage').length;
  const confirmed = list.filter((o) => CONFIRMED.has(o.status));
  const delivered = list.filter((o) => o.status === 'delivered').length;
  const rate = confirmationRate(list);
  const returned = list.filter((o) => o.status === 'returned').length;
  return {
    pedidos: valid.length,
    valor_pedidos: valid.reduce((s, o) => s + amount(o), 0),
    ventas_confirmadas: confirmed.length,
    valor_confirmado: confirmed.reduce((s, o) => s + amount(o), 0),
    cancelados: list.filter((o) => o.status === 'cancelled').length,
    fuera_de_cobertura: noCoverage,
    tasa_confirmacion_pct: rate === null ? null : Math.round(rate * 1000) / 10, // same formula as the panel
    tasa_entrega_pct: pct(delivered, delivered + returned),
  };
}

function summary(list: OrderItem[]) {
  const byStatus = new Map<string, { estado: string; pedidos: number; valor: number }>();
  for (const o of list) {
    const k = statusLabel(o.status || 'pending_call');
    const cur = byStatus.get(k) || { estado: k, pedidos: 0, valor: 0 };
    cur.pedidos++;
    cur.valor += amount(o);
    byStatus.set(k, cur);
  }
  const grupos: Record<string, { pedidos: number; valor: number }> = {};
  for (const g of Object.keys(GROUPS)) grupos[g] = { pedidos: 0, valor: 0 };
  for (const o of list) {
    const g = grupos[groupOf(o.status)];
    g.pedidos++;
    g.valor += amount(o);
  }
  // Where the shipped ones are, as the carrier tells it.
  const envio = new Map<string, number>();
  for (const o of list.filter((x) => x.status === 'shipped' || x.status === 'admitted')) {
    const st = o.shipStatus?.stage ? shipStageLabel(o.shipStatus.stage) : o.trackingNumber ? 'Con guía' : 'Sin datos de la transportadora';
    envio.set(st, (envio.get(st) || 0) + 1);
  }
  return {
    ...tally(list),
    por_grupo: grupos,
    por_estado: Array.from(byStatus.values()).sort((a, b) => b.pedidos - a.pedidos),
    enviados_segun_transportadora: Object.fromEntries(envio),
  };
}

function row(o: OrderItem, full = false) {
  const base: Record<string, unknown> = {
    pedido: o.orderNumber,
    fecha: o.createdAt,
    estado: statusLabel(o.status),
    cliente: o.customerName,
    ciudad: [o.city, o.department].filter(Boolean).join(', '),
    producto: [o.productName, o.comboName].filter(Boolean).join(' · '),
    unidades: o.units,
    total: amount(o),
    origen: o.source || 'landing',
    guia: o.trackingNumber || null,
    transportadora: o.carrier || null,
    envio: o.shipStatus?.text || null,
  };
  if (!full) return base;
  return {
    ...base,
    telefono: o.phone,
    direccion: [o.address, o.neighborhood].filter(Boolean).join(', '),
    pago: o.paymentMethod,
    notas: o.notes || null,
    confirmado_en: o.confirmedAt || null,
    enviado_en: o.shippedAt || null,
    admitido_en: o.admittedAt || null,
    link_guia: o.trackingUrl || null,
    novedad: openNovelty(o)?.text || null,
    campana: o.utmCampaign || null,
    anuncio: o.adHeadline || o.adId || null,
  };
}

const plain = (s: string) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

function statusFilter(v: unknown): string[] | null {
  const s = plain(String(v || ''));
  if (!s || s === 'todos') return null;
  if (GROUPS[s]) return GROUPS[s];
  const byLabel = Object.values(GROUPS)
    .flat()
    .filter((c) => c === s || plain(statusLabel(c)) === s);
  if (byLabel.length) return byLabel;
  throw new McpInputError(`Estado desconocido: «${v}». Use uno de: ${Object.keys(GROUPS).join(', ')}.`);
}

// ---------- tools ----------

const periodProps = {
  periodo: { type: 'string', enum: [...PERIODS], description: 'Periodo por fecha de creación del pedido (hora Colombia). Se ignora si se dan desde/hasta.' },
  desde: { type: 'string', description: 'Fecha inicial AAAA-MM-DD (incluida).' },
  hasta: { type: 'string', description: 'Fecha final AAAA-MM-DD (incluida). Por defecto, hoy.' },
};
const GROUP_HELP = 'pendientes (sin confirmar), por_despachar (confirmados en preparación, sin guía), enviados (con guía, la transportadora aún no los recibe), admitidos (la transportadora ya los tiene), entregados, devueltos, cancelados, duplicados, fuera_de_cobertura';

export const TOOLS = [
  {
    name: 'resumen_pedidos',
    title: 'Resumen de pedidos por estado',
    description: `Cuántos pedidos hay en un periodo y en qué estado: ventas confirmadas (confirmados + enviados + admitidos + entregados + devueltos) y su valor, cancelados, tasa de confirmación (confirmados sobre los ya decididos: confirmados + cancelados, duplicados y fuera de cobertura; los pendientes no cuentan) y de entrega, y el conteo por grupo (${GROUP_HELP}) y por estado. Los montos van en pesos colombianos. Por defecto: hoy.`,
    inputSchema: { type: 'object', properties: periodProps, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'ventas_por_dia',
    title: 'Pedidos y ventas día por día',
    description: 'Por cada día del periodo: pedidos, ventas confirmadas, valor confirmado, cancelados y tasa de confirmación. Por defecto: últimos 7 días.',
    inputSchema: { type: 'object', properties: periodProps, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'ventas_agrupadas',
    title: 'Ventas por producto, ciudad u origen',
    description: 'Pedidos, ventas confirmadas, valor y cancelados agrupados por producto, ciudad, departamento, origen del pedido (landing, WhatsApp, Shopify, manual) o campaña. Ordenado por pedidos. Por defecto: últimos 30 días por producto.',
    inputSchema: {
      type: 'object',
      properties: { agrupar_por: { type: 'string', enum: ['producto', 'ciudad', 'departamento', 'origen', 'campana'] }, ...periodProps, limite: { type: 'integer', minimum: 1, maximum: 100, description: 'Cuántos grupos devolver (25 por defecto).' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'listar_pedidos',
    title: 'Lista de pedidos',
    description: `Pedidos de un periodo, los más nuevos primero, con número, fecha, estado, cliente, ciudad, producto, total y guía. Filtro opcional por estado: un grupo (${GROUP_HELP}) o el nombre del estado (Pendiente, Confirmado, No contesta…). Por defecto: hoy, hasta 50.`,
    inputSchema: {
      type: 'object',
      properties: { estado: { type: 'string', description: 'Grupo o estado; vacío = todos.' }, ...periodProps, limite: { type: 'integer', minimum: 1, maximum: 200 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'buscar_pedido',
    title: 'Buscar un pedido',
    description: 'Un pedido con todo su detalle (teléfono, dirección, guía, novedad) por su número (ej. CA-46950, #1042) o por el celular del cliente (devuelve sus últimos pedidos).',
    inputSchema: { type: 'object', properties: { numero: { type: 'string' }, telefono: { type: 'string' } }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
] as const;

const PER_DAY_MAX = 120;

export async function callTool(name: string, a: any): Promise<unknown> {
  a = a && typeof a === 'object' ? a : {};
  if (name === 'resumen_pedidos') {
    const r = rangeOf(a, 'hoy');
    const list = await ordersBetween(r.from, r.to);
    return { periodo: { desde: r.desde, hasta: r.hasta }, moneda: 'COP', ...summary(list), nota: list.length >= MAX_ROWS ? `Se contaron los ${MAX_ROWS} pedidos más nuevos del periodo.` : undefined };
  }
  if (name === 'ventas_por_dia') {
    const r = rangeOf(a, '7_dias');
    if ((r.to.getTime() - r.from.getTime()) / DAY > PER_DAY_MAX) throw new McpInputError(`Día por día: máximo ${PER_DAY_MAX} días.`);
    const list = await ordersBetween(r.from, r.to);
    const days = new Map<string, OrderItem[]>();
    for (let t = r.from.getTime(); t <= r.to.getTime(); t += DAY) days.set(dayOf(new Date(t).toISOString()), []);
    for (const o of list) days.get(dayOf(o.createdAt))?.push(o);
    return { periodo: { desde: r.desde, hasta: r.hasta }, moneda: 'COP', total: tally(list), dias: Array.from(days, ([dia, l]) => ({ dia, ...tally(l) })) };
  }
  if (name === 'ventas_agrupadas') {
    const r = rangeOf(a, '30_dias');
    const by = ['producto', 'ciudad', 'departamento', 'origen', 'campana'].includes(a.agrupar_por) ? a.agrupar_por : 'producto';
    const keyOf = (o: OrderItem) =>
      (by === 'producto' ? o.productName : by === 'ciudad' ? o.city : by === 'departamento' ? o.department : by === 'origen' ? o.source || 'landing' : o.utmCampaign)?.trim() || '(sin dato)';
    const list = await ordersBetween(r.from, r.to);
    const groups = new Map<string, { name: string; list: OrderItem[] }>();
    for (const o of list) {
      const k = keyOf(o);
      const id = plain(k);
      const g = groups.get(id) || { name: k, list: [] };
      g.list.push(o);
      groups.set(id, g);
    }
    const limit = Math.min(100, Math.max(1, Number(a.limite) || 25));
    const rows = Array.from(groups.values())
      .map((g) => ({ [by]: g.name, ...tally(g.list) }))
      .sort((x, y) => y.pedidos - x.pedidos);
    return { periodo: { desde: r.desde, hasta: r.hasta }, moneda: 'COP', agrupado_por: by, grupos_total: rows.length, grupos: rows.slice(0, limit) };
  }
  if (name === 'listar_pedidos') {
    const r = rangeOf(a, 'hoy');
    const only = statusFilter(a.estado);
    const limit = Math.min(200, Math.max(1, Number(a.limite) || 50));
    const list = (await ordersBetween(r.from, r.to)).filter((o) => !only || only.includes(o.status));
    return { periodo: { desde: r.desde, hasta: r.hasta }, estado: a.estado || 'todos', encontrados: list.length, mostrados: Math.min(limit, list.length), pedidos: list.slice(0, limit).map((o) => row(o)) };
  }
  if (name === 'buscar_pedido') {
    const num = String(a.numero || '').trim().replace(/^#/, '');
    const phone = String(a.telefono || '').replace(/\D/g, '');
    if (!num && phone.length < 7) throw new McpInputError('Dé el número del pedido o el celular del cliente.');
    const q = (await db()).from('orders').select('data, status').order('created_at', { ascending: false }).limit(10);
    const { data, error } = num
      ? await q.or(`data->>orderNumber.ilike.${num.replace(/[,()*%]/g, '')},data->>shopifyName.eq.#${num.replace(/[,()*%#]/g, '')}`)
      : await q.ilike('data->>phone', `%${phone.slice(-10)}%`);
    if (error) throw new Error(error.message);
    const found = (data || []).map((r: any) => row({ ...(r.data as OrderItem), status: r.status || r.data?.status }, true));
    return found.length ? { encontrados: found.length, pedidos: found } : { encontrados: 0, mensaje: 'No hay pedidos con ese dato en esta tienda.' };
  }
  throw new McpInputError(`Herramienta desconocida: ${name}`);
}
