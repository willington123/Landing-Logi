// Reading a store's orders from the panel, 500 at a time (a bigger answer could pass the server's size limit). An order
// weighs about 3 KB: a store with thousands a week would freeze the browser, so the panel holds the newest ones and
// brings older ones when they're asked for (a date, "Cargar más", a search).
import type { OrderItem } from '@/lib/types';

export const ORDERS_PAGE = 500;
const PARALLEL = 4;

export interface OrdersPage {
  orders: OrderItem[];
  total: number;
}

export async function fetchOrdersPage(offset = 0, orgId?: string): Promise<OrdersPage> {
  const res = await fetch(`/api/orders${offset ? `?offset=${offset}` : ''}`, { cache: 'no-store', headers: orgId ? { 'x-kx-org': orgId } : {} });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return { orders: d.orders as OrderItem[], total: Number(d.total) || offset + d.orders.length };
}

// How far back to read: this many orders and, with a date, every one since then.
export interface OrdersWant {
  max: number;
  since: number | null;
}
export const ORDERS_HELD = 6000;
export const BASE_WANT: OrdersWant = { max: ORDERS_HELD, since: null };

const time = (o?: OrderItem) => (o ? Date.parse(o.createdAt) : NaN);
export function hasEnough(orders: OrderItem[], total: number, want: OrdersWant): boolean {
  return orders.length >= total || (orders.length >= want.max && (want.since === null || time(orders[orders.length - 1]) < want.since));
}

// The orders after the ones already held (at first, the newest page). An order that arrives meanwhile pushes the pages
// down, so the same one can come twice: the first copy (the newest read) stays.
export async function fetchRest(first: OrdersPage, want: OrdersWant = BASE_WANT, orgId?: string): Promise<OrderItem[]> {
  const seen = new Set<string>();
  const out: OrderItem[] = [];
  const add = (list: OrderItem[]) => list.forEach((o) => !seen.has(o.id) && seen.add(o.id) && out.push(o));
  add(first.orders);
  // From the last whole page: some may have been deleted.
  let offset = Math.max(ORDERS_PAGE, Math.floor((out.length - 1) / ORDERS_PAGE) * ORDERS_PAGE);
  while (offset < first.total && !hasEnough(out, first.total, want)) {
    const offsets = Array.from({ length: PARALLEL }, (_, i) => offset + i * ORDERS_PAGE).filter((o) => o < first.total);
    const got = await Promise.all(offsets.map((o) => fetchOrdersPage(o, orgId)));
    got.forEach((p) => add(p.orders));
    offset += PARALLEL * ORDERS_PAGE;
  }
  return out;
}

// A fresh first page over what was already loaded: the older orders stay, and one that is gone from the
// first page's dates was deleted.
export function mergeFirstPage(prev: OrderItem[], first: OrdersPage): OrderItem[] {
  if (first.total <= first.orders.length || !first.orders.length) return first.orders;
  const ids = new Set(first.orders.map((o) => o.id));
  const oldest = first.orders[first.orders.length - 1].createdAt;
  return [...first.orders, ...prev.filter((o) => !ids.has(o.id) && o.createdAt <= oldest)];
}

// ---------- figures ----------

// The orders since a date with only what Analíticas and Entregas add up.
export type FactsKind = 'sales' | 'deliveries';
export async function fetchFacts(kind: FactsKind, since: number | null, stop: () => boolean = () => false): Promise<OrderItem[]> {
  const page = async (offset: number) => {
    const q = new URLSearchParams({ kind, ...(since === null ? {} : { since: new Date(since).toISOString() }), ...(offset ? { offset: String(offset) } : {}) });
    const res = await fetch(`/api/orders/facts?${q}`, { cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
    return d as { orders: OrderItem[]; total: number | null };
  };
  const first = await page(0);
  const size = first.orders.length;
  const total = first.total || 0;
  const pages = [first.orders];
  if (size) for (let o = size; o < total && !stop(); o += size * PARALLEL) pages.push(...(await Promise.all(Array.from({ length: PARALLEL }, (_, i) => o + i * size).filter((x) => x < total).map(page))).map((p) => p.orders));
  const seen = new Set<string>();
  return pages.flat().filter((o) => !seen.has(o.id) && Boolean(seen.add(o.id)));
}
