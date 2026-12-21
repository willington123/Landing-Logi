// Pregona (Colombia): sends Konnexa orders as sales to Pregona's CRM, so they leave with a guide like a sale typed by hand.
// API (manual "API de ventas"): POST {base}ventas with Authorization: Bearer <key>, one POST per order.
// - The key is given by Pregona privately: it is saved sealed in Integraciones, never in the code.
// - Each sale says its store (id_tienda) and, per line, the product's "ID Pregona" (each size has its own id).
// - Answers APROBADA or FRENADA (with the reasons). A FRENADA sale is fixed by sending the same id_externo again.
// - Cancelling: same URL with accion CANCELAR (only while the sale has no guide).
import { decrypt } from '@/lib/server/secrets';
import { storedIntegrations } from '@/lib/server/integrations';
import { requestOrgSync } from '@/lib/server/tenant';
import { readXlsx, type Cell } from '@/lib/server/xlsx';
import type { OrderItem } from '@/lib/types';

const env = (k: string) => (process.env[k] || '').trim();
export const pregonaBase = () => (env('PREGONA_API_URL') || 'https://app.pregona.co/crm/api/').replace(/\/?$/, '/');

// What a Konnexa product (landing or WhatsApp product) is in Pregona.
export interface PregonaLink {
  storeId: number; // id_tienda
  storeName: string;
  productId: number; // "ID Pregona" (already includes the size)
  name: string;
  size?: string | null;
}

export type PregonaAuto = 'off' | 'created' | 'confirmed';

export interface PregonaStored {
  key: string; // sealed
  fuente: string; // the page's name in Pregona, e.g. SECRET_PREGONA_ALL
  autoSend: PregonaAuto;
  links?: Record<string, PregonaLink>;
  // Orders without a linked product (Shopify, several names for one item): "if the product says X, send it as Y".
  rules?: { match: string; link: PregonaLink }[];
  // Shopify products (product - variant, as Shopify names the order line) → Pregona product. Key: shopifyKey(title).
  shopifyLinks?: Record<string, { title: string; link: PregonaLink }>;
  connectedAt: string;
  // Pregona → Konnexa: the secret Pregona sends to read order states and to post shipping updates (it doesn't sign).
  hookKey?: string;
  hookLog?: { at: string; result: string }[]; // last calls received (and rejected ones)
  lastReadAt?: string; // last time Pregona read our orders with the right key
}

// Pregona's Excel, saved per store (settings "pregona_catalog").
export interface PregonaCatalog {
  at: string;
  fileName?: string | null;
  stores: { id: number; name: string; client: string; api: boolean }[];
  products: { id: number; storeId: number; name: string; size: string; stockId: string }[];
}

export class PregonaError extends Error {
  status = 0;
}

export async function pregonaConfig(orgId?: string | null) {
  const org = orgId ?? requestOrgSync();
  if (!org) return null;
  const s = (await storedIntegrations(org)).pregona;
  const key = s ? decrypt(s.key) : '';
  if (!s || !key) return null;
  return { ...s, key, links: s.links || {}, rules: s.rules || [], shopifyLinks: s.shopifyLinks || {} };
}
export type PregonaCfg = NonNullable<Awaited<ReturnType<typeof pregonaConfig>>>;

async function call(key: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  let res: Response;
  try {
    res = await fetch(pregonaBase() + path, {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
      cache: 'no-store',
    });
  } catch (e: any) {
    throw Object.assign(new PregonaError(e?.name === 'TimeoutError' ? 'Pregona no respondió a tiempo. Reintenta: no se duplica.' : 'No pudimos conectar con Pregona. Reintenta: no se duplica.'), { status: 0 });
  }
  const data: any = await res.json().catch(() => null);
  return { status: res.status, data };
}

function errorFor(status: number, data: any): PregonaError {
  const msg = typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
  const text =
    status === 401 ? 'La llave de Pregona no es válida. Revísala en Integraciones → Pregona; si sigue, avisa a Pregona.'
    : status === 409 ? 'Ese número de pedido ya lo usa otra venta en Pregona.'
    : status >= 500 ? 'Pregona tuvo una falla temporal. Reintenta más tarde: no se duplica.'
    : msg || `Pregona respondió HTTP ${status}.`;
  return Object.assign(new PregonaError(text), { status });
}

// Checks the key without creating anything: a guide lookup answers 401 only when the key is wrong.
export async function checkPregonaKey(key: string) {
  const r = await call(key, 'guia/0');
  if (r.status === 401 || r.status === 403) throw errorFor(401, r.data);
}

// ---------- building the sale ----------

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

// "CIUDAD/DEPARTAMENTO" as Pregona writes it: MEDELLIN/ANTIOQUIA, BOGOTA/CUNDINAMARCA.
export function pregonaCity(city: string, department: string): string {
  const c = plain(city).replace(/,.*$/, '').replace(/\b(D\.? ?C\.?|DISTRITO CAPITAL)\b/g, '').replace(/[.]/g, '').trim();
  let d = plain(department).replace(/\b(D\.? ?C\.?|DISTRITO CAPITAL)\b/g, '').replace(/[.]/g, '').trim();
  if (/^BOGOTA/.test(c) || (/^BOGOTA/.test(d) && !c)) return 'BOGOTA/CUNDINAMARCA';
  if (/^BOGOTA/.test(d)) d = 'CUNDINAMARCA';
  return d ? `${c}/${d}` : c;
}

// 10 digits starting with 3 (drops +57 and spaces). null when it isn't a Colombian cell phone.
export function pregonaPhone(phone: string): string | null {
  let d = (phone || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('57')) d = d.slice(2);
  return /^3\d{9}$/.test(d) ? d : null;
}

// "Calle 45A # 10-20, Apto 301, Barrio Laureles" → street, complement and neighborhood apart.
// The barrio is never asked again: it comes from the order (field, "Barrio X" anywhere, or the last part of the
// address that isn't an apartment / house), and the city when the address has nothing else.
const COMPLEMENT = /^(apto|apartamento|apt|ap|torre|t|casa|cs|interior|int|piso|bloque|bl|local|oficina|of|manzana|mz|lote|etapa|edificio|ed|unidad|porteria|conjunto|conj|urbanizacion|urbanización|urb|condominio|residencial)\b/i;
export function splitAddress(address: string, neighborhood?: string | null, city?: string | null) {
  let barrio = (neighborhood || '').trim().replace(/^barrio\s+/i, '');
  let text = (address || '').replace(/\s+/g, ' ').trim();
  const inline = /(?:^|[\s,])(?:barrio|b\/|brr?\.?)\s+([^,]+)/i.exec(text);
  if (inline) {
    if (!barrio) barrio = inline[1].trim();
    text = (text.slice(0, inline.index) + text.slice(inline.index + inline[0].length)).replace(/\s*,\s*,/g, ',').trim();
  }
  const parts = text.split(',').map((p) => p.trim().replace(/^[-–]\s*/, '')).filter(Boolean);
  const direccion = parts[0] || '';
  let rest = parts.slice(1);
  if (!barrio) {
    const i = rest.map((p, k) => (COMPLEMENT.test(p) || /\d+\s*$/.test(p) && /^\D{0,4}\d/.test(p) ? -1 : k)).filter((k) => k >= 0).pop();
    if (i !== undefined) {
      barrio = rest[i];
      rest = rest.filter((_, k) => k !== i);
    }
  }
  if (!barrio) barrio = (city || '').replace(/,.*$/, '').trim();
  return { direccion, complementos: rest.join(', '), barrio };
}

// The Pregona product for an order: the one linked to its landing / WhatsApp product, else the first name rule
// found in the product's name (longest rule first: "horse boost x2" before "horse").
export function pregonaLinkFor(cfg: PregonaRulesCfg, order: OrderItem): PregonaLink | undefined {
  const direct = order.landingPageId ? cfg.links[order.landingPageId] : undefined;
  return direct || ruleFor(cfg, `${order.productName} ${order.comboName || ''}`);
}
const plainWords = (s: string) => plain(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const shopifyKey = (title: string) => plainWords(title).slice(0, 120);

// The lines of a Shopify order (saved since this version; older orders: read back from "2 x Title - Variant, 1 x …").
export function shopifyLines(order: OrderItem): { title: string; qty: number; price: number }[] {
  if (order.shopifyItems?.length) return order.shopifyItems.map((i) => ({ title: i.title, qty: Math.max(1, i.qty || 1), price: Math.max(0, i.price || 0) }));
  if (order.source !== 'shopify') return [];
  return (order.comboName || '')
    .split(/,\s(?=\d+\sx\s)/)
    .map((x) => /^(\d+)\sx\s(.+)$/.exec(x.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ title: m[2].trim(), qty: Number(m[1]) || 1, price: 0 }));
}

type PregonaRulesCfg = { links: Record<string, PregonaLink>; rules: { match: string; link: PregonaLink }[]; shopifyLinks?: Record<string, { title: string; link: PregonaLink }> };
const ruleFor = (cfg: PregonaRulesCfg, text: string) => {
  const name = ` ${plainWords(text)} `;
  return [...cfg.rules].sort((a, b) => b.match.length - a.match.length).find((r) => plainWords(r.match) && name.includes(` ${plainWords(r.match)} `))?.link;
};

export type PregonaPlan =
  | { ok: true; storeId: number; storeName: string; items: { id_producto: number; cantidad: number; valor: number }[] }
  | { ok: false; why: string };

// What the order is in Pregona: its store and lines. Shopify orders go line by line (each Shopify product linked,
// or a name rule); the rest by the linked landing / product or a name rule. Line values add up to the order total
// (shipping and discounts go on the first line), because Pregona checks the sum.
export function pregonaPlan(cfg: PregonaRulesCfg, order: OrderItem): PregonaPlan {
  const total = Math.max(0, Math.round(Number(order.totalAmount) || 0));
  const lines = order.landingPageId && cfg.links[order.landingPageId] ? [] : shopifyLines(order);
  if (lines.length) {
    const found = lines.map((l) => ({ l, link: cfg.shopifyLinks?.[shopifyKey(l.title)]?.link || ruleFor(cfg, l.title) }));
    const missing = found.filter((f) => !f.link).map((f) => `«${f.l.title}»`);
    if (missing.length) return { ok: false, why: `vincular ${missing.join(', ')} con Pregona (Integraciones → Pregona → Productos de Shopify)` };
    const stores = new Set(found.map((f) => f.link!.storeId));
    if (stores.size > 1) return { ok: false, why: 'que todos los productos sean de la misma tienda de Pregona (este pedido mezcla tiendas)' };
    const items = found.map((f) => ({ id_producto: f.link!.productId, cantidad: f.l.qty, valor: f.l.price * f.l.qty }));
    const sum = items.reduce((n, i) => n + i.valor, 0);
    if (!sum) items.forEach((i, k) => (i.valor = k === 0 ? total : 0));
    else if (total) items[0].valor = Math.max(0, items[0].valor + total - sum);
    return { ok: true, storeId: found[0].link!.storeId, storeName: found[0].link!.storeName, items };
  }
  const link = pregonaLinkFor(cfg, order);
  if (!link) return { ok: false, why: `decir qué producto de Pregona es «${order.productName}» (Integraciones → Pregona: vincúlalo o crea una regla por nombre)` };
  return { ok: true, storeId: link.storeId, storeName: link.storeName, items: [{ id_producto: link.productId, cantidad: Math.max(1, Math.round(Number(order.units) || 1)), valor: total }] };
}

// "AAAA-MM-DD HH:MM:SS" in Colombia's time.
function bogotaTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

// The order's id in Pregona: the one saved when it was first sent (the order number for new sales, Konnexa's
// internal id for older ones; never ends in -1 / -2).
export const pregonaExternalId = (order: OrderItem) => order.pregona?.idExterno || order.id;

// What's missing for Pregona to take the order (in Spanish, for the team). Empty = ready.
export function pregonaMissing(order: OrderItem, plan: PregonaPlan): string[] {
  const miss: string[] = [];
  if (!plan.ok) miss.push(plan.why);
  if (!pregonaPhone(order.phone)) miss.push('un celular de Colombia (10 dígitos, empieza por 3)');
  if (!splitAddress(order.address).direccion) miss.push('la dirección');
  if (!order.city) miss.push('la ciudad');
  return miss;
}

// Pregona takes a cédula of 5 to 10 digits that isn't the phone; anything else is left out (it's optional).
export function pregonaDocument(order: OrderItem): string {
  const d = (order.document || '').replace(/\D/g, '');
  const phone = (order.phone || '').replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '');
  return d.length >= 5 && d.length <= 10 && d !== phone && !phone.endsWith(d) ? d : '';
}

export function buildSale(cfg: Pick<PregonaCfg, 'fuente'>, order: OrderItem, plan: Extract<PregonaPlan, { ok: true }>) {
  const a = splitAddress(order.address, order.neighborhood, order.city);
  return {
    fuente: cfg.fuente,
    id_externo: pregonaExternalId(order),
    id_tienda: plan.storeId,
    nombre: (order.customerName || '').trim().slice(0, 150),
    celular: pregonaPhone(order.phone) || '',
    ...(pregonaDocument(order) ? { documento: pregonaDocument(order) } : {}), // optional: only a valid cédula is sent
    ciudad: pregonaCity(order.city, order.department),
    direccion: a.direccion.slice(0, 300),
    barrio: a.barrio.slice(0, 120),
    ...(a.complementos ? { complementos: a.complementos.slice(0, 200) } : {}),
    items: plan.items,
    valor_total: plan.items.reduce((n, i) => n + i.valor, 0),
    ...(order.notes?.trim() ? { observaciones: order.notes.trim().slice(0, 250) } : {}),
    ...(bogotaTime(order.createdAt) ? { fecha_creacion: bogotaTime(order.createdAt) } : {}),
  };
}

const reasons = (list: any): string[] =>
  (Array.isArray(list) ? list : [])
    .map((p) => (typeof p === 'string' ? p : p?.mensaje || p?.motivo || p?.message || p?.detalle || JSON.stringify(p)))
    .map((s) => String(s).slice(0, 300))
    .filter(Boolean)
    .slice(0, 10);

export interface PregonaSaleResult {
  id: string | null;
  estado: string;
  repetida: boolean;
  problemas: string[];
  ventas: { id: string | null; estado: string; problemas: string[] }[];
}

export async function postSale(cfg: PregonaCfg, sale: ReturnType<typeof buildSale>): Promise<PregonaSaleResult> {
  const r = await call(cfg.key, 'ventas', sale);
  if (r.status !== 200 && r.status !== 201) throw errorFor(r.status, r.data);
  const d = r.data || {};
  const ventas = (Array.isArray(d.ventas) ? d.ventas : []).map((v: any) => ({ id: v?.id ? String(v.id) : null, estado: String(v?.estado || ''), problemas: reasons(v?.problemas) }));
  const problemas = reasons(d.problemas);
  for (const v of ventas) for (const p of v.problemas) if (!problemas.includes(p)) problemas.push(p);
  return { id: d.id ? String(d.id) : null, estado: String(d.estado || (d.id ? 'APROBADA' : '')).toUpperCase(), repetida: Boolean(d.repetida), problemas, ventas };
}

// { cancelada: true } → cancelled. false → it already has a guide (ask Pregona to void it). NO_EXISTE → never got there.
export async function cancelSale(cfg: PregonaCfg, idExterno: string, storeId: number): Promise<{ cancelled: boolean; reason: string | null; missing: boolean }> {
  const r = await call(cfg.key, 'ventas', { fuente: cfg.fuente, id_externo: idExterno, id_tienda: storeId, accion: 'CANCELAR' });
  if (r.status !== 200) throw errorFor(r.status, r.data);
  const d = r.data || {};
  const missing = String(d.estado || '').toUpperCase() === 'NO_EXISTE';
  const reason = d.motivo || d.mensaje || d.error || (Array.isArray(d.ventas) ? d.ventas.map((v: any) => v?.motivo).filter(Boolean).join(' · ') : '') || null;
  return { cancelled: d.cancelada === true, reason: reason ? String(reason).slice(0, 300) : null, missing };
}

// A readable name for a Pregona product: "Camiseta · M" (long numeric "sizes" are variant codes, left out).
export const pregonaProductName = (p: { name: string; size?: string | null }) =>
  p.size && !/^\d{5,}$/.test(p.size.trim()) ? `${p.name} · ${p.size.trim()}`.slice(0, 80) : p.name.slice(0, 80);

// ---------- Pregona's Excel (Tiendas y Productos) ----------

const head = (v: Cell) => plain(String(v ?? '')).replace(/[^A-Z0-9 ]/g, '').trim();
const yes = (v: Cell) => /^(SI|S|YES|TRUE|1)$/.test(head(v));

export function parseCatalog(buf: Buffer, fileName?: string | null): PregonaCatalog {
  const sheets = Object.values(readXlsx(buf));
  const stores: PregonaCatalog['stores'] = [];
  const products: PregonaCatalog['products'] = [];
  for (const rows of sheets) {
    const hi = rows.findIndex((r) => r.some((c) => head(c) === 'ID TIENDA'));
    if (hi < 0) continue;
    const h = rows[hi].map(head);
    const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
    const cStore = col('ID TIENDA');
    const cStoreName = col('TIENDA');
    const cClient = col('CLIENTE');
    const cId = col('ID PREGONA', 'ID PRODUCTO');
    const cApi = col('RECIBE POR API');
    const cName = col('PRODUCTO');
    const cSize = col('TALLA');
    const cStock = col('ID STOCK');
    for (const r of rows.slice(hi + 1)) {
      const storeId = Number(r[cStore]);
      if (!(storeId > 0)) continue;
      if (cId >= 0 && cName >= 0) {
        const id = Number(r[cId]);
        if (id > 0) products.push({ id, storeId, name: String(r[cName] ?? '').trim().slice(0, 160), size: cSize >= 0 ? String(r[cSize] ?? '').trim().slice(0, 40) : '', stockId: cStock >= 0 ? String(r[cStock] ?? '').trim().slice(0, 40) : '' });
      } else if (cStoreName >= 0) {
        const st = { id: storeId, name: String(r[cStoreName] ?? '').trim().slice(0, 120), client: cClient >= 0 ? String(r[cClient] ?? '').trim().slice(0, 80) : '', api: cApi >= 0 ? yes(r[cApi]) : true };
        const at = stores.findIndex((s) => s.id === storeId);
        if (at >= 0) stores[at] = st;
        else stores.push(st);
      }
    }
    // Stores named only in the products sheet.
    if (cId >= 0 && cStoreName >= 0)
      for (const r of rows.slice(hi + 1)) {
        const id = Number(r[cStore]);
        if (id > 0 && !stores.some((s) => s.id === id)) stores.push({ id, name: String(r[cStoreName] ?? '').trim().slice(0, 120), client: cClient >= 0 ? String(r[cClient] ?? '').trim().slice(0, 80) : '', api: true });
      }
  }
  if (!products.length) throw new PregonaError('No encontramos la hoja de productos (columnas «ID Tienda», «ID Pregona», «Producto»). Sube el Excel que te mandó Pregona.');
  return { at: new Date().toISOString(), fileName: fileName ? fileName.slice(0, 120) : null, stores, products: products.slice(0, 20000) };
}
