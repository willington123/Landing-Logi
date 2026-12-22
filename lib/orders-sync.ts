// Reading every order of a store from the panel, 500 at a time (a bigger answer could pass the server's size limit).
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
  return { orders: d.orders as OrderItem[], total: Number(d.total) || d.orders.length };
}

// The rest of the store's orders after its first page. An order that arrives meanwhile pushes the pages down, so
// the same one can come twice: the first copy (the newest read) stays.
export async function fetchRest(first: OrdersPage, orgId?: string): Promise<OrderItem[]> {
  const offsets: number[] = [];
  for (let o = ORDERS_PAGE; o < first.total; o += ORDERS_PAGE) offsets.push(o);
  const pages: OrderItem[][] = [first.orders];
  for (let i = 0; i < offsets.length; i += PARALLEL) {
    const got = await Promise.all(offsets.slice(i, i + PARALLEL).map((o) => fetchOrdersPage(o, orgId)));
    pages.push(...got.map((p) => p.orders));
  }
  const seen = new Set<string>();
  return pages.flat().filter((o) => !seen.has(o.id) && Boolean(seen.add(o.id)));
}

// A fresh first page over what was already loaded: the older orders stay, and one that is gone from the
// first page's dates was deleted.
export function mergeFirstPage(prev: OrderItem[], first: OrdersPage): OrderItem[] {
  if (first.total <= first.orders.length || !first.orders.length) return first.orders;
  const ids = new Set(first.orders.map((o) => o.id));
  const oldest = first.orders[first.orders.length - 1].createdAt;
  return [...first.orders, ...prev.filter((o) => !ids.has(o.id) && o.createdAt <= oldest)];
}
