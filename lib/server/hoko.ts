// Hoko (Colombia / Ecuador): send confirmed cash-on-delivery orders to Hoko, link each product to a Hoko stock,
// and receive the guide's status by webhook. API: https://documenter.getpostman.com/view/1189414/UVBzpAnL
// - Login with the account's email and password → a Bearer token (lasts about a week; on INVALID_TOKEN we log in again).
// - Orders are created with STOCK ids (a product can have several stocks in different warehouses), a courier id from
//   the quotation, and Hoko's city id.
// - Hoko posts { order_id, guide_id, last_state, guide_histories } to our webhook when the guide changes.
import { randomBytes } from 'crypto';
import { decrypt } from '@/lib/server/secrets';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { requestOrgSync } from '@/lib/server/tenant';
import type { OrderItem } from '@/lib/types';

const env = (k: string) => (process.env[k] || '').trim();
export const hokoBase = () => (env('HOKO_API_URL') || 'https://hoko.com.co/api/').replace(/\/?$/, '/');

// What a Konnexa product (landing or WhatsApp product) is linked to in Hoko.
export interface HokoLink {
  stockId: number;
  productId: number | null;
  name: string;
  image: string | null;
  price: number | null; // Hoko's dropshipping / sale price, for reference
}

export interface HokoStored {
  email: string;
  password: string; // sealed
  token?: string | null; // sealed
  tokenAt?: string | null;
  storeName?: string | null;
  autoSend: boolean;
  courier: string; // 'cheapest' or a courier name (ENVIA, INTERRAPIDISIMO, COORDINADORA, SERVIENTREGA, HOKO…)
  links?: Record<string, HokoLink>;
  hookKey: string; // secret in the webhook URL (Hoko doesn't sign its calls)
  connectedAt: string;
  log?: { at: string; result: string }[]; // last guide updates received
}

export class HokoError extends Error {
  denied = false;
}

export interface HokoAuth {
  email: string;
  password: string; // plain
  token?: string | null; // plain
}

async function login(email: string, password: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(hokoBase() + 'login', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, password }).toString(),
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    });
  } catch {
    throw new HokoError('No pudimos conectar con Hoko. Intenta de nuevo.');
  }
  const d: any = await res.json().catch(() => null);
  const token = d?.token || d?.access_token || d?.data?.token || d?.data?.access_token || d?.user?.token;
  if (!res.ok || !token) {
    const msg = d?.message || d?.error || (res.status === 401 || res.status === 422 ? 'correo o contraseña incorrectos' : `HTTP ${res.status}`);
    throw Object.assign(new HokoError(`Hoko no aceptó el acceso: ${typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200)}`), { denied: true });
  }
  return String(token);
}

// The current store's Hoko account. The token is renewed (and saved) when Hoko says it expired.
export async function hokoConfig(orgId?: string | null) {
  const org = orgId ?? requestOrgSync();
  if (!org) return null;
  const s = (await storedIntegrations(org)).hoko;
  const password = s ? decrypt(s.password) : '';
  if (!s || !password) return null;
  return { ...s, password, token: s.token ? decrypt(s.token) : null, links: s.links || {} };
}
type HokoCfg = NonNullable<Awaited<ReturnType<typeof hokoConfig>>>;

const isBadToken = (status: number, d: any) => status === 401 || /INVALID_TOKEN|unauthenticated|token/i.test(String(d?.code || d?.message || ''));

async function hoko<T = any>(cfg: HokoCfg | HokoAuth, path: string, init: { method?: 'GET' | 'POST' | 'DELETE'; form?: Record<string, string>; base?: string } = {}, retried = false): Promise<T> {
  if (!cfg.token) {
    cfg.token = await login(cfg.email, cfg.password);
    await saveToken(cfg.token).catch(() => {});
  }
  let res: Response;
  try {
    res = await fetch((init.base || hokoBase()) + path, {
      method: init.method || (init.form ? 'POST' : 'GET'),
      headers: { Accept: 'application/json', Authorization: `Bearer ${cfg.token}`, ...(init.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: init.form ? new URLSearchParams(init.form).toString() : undefined,
      signal: AbortSignal.timeout(25000),
      cache: 'no-store',
    });
  } catch (e: any) {
    throw new HokoError(e?.name === 'TimeoutError' ? 'Hoko no respondió a tiempo. Intenta de nuevo.' : 'No pudimos conectar con Hoko.');
  }
  const d: any = await res.json().catch(() => null);
  if (!retried && isBadToken(res.status, d)) {
    cfg.token = null; // log in again once
    return hoko<T>(cfg, path, init, true);
  }
  if (!res.ok || d?.status === 'error') {
    const msg = d?.message || d?.error || d?.code || `HTTP ${res.status}`;
    const extra = d?.errors ? ` (${JSON.stringify(d.errors).slice(0, 200)})` : '';
    throw new HokoError(`${typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 200)}${extra}`);
  }
  return d as T;
}

async function saveToken(token: string) {
  await updateIntegrations((s) => (s.hoko ? { ...s, hoko: { ...s.hoko, token: seal(token), tokenAt: new Date().toISOString() } } : s));
}

// Connecting: logs in and reads the store's name.
export async function hokoConnect(email: string, password: string): Promise<{ token: string; storeName: string | null }> {
  const token = await login(email, password);
  const store = await hoko<any>({ email, password, token }, 'member/store').catch(() => null);
  const s = store?.data || store?.store || store;
  return { token, storeName: (s?.name || s?.store_name || null) as string | null };
}

export function newHookKey() {
  return randomBytes(18).toString('base64url');
}

// ---------- products and stocks ----------

export interface HokoStockOption {
  stockId: number;
  productId: number | null;
  name: string;
  image: string | null;
  price: number | null;
  amount: number | null; // units in that warehouse
  cellar: string | null;
  shared: boolean; // from Hoko's shared warehouse (MegaBodega)
}

const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const list = (d: any): any[] => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : Array.isArray(d?.data?.data) ? d.data.data : Array.isArray(d?.products) ? d.products : Array.isArray(d?.stocks) ? d.stocks : []);
const imageOf = (p: any): string | null => {
  const v = p?.image || p?.img || p?.photo || p?.images?.[0]?.url || p?.images?.[0] || p?.product?.image || null;
  if (!v || typeof v !== 'string') return null;
  return /^https?:/.test(v) ? v : `https://hoko.com.co/${v.replace(/^\//, '')}`;
};
const priceOf = (p: any) => num(p?.price_dropshipping) ?? num(p?.price_by_unit) ?? num(p?.price) ?? num(p?.product?.price_dropshipping);

// The store's own products with stock, plus Hoko's shared stock (search by name, or a stock id).
export async function searchStocks(cfg: HokoCfg, q: string): Promise<HokoStockOption[]> {
  const term = q.trim();
  const own = await hoko<any>(cfg, 'member/product/list-with-stock').catch(() => null);
  const out: HokoStockOption[] = [];
  for (const p of list(own)) {
    const stocks: any[] = Array.isArray(p?.stocks) ? p.stocks : Array.isArray(p?.stock) ? p.stock : [];
    for (const st of stocks) {
      const stockId = num(st?.id ?? st?.stock_id);
      if (!stockId) continue;
      out.push({ stockId, productId: num(p?.id), name: String(p?.name || `Producto ${p?.id}`), image: imageOf(p), price: priceOf(p), amount: num(st?.amount ?? st?.quantity ?? st?.stock), cellar: st?.cellar?.name || (st?.cellar_id ? `Bodega ${st.cellar_id}` : null), shared: false });
    }
  }
  if (term) {
    const qs = /^\d{1,10}$/.test(term) ? `stockID=${term}` : `search=${encodeURIComponent(term)}`;
    const shared = await hoko<any>(cfg, `member/shared_stock?${qs}`).catch(() => null);
    for (const st of list(shared)) {
      const stockId = num(st?.id ?? st?.stock_id);
      if (!stockId) continue;
      const p = st?.product || st;
      out.push({ stockId, productId: num(p?.id ?? st?.product_id), name: String(p?.name || st?.name || `Stock ${stockId}`), image: imageOf(p), price: priceOf(st) ?? priceOf(p), amount: num(st?.amount ?? st?.quantity), cellar: st?.cellar?.name || st?.store?.name || null, shared: true });
    }
  }
  const t = term.toLowerCase();
  return out.filter((o) => !t || String(o.stockId) === term || o.name.toLowerCase().includes(t)).slice(0, 60);
}

// ---------- places ----------

const norm = (s: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(d\.?\s?c\.?|departamento( de(l)?)?)\b/g, ' ')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Hoko's id for the order's city (searched by name; the department breaks ties).
export async function hokoCityId(cfg: HokoCfg, city: string, department: string): Promise<number | null> {
  const name = norm(city).replace(/^bogota.*/, 'bogota');
  if (!name) return null;
  const d = await hoko<any>(cfg, 'member/city/name', { form: { name } }).catch(() => null);
  const cities = list(d);
  const dep = norm(department);
  const label = (c: any) => norm(c?.name || c?.city || '');
  const depOf = (c: any) => norm(c?.state?.name || c?.department?.name || c?.state_name || c?.department_name || '');
  const exact = cities.filter((c) => label(c) === name || label(c).startsWith(`${name} `));
  const pick =
    exact.find((c) => dep && (depOf(c).includes(dep) || dep.includes(depOf(c)))) || exact[0] || cities.find((c) => dep && depOf(c).includes(dep)) || cities[0];
  return pick ? num(pick.id) : null;
}

// ---------- orders ----------

// Couriers Hoko can use for these stocks to that city, with their price; the store's choice or the cheapest.
export async function pickCourier(cfg: HokoCfg, stockIds: number[], cityId: number, collect: number): Promise<{ id: number; name: string; value: number | null }> {
  const d = await hoko<any>(cfg, 'member/stock/quotation', {
    form: { stock_ids: stockIds.join(','), city_to: String(cityId), payment: '0', declared_value: String(Math.max(10000, collect)), collection_value: String(collect) },
  });
  const quotes: { id: number; name: string; value: number | null }[] = (Array.isArray(d?.quotations) ? d.quotations : list(d))
    .map((q: any) => ({ id: Number(q.courier_id), name: String(q.courier_name || ''), value: num(q.value) }))
    .filter((q: { id: number }) => q.id > 0);
  if (!quotes.length) throw new HokoError('Hoko no tiene transportadoras para ese destino con ese producto.');
  const wanted = cfg.courier && cfg.courier !== 'cheapest' ? quotes.find((q) => q.name.toUpperCase().includes(cfg.courier.toUpperCase())) : null;
  return wanted || quotes.slice().sort((a, b) => (a.value ?? 1e12) - (b.value ?? 1e12))[0];
}

const clip = (v: string, n: number) => v.replace(/\s+/g, ' ').trim().slice(0, n);

// Creates the order in Hoko. Returns Hoko's order id and the courier used.
export async function createHokoOrder(cfg: HokoCfg, order: OrderItem, link: HokoLink): Promise<{ orderId: number | string | null; courier: string }> {
  const units = Math.max(1, Number(order.units) || 1);
  const total = Math.round(Number(order.totalAmount) || 0);
  const cityId = await hokoCityId(cfg, order.city, order.department);
  if (!cityId) throw new HokoError(`Hoko no reconoce la ciudad «${order.city}${order.department ? `, ${order.department}` : ''}». Corrígela en el pedido.`);
  const courier = await pickCourier(cfg, [link.stockId], cityId, total);
  const phone = String(order.phone || '').replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '');
  const customer = {
    name: clip(order.customerName || 'Cliente', 80),
    email: order.email && /@/.test(order.email) ? order.email : `${phone || 'cliente'}@sin-correo.konnexa.lat`,
    identification: '',
    phone,
    address: clip([order.address, order.notes && /barrio|apto|casa|torre/i.test(order.notes) ? order.notes : ''].filter(Boolean).join(', '), 200),
    city_id: String(cityId),
  };
  const d = await hoko<any>(cfg, 'member/order/create', {
    form: {
      customer: JSON.stringify(customer),
      stocks: JSON.stringify({ [String(link.stockId)]: { amount: units, price: Math.round(total / units) } }),
      payment: order.paymentMethod && order.paymentMethod !== 'cash_on_delivery' ? '1' : '0',
      courier_id: String(courier.id),
      contain: clip(order.productName || link.name || 'Producto', 39),
      measures: JSON.stringify({ height: '10', width: '10', length: '10', weight: '1' }),
      declared_value: String(Math.max(10000, total)),
      external_id: clip(order.orderNumber || order.id, 24),
    },
  });
  const orderId = d?.order_id ?? d?.data?.id ?? d?.data?.order_id ?? d?.order?.id ?? d?.id ?? null;
  return { orderId, courier: courier.name };
}

// ---------- guide status ----------

// Hoko's guide states (Colombia) and what they mean for the Konnexa order.
export const GUIDE_STATES: Record<number, { name: string; status?: 'shipped' | 'admitted' | 'delivered' | 'returned' | 'cancelled'; novelty?: boolean }> = {
  0: { name: 'Cancelada' },
  1: { name: 'Activa' },
  2: { name: 'Despachada', status: 'admitted' },
  3: { name: 'Entregada', status: 'delivered' },
  4: { name: 'Anulada' },
  5: { name: 'Generada', status: 'shipped' },
  6: { name: 'En novedad', status: 'admitted', novelty: true },
  7: { name: 'En reparto', status: 'admitted' },
  8: { name: 'En bodega', status: 'shipped' },
  9: { name: 'Reexpedición', status: 'admitted' },
  10: { name: 'Solucionada en malla', status: 'admitted' },
  11: { name: 'Devolución', status: 'returned' },
  12: { name: 'En procesamiento' },
  13: { name: 'Recibido del cliente', status: 'admitted' },
  14: { name: 'Redireccionado', status: 'admitted' },
  15: { name: 'En espera de ruta doméstica', status: 'admitted' },
  16: { name: 'Mercancía recogida', status: 'admitted' },
  17: { name: 'Pagado', status: 'delivered' },
  18: { name: 'Error por saldo' },
  19: { name: 'Pagado a tienda', status: 'delivered' },
  20: { name: 'Devolución cobrada', status: 'returned' },
  21: { name: 'Error por API' },
  22: { name: 'Transportadora inválida' },
};

// The order and its guide in Hoko (number and courier), for the webhook.
export async function hokoOrderDetail(cfg: HokoCfg, orderId: number | string): Promise<{ guide: string | null; courier: string | null } | null> {
  const d = await hoko<any>(cfg, `member/order/${encodeURIComponent(String(orderId))}`).catch(() => null);
  if (!d) return null;
  const o = d?.data || d?.order || d;
  const g = o?.guide || d?.guide || (Array.isArray(o?.guides) ? o.guides[0] : null);
  return { guide: g?.number ? String(g.number) : null, courier: o?.courier?.name || g?.courier?.name || o?.courier_name || null };
}
