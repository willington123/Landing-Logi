// Entregas: of the orders that already ended, how many were delivered and how many came back, by city, carrier and
// product. Pure and computed in the panel with every order of the store; nothing is saved.
import { CARRIERS } from '@/lib/crm';
import { plainText } from '@/lib/global-search';
import { orderLines } from '@/lib/inventory';
import type { OrderItem } from '@/lib/types';

export type Dim = 'city' | 'carrier' | 'product';
export type Tally = { delivered: number; returned: number; moving: number; lost: number };
export interface DeliveryRow extends Tally {
  key: string;
  name: string;
  ended: number;
  rate: number | null; // returned / ended
  enough: boolean; // MIN_ENDED or more: the rate means something
  high: boolean; // clearly worse than the store's own rate
  parts: { key: string; name: string; delivered: number; returned: number; ended: number }[]; // cities by carrier; carriers and products by city
}
export interface DeliveryReport {
  total: Tally & { ended: number; rate: number | null };
  stale: number; // left more than STALE_DAYS ago and nobody said how they ended
  noCarrier: number; // ended without the carrier's name
  city: DeliveryRow[];
  carrier: DeliveryRow[];
  product: DeliveryRow[];
}

// The same bar as the city reason in "Riesgo de devolución" (lib/risk.ts).
export const MIN_ENDED = 10;
const HIGH_RATE = 0.3;
const HIGH_TIMES = 1.5;
export const STALE_DAYS = 20;
const DAY = 86400000;

const words = (t?: string | null) => plainText(t || '').replace(/[^a-z0-9]+/g, ' ').trim();
const DEPT: Record<string, string> = { valle: 'valle del cauca', guajira: 'la guajira', 'norte santander': 'norte de santander', 'san andres y providencia': 'san andres' };
const CITY: Record<string, string> = { 'santiago de cali': 'cali', 'cartagena de indias': 'cartagena', 'san jose de cucuta': 'cucuta', 'san juan de pasto': 'pasto', 'santa fe de bogota': 'bogota', 'santafe de bogota': 'bogota' };

// "Medellín", "MEDELLIN" and "Medellín - Antioquia" are one city; Rionegro (Antioquia) and Rionegro (Santander) are two.
function place(o: Pick<OrderItem, 'city' | 'department'>): { city: string; dept: string } {
  const own = words(o.department);
  const dept = DEPT[own] || own;
  let city = words(o.city).replace(/ d ?c$/, '');
  for (const d of [own, dept]) if (d && city.endsWith(` ${d}`)) city = city.slice(0, -d.length - 1).trim();
  city = CITY[city] || city;
  return { city, dept: city === 'bogota' ? '' : dept };
}

const KNOWN = CARRIERS.filter((c) => c !== 'Mensajería propia').map((name) => ({ name, id: words(name).replace(/ /g, '') }));
function carrierOf(raw?: string | null): { key: string; name: string } | null {
  const id = words(raw).replace(/ /g, '');
  if (!id) return null;
  // Short names only at the start: "envia" is also inside other words.
  const hit = KNOWN.find((k) => (k.id.length > 6 ? id.includes(k.id) : id.startsWith(k.id)));
  return hit ? { key: hit.id, name: hit.name } : { key: id, name: String(raw).trim() };
}

function productsOf(o: OrderItem, landings: Map<string, string>): { key: string; name: string }[] {
  if (o.landingPageId || !(o.source === 'shopify' || o.source === 'shopify_cart')) {
    const name = (landings.get(o.landingPageId) || o.productName || '').trim();
    return name ? [{ key: words(name), name }] : [];
  }
  const ids = new Map((o.shopifyItems || []).filter((i) => i.productId).map((i) => [i.title, i.productId!]));
  const out = new Map<string, string>();
  for (const l of orderLines(o)) {
    const title = (l.title || '').trim();
    const id = ids.get(l.title || '');
    if (title) out.set(id ? `p:${id}` : words(title), title);
  }
  return Array.from(out, ([key, name]) => ({ key, name }));
}

// The most used spelling; for a Shopify product, what its variants' titles share.
function bestName(key: string, names: Map<string, number>): string {
  const all = Array.from(names.keys());
  if (key.startsWith('p:') && all.length > 1) {
    let same = all[0];
    for (const x of all) while (!x.startsWith(same)) same = same.slice(0, -1);
    const cut = same.lastIndexOf(' - ');
    if (cut > 0) return same.slice(0, cut);
  }
  return Array.from(names).sort((a, b) => b[1] - a[1] || Number(a[0] === a[0].toUpperCase()) - Number(b[0] === b[0].toUpperCase()))[0][0];
}

// "MEDELLIN" or "medellin" → "Medellin".
const readable = (s: string) => (s === s.toUpperCase() || s === s.toLowerCase() ? s.toLowerCase().replace(/(^|[\s(-])([^\s(-])(?=[^\s]{2})/g, (_, a, b) => a + b.toUpperCase()).replace(/ (De|Del|La|Las|Los|El|Y)(?= )/g, (x) => x.toLowerCase()) : s);

type Group = Tally & { names: Map<string, number>; parts: Map<string, { delivered: number; returned: number }> };

export function deliveryReport(orders: OrderItem[], landings: { id: string; productName: string }[], since: number | null, now = Date.now()): DeliveryReport {
  const names = new Map(landings.map((l) => [l.id, l.productName]));
  // An order without department goes with the city's usual one.
  const usual = new Map<string, Map<string, number>>();
  const places = orders.map(place);
  for (const p of places) {
    if (!p.city || !p.dept) continue;
    const m = usual.get(p.city) || new Map<string, number>();
    m.set(p.dept, (m.get(p.dept) || 0) + 1);
    usual.set(p.city, m);
  }
  const top = (m?: Map<string, number>) => (m ? Array.from(m).sort((a, b) => b[1] - a[1])[0][0] : '');

  const groups: Record<Dim, Map<string, Group>> = { city: new Map(), carrier: new Map(), product: new Map() };
  const total: Tally = { delivered: 0, returned: 0, moving: 0, lost: 0 };
  let stale = 0;
  let noCarrier = 0;
  const depts = new Map<string, string>(); // city key → its department as written

  orders.forEach((o, i) => {
    if (o.status !== 'delivered' && o.status !== 'returned' && o.status !== 'shipped' && o.status !== 'admitted') return;
    if (since !== null && Date.parse(o.createdAt) < since) return;
    const kind = o.status === 'shipped' || o.status === 'admitted' ? 'moving' : o.status;
    const count = (t: Tally) => {
      t[kind]++;
      if (kind === 'returned') t.lost += o.totalAmount || 0;
    };
    count(total);
    if (kind === 'moving' && now - Date.parse(o.shippedAt || o.guideAt || o.createdAt) > STALE_DAYS * DAY) stale++;
    const p = places[i];
    const cityKey = p.city && `${p.city}|${p.dept || (p.city === 'bogota' ? '' : top(usual.get(p.city)))}`;
    const carrier = carrierOf(o.carrier);
    if (!carrier && kind !== 'moving') noCarrier++;
    if (cityKey && o.department?.trim() && p.dept) depts.set(cityKey, o.department.trim());
    const add = (dim: Dim, key: string, name: string, part?: string) => {
      const g = groups[dim].get(key) || { delivered: 0, returned: 0, moving: 0, lost: 0, names: new Map(), parts: new Map() };
      count(g);
      g.names.set(name, (g.names.get(name) || 0) + 1);
      if (part !== undefined && kind !== 'moving') {
        const x = g.parts.get(part) || { delivered: 0, returned: 0 };
        x[kind]++;
        g.parts.set(part, x);
      }
      groups[dim].set(key, g);
    };
    if (cityKey) add('city', cityKey, o.city.trim().replace(/\s*[-,(].*$/, '') || o.city.trim(), carrier?.key || '');
    if (carrier) add('carrier', carrier.key, carrier.name, cityKey || '');
    for (const x of productsOf(o, names)) add('product', x.key, x.name, cityKey || '');
  });

  const ended = total.delivered + total.returned;
  const rate = ended ? total.returned / ended : null;
  const label: Record<Dim, Map<string, string>> = { city: new Map(), carrier: new Map(), product: new Map() };
  (Object.keys(groups) as Dim[]).forEach((dim) => groups[dim].forEach((g, key) => label[dim].set(key, dim === 'city' ? readable(bestName(key, g.names)) : bestName(key, g.names))));
  // The department only where two cities share the name.
  const twice = new Map<string, number>();
  groups.city.forEach((_, key) => twice.set(key.split('|')[0], (twice.get(key.split('|')[0]) || 0) + 1));
  groups.city.forEach((_, key) => {
    if (twice.get(key.split('|')[0])! > 1 && depts.get(key)) label.city.set(key, `${label.city.get(key)} (${depts.get(key)})`);
  });

  const rows = (dim: Dim): DeliveryRow[] => {
    const other: Dim = dim === 'city' ? 'carrier' : 'city';
    return Array.from(groups[dim], ([key, g]) => {
      const n = g.delivered + g.returned;
      const r = n ? g.returned / n : null;
      const enough = n >= MIN_ENDED;
      return {
        key,
        name: label[dim].get(key)!,
        delivered: g.delivered,
        returned: g.returned,
        moving: g.moving,
        lost: g.lost,
        ended: n,
        rate: r,
        enough,
        high: enough && r! >= HIGH_RATE && r! >= HIGH_TIMES * rate!,
        parts: Array.from(g.parts, ([k, x]) => ({ key: k, name: k ? label[other].get(k) || k : other === 'carrier' ? 'Sin transportadora anotada' : 'Sin ciudad', ...x, ended: x.delivered + x.returned })).sort((a, b) => b.ended - a.ended),
      };
    });
  };
  return { total: { ...total, ended, rate }, stale, noCarrier, city: rows('city'), carrier: rows('carrier'), product: rows('product') };
}

/** Cities where two carriers do clearly different, both with enough orders: the worst and the best one. */
export function carrierGaps(cities: DeliveryRow[]) {
  return cities
    .map((c) => {
      const list = c.parts.filter((p) => p.key && p.ended >= MIN_ENDED).sort((a, b) => a.returned / a.ended - b.returned / b.ended);
      const [best, worst] = [list[0], list[list.length - 1]];
      return best && worst.returned / worst.ended - best.returned / best.ended >= 0.2 ? { city: c.name, best, worst } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.worst.returned - a.worst.returned);
}

export type Sort = 'returned' | 'rate' | 'ended';
export function sortRows(rows: DeliveryRow[], by: Sort): DeliveryRow[] {
  const v = (r: DeliveryRow) => (by === 'rate' ? (r.enough ? 1 + r.rate! : r.rate || 0) * (r.enough ? 1 : 0.5) : r[by]);
  return [...rows].sort((a, b) => v(b) - v(a) || b.ended - a.ended || b.moving - a.moving || a.name.localeCompare(b.name, 'es'));
}
