// Inventario: units free to sell of each product. Never subtracted by hand from each order: it is worked out as
// what was counted + what came in ± what the orders moved since that count, so a missed step can't leave it wrong.
import { isConfirmedStatus } from '@/lib/order-filters';
import type { OrderItem, OrderStatus } from '@/lib/types';

export interface StockSource {
  key: string; // landing id, prd-… or s:<Shopify title>
  per: number; // units that leave for each one sold (a Shopify "Combo x2" = 2)
}
export type MoveKind = 'in' | 'out' | 'count';
export interface StockMove {
  at: string;
  by: string | null;
  kind: MoveKind;
  qty: number;
  note?: string;
}
export interface StockItem {
  id: string;
  name: string;
  sources: StockSource[];
  min: number; // warn at this many or fewer
  base: number; // counted, plus/minus what was added or taken by hand since
  countedAt: string; // orders count from here
  createdAt: string;
  moves: StockMove[]; // newest first, only to look at
}
export type StockState = 'ok' | 'low' | 'out';
export interface StockRow extends StockItem {
  available: number;
  sold: number; // units that left in orders in the last 14 days
  daysLeft: number | null;
  state: StockState;
}
export interface SourceOption {
  key: string;
  name: string;
  kind: 'landing' | 'product' | 'shopify';
  group: string; // the same for products marked as "mismo producto que…"
}
export type StockLog = { at: string; d: 1 | -1 }[];
export interface StockOrder {
  units: number;
  landingPageId: string;
  source?: string | null;
  comboName?: string | null;
  shopifyItems?: OrderItem['shopifyItems'] | null;
  stock: StockLog | null;
}

export const MAX_ITEMS = 200;
export const MAX_QTY = 1_000_000;
const DAY = 86_400_000;
const WINDOW = 14;

/** A confirmed order holds its units until it's cancelled or returned. */
const holds = (s?: string | null) => isConfirmedStatus(s as OrderStatus) && s !== 'returned';

/** What to save in the order when its status changes: -1 its units leave, +1 they come back. */
export function stockLog(prev: StockLog | undefined, from: string | null, to: string, at: string): { stock?: StockLog } {
  if (holds(from) === holds(to)) return {};
  return { stock: [...(prev || []), { at, d: (holds(to) ? -1 : 1) as 1 | -1 }].slice(-20) };
}

export const titleKey = (title: string) =>
  `s:${title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 120)}`;

/** What an order carries: its landing or product, or each Shopify line. */
export function orderLines(o: Omit<StockOrder, 'stock'>): { key: string; title?: string; units: number }[] {
  const units = Math.max(1, Math.round(Number(o.units) || 1));
  if (o.landingPageId) return [{ key: o.landingPageId, units }];
  let lines = (o.shopifyItems || []).map((i) => ({ title: String(i.title || ''), units: Math.max(1, Number(i.qty) || 1) }));
  // Recovered carts only keep "2 x Title, 1 x Other".
  if (!lines.length && (o.source === 'shopify' || o.source === 'shopify_cart'))
    lines = (o.comboName || '')
      .split(/,\s(?=\d+\sx\s)/)
      .map((x) => /^(\d+)\sx\s(.+)$/.exec(x.trim()))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => ({ title: m[2].trim(), units: Number(m[1]) || 1 }));
  // "Editar pedido" changes the order's units, not its line.
  if (lines.length === 1) lines[0].units = units;
  return lines.map((l) => ({ key: titleKey(l.title), title: l.title, units: l.units }));
}

export const stateOf = (available: number, min: number): StockState => (available <= 0 ? 'out' : available <= min ? 'low' : 'ok');

export function computeStock(items: StockItem[], orders: StockOrder[], now = Date.now()): StockRow[] {
  const byKey = new Map<string, { item: StockItem; per: number }>();
  for (const item of items) for (const s of item.sources) byKey.set(s.key, { item, per: s.per });
  const moved = new Map<string, number>();
  const sold = new Map<string, number>();
  const from = now - WINDOW * DAY;
  for (const o of orders) {
    if (!o.stock?.length) continue;
    for (const line of orderLines(o)) {
      const hit = byKey.get(line.key);
      if (!hit) continue;
      const { item, per } = hit;
      let after = 0;
      let recent = 0;
      for (const e of o.stock) {
        const t = Date.parse(e.at);
        if (t > Date.parse(item.countedAt)) after += e.d;
        if (t > from && t > Date.parse(item.createdAt)) recent += e.d;
      }
      const units = line.units * per;
      moved.set(item.id, (moved.get(item.id) || 0) + after * units);
      if (recent < 0) sold.set(item.id, (sold.get(item.id) || 0) - recent * units);
    }
  }
  return items.map((item) => {
    const available = item.base + (moved.get(item.id) || 0);
    const out = sold.get(item.id) || 0;
    const days = Math.min(WINDOW, (now - Date.parse(item.createdAt)) / DAY);
    return { ...item, available, sold: out, daysLeft: out > 0 && days >= 3 && available > 0 ? Math.floor(available / (out / days)) : null, state: stateOf(available, item.min) };
  });
}

const whole = (v: unknown) => (String(v ?? '').trim() === '' ? NaN : Number(v));
const okQty = (n: number, least: number) => Number.isInteger(n) && n >= least && n <= MAX_QTY;

export function cleanItem(raw: any): { name: string; sources: StockSource[]; min: number } | string {
  const name = String(raw?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return 'Ponle un nombre al producto.';
  const sources: StockSource[] = [];
  for (const s of Array.isArray(raw?.sources) ? raw.sources.slice(0, 60) : []) {
    const key = String(s?.key ?? '').slice(0, 140);
    const per = whole(s?.per ?? 1);
    if (!key || sources.some((x) => x.key === key)) continue;
    if (!okQty(per, 1) || per > 100) return 'Las unidades por venta van de 1 a 100.';
    sources.push({ key, per });
  }
  if (!sources.length) return 'Elige al menos una landing o producto que descuente de aquí.';
  const min = whole(raw?.min ?? 0);
  if (!okQty(min, 0)) return 'Escribe con cuántas unidades te avisamos (0 o más).';
  return { name, sources, min };
}

export function cleanMove(raw: any): { kind: MoveKind; qty: number; note: string } | string {
  const kind = raw?.kind;
  if (kind !== 'in' && kind !== 'out' && kind !== 'count') return 'Elige qué quieres anotar.';
  const qty = whole(raw?.qty);
  if (!okQty(qty, kind === 'count' ? 0 : 1)) return 'Escribe la cantidad en números enteros.';
  return { kind, qty, note: String(raw?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) };
}
