// A customer's orders by their phone, however many orders the store has. Looking only at the newest few hundred made
// the assistant say "no tienes pedidos" to somebody who had bought the day before in a store that sells a lot.
import { allRows, db, type ScopedDb } from '@/lib/server/db';
import { normalizePhone } from '@/lib/phone';
import { VOID_STATUS_FILTER, type OrderItem, type OrderStatus } from '@/lib/types';

const digits = (v?: string) => (v || '').replace(/\D/g, '');

// An order belongs to a chat when it was placed or confirmed from that WhatsApp, the template went there, or its
// contact phone (or the phone it had before a correction) is that number. The contact phone alone isn't enough:
// many customers write from one number and give another one for the delivery.
export function samePhone(order: OrderItem & { whatsapp?: { to?: string } }, phone: string): boolean {
  if (order.whatsapp?.to === phone) return true;
  if (order.whatsappFrom && digits(order.whatsappFrom) === digits(phone)) return true;
  if (order.previousPhone && normalizePhone(order.previousPhone) === phone) return true;
  if (normalizePhone(order.phone) === phone) return true;
  const d = digits(order.phone);
  return d.length >= 7 && phone.endsWith(d);
}

// Every way samePhone can say yes shares the last 7 digits: the database finds those and samePhone decides.
// orders.phone_tails (supabase/migrations/007_big_stores.sql) keeps them indexed; without it the store's orders are
// read one by one by the database, which gives the same answer but slower.
const tailOf = (phone: string) => digits(phone).slice(-7);
const PHONE_FIELDS = ['data->>phone', 'data->>whatsappFrom', 'data->>previousPhone', 'data->whatsapp->>to'];
let withoutColumn = 0; // when the database last said the column isn't there
const RETRY_MS = 5 * 60_000;

async function byTails<T>(indexed: () => Promise<T>, plain: () => Promise<T>): Promise<T> {
  if (Date.now() - withoutColumn < RETRY_MS) return plain();
  try {
    return await indexed();
  } catch (e) {
    if ((e as { code?: string })?.code !== '42703') throw e;
    withoutColumn = Date.now();
    return plain();
  }
}
const failed = (error: { message: string; code?: string }) => Object.assign(new Error(error.message), { code: error.code });

export interface PhoneOrdersOptions {
  since?: string; // created at or after
  statuses?: OrderStatus[];
  notVoid?: boolean; // without cancelled, duplicate and out of coverage
  limit?: number;
}

// Newest first.
export async function ordersOfPhone(phone: string, o: PhoneOrdersOptions = {}): Promise<OrderItem[]> {
  const tail = tailOf(phone);
  if (tail.length < 7) return [];
  const d = await db();
  const run = async (indexed: boolean) => {
    let q: any = d.from('orders').select('data, status');
    // Digits in this order with anything in between: "300 123 4567" is saved with spaces.
    const like = `"%${tail.split('').join('%')}%"`;
    q = indexed ? q.overlaps('phone_tails', [tail]) : q.or(PHONE_FIELDS.map((f) => `${f}.ilike.${like}`).join(','));
    if (o.since) q = q.gte('created_at', o.since);
    if (o.statuses) q = q.in('status', o.statuses);
    if (o.notVoid) q = q.not('status', 'in', VOID_STATUS_FILTER);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(200);
    if (error) throw failed(error);
    return data as { data: OrderItem; status: OrderStatus }[];
  };
  const rows = await byTails(() => run(true), () => run(false));
  return rows
    .map((r) => ({ ...r.data, status: r.status }))
    .filter((x) => samePhone(x, phone))
    .slice(0, o.limit || 50);
}

// Only the phone fields of the store's orders since a date, newest first, so many chats can be matched at once.
export interface PhoneRow {
  id: string;
  phone: string | null;
  from: string | null;
  prev: string | null;
  to: string | null;
}
const kept = new Map<string, { at: number; rows: PhoneRow[] }>();
export async function phoneRowsFor(phones: string[], since: string, maxAge = 0): Promise<PhoneRow[]> {
  const d: ScopedDb = await db();
  const read = (tails: string[] | null) =>
    allRows<PhoneRow>((a, b) => {
      let q: any = d.from('orders').select('id, phone:data->>phone, from:data->>whatsappFrom, prev:data->>previousPhone, to:data->whatsapp->>to');
      if (tails) q = q.overlaps('phone_tails', tails);
      return q
        .gte('created_at', since)
        .not('status', 'in', VOID_STATUS_FILTER)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(a, b)
        .then((r: any) => {
          if (r.error) throw failed(r.error);
          return r;
        });
    });
  const tails = Array.from(new Set(phones.map(tailOf).filter((t) => t.length === 7)));
  return byTails(
    async () => (await Promise.all(Array.from({ length: Math.ceil(tails.length / 200) }, (_, i) => read(tails.slice(i * 200, i * 200 + 200))))).flat(),
    async () => {
      const before = kept.get(d.orgId);
      if (before && Date.now() - before.at < maxAge) return before.rows;
      const rows = await read(null);
      if (maxAge) {
        if (kept.size > 50) kept.clear();
        kept.set(d.orgId, { at: Date.now(), rows });
      }
      return rows;
    },
  );
}
