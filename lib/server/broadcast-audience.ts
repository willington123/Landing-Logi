// Who a mass send can go to, from what Konnexa already has: customers of the orders and people of the chats.
import { allRows, db } from '@/lib/server/db';
import { getConversationTags, getTags } from '@/lib/server/crm-store';
import { optedOut } from '@/lib/server/optout';
import { normalizePhone } from '@/lib/phone';
import { MAX_ROWS, cleanCell, type BroadcastRow } from '@/lib/broadcast';

const DAY = 86_400_000;
const PENDING = ['pending_call', 'retry_scheduled', 'calling'];
const OPEN = [...PENDING, 'needs_review', 'unanswered', 'confirmed_by_voice', 'shipped'];
const group = (s: string) => (PENDING.includes(s) ? 'pending_call' : s);
export const ORDER_COLUMNS = ['Producto', 'Total', 'Ciudad', 'Dirección', 'Pedido', 'Guía', 'Transportadora'];

interface Row {
  status: string;
  phone: string | null;
  to: string | null;
  customer: string | null;
  product: string | null;
  units: number | null;
  total: number | null;
  city: string | null;
  address: string | null;
  number: string | null;
  guide: string | null;
  carrier: string | null;
}
export interface OrderFilters {
  from: string; // yyyy-mm-dd, Colombia
  to: string;
  statuses: string[];
  products: string[];
  city: string;
}
const plain = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const phoneOf = (r: { to: string | null; phone: string | null }) => (r.to && /^\d{10,15}$/.test(r.to) ? r.to : normalizePhone(r.phone || ''));
const dayStart = (d: string, plus = 0) => new Date(Date.parse(`${d}T00:00:00-05:00`) + plus * DAY).toISOString();

// One customer per phone, with their newest order that matches. Statuses and products of the period come along, so the
// filters only offer what exists.
export async function fromOrders(f: OrderFilters) {
  const d = await db();
  const all = await allRows<Row>((a, b) =>
    d
      .from('orders')
      .select(
        'status, phone:data->>phone, to:data->whatsapp->>to, customer:data->>customerName, product:data->>productName, units:data->units, total:data->totalAmount, city:data->>city, address:data->>address, number:data->>orderNumber, guide:data->>trackingNumber, carrier:data->>carrier',
      )
      .gte('created_at', dayStart(f.from))
      .lt('created_at', dayStart(f.to, 1))
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(a, b),
  );
  const count = (of: (r: Row) => string) => {
    const n = new Map<string, number>();
    for (const r of all) if (of(r)) n.set(of(r), (n.get(of(r)) || 0) + 1);
    return Array.from(n, ([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
  };
  const city = plain(f.city);
  const seen = new Set<string>();
  const rows: BroadcastRow[] = [];
  let noPhone = 0;
  let orders = 0;
  for (const r of all) {
    if (f.statuses.length && !f.statuses.includes(group(r.status))) continue;
    if (f.products.length && !f.products.includes(cleanCell(r.product))) continue;
    if (city && !plain(r.city || '').includes(city)) continue;
    orders++;
    const phone = phoneOf(r);
    if (phone.length < 10 || phone.length > 15) {
      noPhone++;
      continue;
    }
    if (seen.has(phone)) continue;
    seen.add(phone);
    const units = Number(r.units) || 1;
    rows.push({
      phone,
      name: cleanCell(r.customer).slice(0, 80),
      cols: [`${cleanCell(r.product)} (${units} ${units === 1 ? 'unidad' : 'unidades'})`, r.total ? `$${Math.round(r.total).toLocaleString('es-CO')}` : '', r.city, r.address, r.number, r.guide, r.carrier].map(cleanCell),
      status: 'pending',
    });
  }
  return { columns: ORDER_COLUMNS, rows: rows.slice(0, MAX_ROWS), found: rows.length, orders, noPhone, statuses: count((r) => group(r.status)), products: count((r) => cleanCell(r.product)).slice(0, 100) };
}

export interface ChatFilters {
  days: number; // wrote in the last N days
  tags: string[];
  noOrder: boolean; // never ordered (last 180 days)
}
export async function fromChats(f: ChatFilters) {
  const d = await db();
  const [chats, tags, byChat, buyers] = await Promise.all([
    allRows<{ id: string; name: string | null }>((a, b) =>
      d.from('wa_conversations').select('id, name').gte('last_inbound_at', new Date(Date.now() - f.days * DAY).toISOString()).order('last_inbound_at', { ascending: false }).order('id').range(a, b),
    ),
    getTags(),
    getConversationTags(),
    f.noOrder ? orderPhones(180) : Promise.resolve(new Set<string>()),
  ]);
  const rows = chats
    .filter((c) => /^\d{10,15}$/.test(c.id) && (!f.tags.length || (byChat[c.id] || []).some((t) => f.tags.includes(t))) && !buyers.has(c.id))
    .map((c): BroadcastRow => ({ phone: c.id, name: cleanCell(c.name).slice(0, 80), cols: [], status: 'pending' }));
  return { columns: [] as string[], rows: rows.slice(0, MAX_ROWS), found: rows.length, tags: tags.map((t) => ({ id: t.id, name: t.name })) };
}

async function orderPhones(days: number, statuses?: string[]): Promise<Set<string>> {
  const d = await db();
  const rows = await allRows<{ phone: string | null; to: string | null; wa: string | null }>((a, b) => {
    let q = d.from('orders').select('phone:data->>phone, to:data->whatsapp->>to, wa:data->>whatsappFrom').gte('created_at', new Date(Date.now() - days * DAY).toISOString());
    if (statuses) q = q.in('status', statuses);
    return q.order('created_at', { ascending: false }).order('id').range(a, b);
  });
  return new Set(rows.flatMap((r) => [normalizePhone(r.phone || ''), r.to || '', r.wa || '']).filter(Boolean));
}

// Reasons not to write to someone of the list, whatever it came from.
export async function checkPhones(phones: string[], recentDays: number) {
  const d = await db();
  const [out, recent, open] = await Promise.all([
    optedOut(),
    recentDays
      ? allRows<{ conversation_id: string }>((a, b) =>
          d
            .from('wa_messages')
            .select('conversation_id')
            .not('payload->>broadcast', 'is', null)
            .neq('status', 'failed')
            .gte('created_at', new Date(Date.now() - recentDays * DAY).toISOString())
            .order('created_at', { ascending: false })
            .order('id')
            .range(a, b),
        ).then((l) => new Set(l.map((r) => r.conversation_id)))
      : Promise.resolve(new Set<string>()),
    orderPhones(45, OPEN),
  ]);
  return { optOut: phones.filter((p) => out[p]), recent: phones.filter((p) => recent.has(p)), open: phones.filter((p) => open.has(p)) };
}
