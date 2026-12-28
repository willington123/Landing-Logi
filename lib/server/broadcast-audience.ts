// Who a mass send can go to, from what Konnexa already has: customers of the orders and people of the chats.
import { allRows, db } from '@/lib/server/db';
import { allConversationTags, getTags } from '@/lib/server/crm-store';
import { optedOut } from '@/lib/server/optout';
import { normalizePhone } from '@/lib/phone';
import { BOUGHT, MAX_ROWS, ORDER_GROUPS, cleanCell, type BroadcastRow } from '@/lib/broadcast';

const DAY = 86_400_000;
const PENDING = ['pending_call', 'retry_scheduled', 'calling'];
const OPEN = [...PENDING, 'needs_review', 'unanswered', 'confirmed_by_voice', 'shipped', 'admitted'];
const group = (s: string) => (PENDING.includes(s) ? 'pending_call' : s);
export const ORDER_COLUMNS = ['Producto', 'Total', 'Ciudad', 'Dirección', 'Pedido', 'Guía', 'Transportadora'];

interface Row {
  created_at: string;
  source: string | null;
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
  skipBought: boolean; // leave out orders that didn't go through when the customer bought afterwards
  notBought: string; // leave out who ever bought this product
}
const plain = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const phoneOf = (r: { to: string | null; phone: string | null }) => (r.to && /^\d{10,15}$/.test(r.to) ? r.to : normalizePhone(r.phone || ''));
const dayStart = (d: string, plus = 0) => new Date(Date.parse(`${d}T00:00:00-05:00`) + plus * DAY).toISOString();

// A Shopify order with several products keeps them together ("A + B"): each one counts.
const productsOf = (r: { product: string | null; source: string | null }) => (/^shopify/.test(r.source || '') ? (r.product || '').split(' + ') : [r.product || '']).map(cleanCell).filter(Boolean);

// One customer per phone, with their newest order that matches. The groups, states and products of the period come
// along with how many customers each has, given the other filters.
export async function fromOrders(f: OrderFilters) {
  const d = await db();
  const [loaded, had] = await Promise.all([
    // Up to today even if the period ends before: a later purchase matters.
    allRows<Row>((a, b) =>
      d
        .from('orders')
        .select(
          'created_at, status, source:data->>source, phone:data->>phone, to:data->whatsapp->>to, customer:data->>customerName, product:data->>productName, units:data->units, total:data->totalAmount, city:data->>city, address:data->>address, number:data->>orderNumber, guide:data->>trackingNumber, carrier:data->>carrier',
        )
        .gte('created_at', dayStart(f.from))
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(a, b),
    ),
    f.notBought ? buyersOf(f.notBought) : Promise.resolve(new Set<string>()),
  ]);
  const end = Date.parse(dayStart(f.to, 1));
  const city = plain(f.city);
  const lastBuy = new Map<string, number>();
  const all = loaded.map((r) => ({ r, phone: phoneOf(r), at: Date.parse(r.created_at), status: group(r.status), products: productsOf(r) }));
  for (const x of all) if (BOUGHT.includes(x.status) && x.at > (lastBuy.get(x.phone) || 0)) lastBuy.set(x.phone, x.at);
  let noPhone = 0;
  const pool = all.filter((x) => {
    if (x.at >= end || (city && !plain(x.r.city || '').includes(city))) return false;
    if (x.phone.length < 10 || x.phone.length > 15) return noPhone++, false;
    if (had.has(x.phone)) return false;
    return !(f.skipBought && !BOUGHT.includes(x.status) && (lastBuy.get(x.phone) || 0) > x.at);
  });
  const wanted = new Set(f.products.map(plain));
  const byProduct = (x: (typeof pool)[number]) => !wanted.size || x.products.some((p) => wanted.has(plain(p)));
  const byStatus = (x: (typeof pool)[number], list: string[]) => !list.length || list.includes(x.status);

  // Customers, not orders: the same number the send would have.
  const people = (list: typeof pool) => new Set(list.map((x) => x.phone)).size;
  const ofProduct = pool.filter(byProduct);
  const products = new Map<string, { name: string; phones: Set<string> }>();
  for (const x of pool.filter((y) => byStatus(y, f.statuses)))
    for (const p of x.products) {
      const have = products.get(plain(p)) || { name: p, phones: new Set<string>() };
      have.phones.add(x.phone);
      products.set(plain(p), have);
    }
  // A chosen product stays in the list even if nobody is left with the other filters.
  for (const p of f.products) if (!products.has(plain(p))) products.set(plain(p), { name: p, phones: new Set() });

  const seen = new Set<string>();
  const rows: BroadcastRow[] = [];
  for (const { r, phone, products: names } of ofProduct.filter((x) => byStatus(x, f.statuses))) {
    if (seen.has(phone)) continue;
    seen.add(phone);
    const units = Number(r.units) || 1;
    rows.push({
      phone,
      name: cleanCell(r.customer).slice(0, 80),
      cols: [`${names.join(' + ')} (${units} ${units === 1 ? 'unidad' : 'unidades'})`, r.total ? `$${Math.round(r.total).toLocaleString('es-CO')}` : '', r.city, r.address, r.number, r.guide, r.carrier].map(cleanCell),
      status: 'pending',
    });
  }
  return {
    columns: ORDER_COLUMNS,
    rows: rows.slice(0, MAX_ROWS),
    found: rows.length,
    noPhone,
    groups: ORDER_GROUPS.map((g) => ({ id: g.id, count: people(ofProduct.filter((x) => byStatus(x, g.statuses))) })),
    statuses: Array.from(new Set(all.map((x) => x.status))).map((id) => ({ id, count: people(ofProduct.filter((x) => x.status === id)) })).sort((a, b) => b.count - a.count),
    products: Array.from(products.values(), (p) => ({ id: p.name, count: p.phones.size })).sort((a, b) => b.count - a.count).slice(0, 200),
  };
}

// Everyone with a confirmed order of this product, whatever the date.
async function buyersOf(product: string): Promise<Set<string>> {
  const d = await db();
  const rows = await allRows<{ phone: string | null; to: string | null; product: string | null; source: string | null }>((a, b) =>
    d.from('orders').select('phone:data->>phone, to:data->whatsapp->>to, product:data->>productName, source:data->>source').in('status', BOUGHT).order('created_at', { ascending: false }).order('id').range(a, b),
  );
  const key = plain(product);
  return new Set(rows.filter((r) => productsOf(r).some((p) => plain(p) === key)).map(phoneOf));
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
    f.tags.length ? allConversationTags() : Promise.resolve({} as Record<string, string[]>),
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
