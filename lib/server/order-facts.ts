// What the panel needs from thousands of orders without downloading them whole (an order weighs about 3 KB, its
// figures 0.3 KB): Analíticas, Entregas, the history behind "Riesgo de devolución" and the search in older orders.
import { db } from '@/lib/server/db';
import { parseSearch, plainText } from '@/lib/global-search';
import { addPast, beforeLeaving, BEFORE_LEAVING, cityKey, phoneKey, type Past, type RiskHistory } from '@/lib/risk';
import type { OrderItem } from '@/lib/types';

const ROWS = 1000; // Supabase returns at most this many per request
const AT_ONCE = 5;

export type FactsKind = 'sales' | 'deliveries';
const BASE = 'id, status, createdAt:data->>createdAt, landingPageId:data->>landingPageId, productName:data->>productName, totalAmount:data->totalAmount, units:data->units';
const COLUMNS: Record<FactsKind, string> = {
  sales: `${BASE}, utmSource:data->>utmSource, utmCampaign:data->>utmCampaign, extraOffer:data->extraOffer`,
  deliveries: `${BASE}, city:data->>city, department:data->>department, carrier:data->>carrier, source:data->>source, comboName:data->>comboName, shopifyItems:data->shopifyItems, shippedAt:data->>shippedAt, guideAt:data->>guideAt`,
};
const LEFT = ['delivered', 'returned', 'shipped', 'admitted']; // what Entregas looks at

export const FACTS_PAGE = ROWS * AT_ONCE;

// Newest first, FACTS_PAGE at a time. total only comes with the first page.
export async function orderFacts(kind: FactsKind, since: string | null, offset: number): Promise<{ orders: Partial<OrderItem>[]; total: number | null }> {
  const d = await db();
  const page = async (i: number) => {
    const from = offset + i * ROWS;
    let q: any = d.from('orders').select(COLUMNS[kind], from ? {} : { count: 'exact' });
    if (since) q = q.gte('created_at', since);
    if (kind === 'deliveries') q = q.in('status', LEFT);
    const { data, error, count } = await q
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + ROWS - 1);
    if (error) throw new Error(error.message);
    return { rows: (data || []) as Record<string, unknown>[], count: count as number | null };
  };
  const first = await page(0);
  const more = first.rows.length < ROWS ? [] : await Promise.all(Array.from({ length: AT_ONCE - 1 }, (_, i) => page(i + 1)));
  // Without the fields that are empty.
  const orders = [first, ...more].flatMap((p) => p.rows).map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)) as Partial<OrderItem>);
  return { orders, total: offset ? null : (first.count ?? orders.length) };
}

// ---------- risk ----------

const HISTORY_DAYS = 90;
const WAITING_DAYS = 30;
const DAY = 86400_000;
const KEEP_MS = 10 * 60_000;
const kept = new Map<string, { at: number; work: Promise<RiskHistory> }>();

// How the finished orders of the last 90 days ended, by city, and by customer for those with an order still here.
export async function riskHistory(): Promise<RiskHistory> {
  const { orgId } = await db();
  const was = kept.get(orgId);
  if (was && Date.now() - was.at < KEEP_MS) return was.work;
  const work = readHistory();
  kept.set(orgId, { at: Date.now(), work });
  work.catch(() => kept.get(orgId)?.work === work && kept.delete(orgId));
  return work;
}

async function readHistory(): Promise<RiskHistory> {
  const d = await db();
  const read = async (statuses: string[], days: number, columns: string) => {
    const since = new Date(Date.now() - days * DAY).toISOString();
    const page = async (i: number, count?: 'exact') => {
      const r: any = await d.from('orders').select(columns, count ? { count } : {}).in('status', statuses).gte('created_at', since).order('created_at', { ascending: false }).order('id').range(i * ROWS, i * ROWS + ROWS - 1);
      if (r.error) throw new Error(r.error.message);
      return { rows: r.data as any[], count: (r.count as number) || 0 };
    };
    const first = await page(0, 'exact');
    const pages = Math.ceil(first.count / ROWS);
    const rows = [...first.rows];
    for (let i = 1; i < pages; i += AT_ONCE) rows.push(...(await Promise.all(Array.from({ length: Math.min(AT_ONCE, pages - i) }, (_, k) => page(i + k)))).flatMap((p) => p.rows));
    return rows;
  };
  const [waiting, ended] = await Promise.all([
    read(BEFORE_LEAVING, WAITING_DAYS, 'status, phone:data->>phone, trackingNumber:data->>trackingNumber'),
    read(['returned', 'delivered', 'cancelled'], HISTORY_DAYS, 'status, phone:data->>phone, city:data->>city'),
  ]);
  const wanted = new Set(waiting.filter((o) => beforeLeaving(o)).map((o) => phoneKey(o.phone)));
  const customers = new Map<string, Past>();
  const cities = new Map<string, Past>();
  const store = new Map<string, Past>();
  for (const o of ended) {
    const phone = phoneKey(o.phone);
    if (wanted.has(phone)) addPast(customers, phone, o.status);
    addPast(cities, cityKey(o), o.status);
    addPast(store, 'all', o.status);
  }
  return { customers: Object.fromEntries(Array.from(customers)), cities: Object.fromEntries(Array.from(cities)), store: store.get('all') || { returned: 0, delivered: 0, cancelled: 0 } };
}

// ---------- search ----------

// Orders by number, customer, phone or guide, newest first. The database narrows them down (vowels, ñ and signs match any
// one letter there, so nothing typed can alter the query); the exact comparison without accents is done here.
export async function findOrders(raw: string, max: number): Promise<{ order: OrderItem; at: string }[]> {
  const { text, digits, valid } = parseSearch(raw);
  if (!valid) return [];
  const { like, phoneLike, hasWords, hasDigits } = matcher(text, digits);
  const fields = [`order_number.ilike.${like}`, `data->>customerName.ilike.${like}`, `data->>trackingNumber.ilike.${like}`];
  if (phoneLike) fields.push(`data->>phone.ilike.${phoneLike}`, `data->>trackingNumber.ilike.${phoneLike}`);
  const { data, error } = await (await db())
    .from('orders')
    .select('data, status, created_at')
    .or(fields.join(','))
    .order('created_at', { ascending: false })
    .limit(max * 2 + 40); // rows read before the exact comparison
  if (error) throw new Error(error.message);
  return (data || [])
    .map((r: any) => ({ order: { ...(r.data || {}), status: r.status } as OrderItem, at: r.created_at as string }))
    .filter(({ order: o }) => hasWords(o.orderNumber) || hasWords(o.customerName) || hasWords(o.trackingNumber) || hasDigits(o.phone) || hasDigits(o.trackingNumber))
    .slice(0, max);
}

export function matcher(text: string, digits: string) {
  const words = plainText(text).split(' ').filter(Boolean);
  return {
    like: `"%${words.map((w) => w.replace(/[^a-z0-9]|[aeioun]/g, '_')).join('%')}%"`,
    // A phone may be saved with spaces: 300 123 4567, 300 123 45 67.
    phoneLike: digits.length >= 6 ? `"%${digits.slice(0, 3)}%${digits.slice(3, 6)}%${digits.slice(6, 8)}%${digits.slice(8)}%"` : digits ? `"%${digits}%"` : '',
    hasWords: (v: unknown) => words.every((w) => plainText(String(v || '')).includes(w)),
    hasDigits: (v: unknown) => Boolean(digits) && String(v || '').replace(/\D/g, '').includes(digits),
  };
}
