// Inventario, saved per store in "settings" (row "inventory"). The numbers are worked out in lib/inventory.ts.
import { randomUUID } from 'crypto';
import { allRows, db, listLandingRefs } from '@/lib/server/db';
import { getProducts } from '@/lib/server/products';
import { productGroups } from '@/lib/products';
import { MAX_ITEMS, cleanItem, cleanMove, computeStock, orderLines, type SourceOption, type StockItem, type StockOrder, type StockRow, type StockState } from '@/lib/inventory';

const ROW = 'inventory';
const ALERTS = 'inventory_alerts';
const DAY = 86_400_000;
const COLUMNS = 'landingPageId:data->>landingPageId, units:data->units, source:data->>source, comboName:data->>comboName, shopifyItems:data->shopifyItems';

export class StockError extends Error {
  status = 400;
}
interface Saved {
  rev: number;
  items: StockItem[];
}

async function read(): Promise<Saved | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', ROW).maybeSingle();
  if (error) throw new Error(error.message);
  const d = data?.data as Saved | undefined;
  return d && Array.isArray(d.items) ? d : null;
}

// Two people saving at once: the second one starts again from what the first one left.
async function change(fn: (items: StockItem[]) => StockItem[]) {
  for (let i = 0; i < 5; i++) {
    const cur = await read();
    const next: Saved = { rev: (cur?.rev || 0) + 1, items: fn(cur?.items || []) };
    const d = await db();
    if (!cur) {
      const { error } = await d.from('settings').insert({ id: ROW, data: next });
      if (!error) return;
      if ((error as { code?: string }).code !== '23505') throw new Error(error.message);
      continue;
    }
    const { data, error } = await d.from('settings').update({ data: next }).eq('id', ROW).eq('data->>rev', String(cur.rev)).select('id');
    if (error) throw new Error(error.message);
    if (data?.length) return;
  }
  throw new Error('Otra persona está cambiando el inventario. Intenta de nuevo.');
}

export async function stockRows(now = Date.now()): Promise<StockRow[]> {
  const items = (await read())?.items || [];
  if (!items.length) return [];
  // Orders that moved units since the oldest count (they may have come in long before), or in the last two weeks.
  const since = Math.min(now - 14 * DAY, ...items.map((i) => Date.parse(i.countedAt))) - 120 * DAY;
  const d = await db();
  const orders = await allRows<StockOrder>((a, b) =>
    d
      .from('orders')
      .select(`${COLUMNS}, stock:data->stock`)
      .not('data->stock', 'is', null)
      .gte('created_at', new Date(since).toISOString())
      .order('created_at', { ascending: true })
      .order('id')
      .range(a, b),
  );
  return computeStock(items, orders, now);
}

// What can be linked: landings, WhatsApp products and the Shopify products seen in recent orders.
export async function sourceOptions(): Promise<SourceOption[]> {
  const [landings, products, shopify] = await Promise.all([
    listLandingRefs(),
    getProducts(),
    (await db()).from('orders').select(COLUMNS).in('data->>source', ['shopify', 'shopify_cart']).order('created_at', { ascending: false }).limit(1000),
  ]);
  if (shopify.error) throw new Error(shopify.error.message);
  const { mainOf } = productGroups(products);
  const out: SourceOption[] = [
    ...landings.map((l) => ({ key: l.id, name: l.name, kind: 'landing' as const, group: l.id })),
    ...products.map((p) => ({ key: p.id, name: p.name, kind: 'product' as const, group: mainOf.get(p.id) || p.id })),
  ];
  const seen = new Set<string>();
  for (const o of (shopify.data || []) as unknown as StockOrder[])
    for (const l of orderLines({ ...o, landingPageId: o.landingPageId || '' }))
      if (l.title && !seen.has(l.key)) {
        seen.add(l.key);
        out.push({ key: l.key, name: l.title, kind: 'shopify', group: l.key });
      }
  return out;
}

export async function saveItem(raw: any, by: string | null) {
  const c = cleanItem(raw);
  if (typeof c === 'string') throw new StockError(c);
  const id = raw?.id ? String(raw.id) : '';
  const first = id ? null : cleanMove({ kind: 'count', qty: raw?.count });
  if (typeof first === 'string') throw new StockError('Escribe cuántas unidades tienes para vender.');
  const now = new Date().toISOString();
  await change((items) => {
    const taken = items.find((i) => i.id !== id && i.sources.some((s) => c.sources.some((x) => x.key === s.key)));
    if (taken) throw new StockError(`Uno de esos productos ya descuenta de «${taken.name}». Quítalo de allá primero.`);
    if (id) {
      if (!items.some((i) => i.id === id)) throw new StockError('Ese producto ya no está en el inventario. Actualiza la página.');
      return items.map((i) => (i.id === id ? { ...i, ...c } : i));
    }
    if (items.length >= MAX_ITEMS) throw new StockError(`Puedes llevar hasta ${MAX_ITEMS} productos.`);
    return [...items, { id: randomUUID().slice(0, 8), ...c, base: first!.qty, countedAt: now, createdAt: now, moves: [{ at: now, by, kind: 'count', qty: first!.qty }] }];
  });
}

export async function moveItem(id: string, raw: any, by: string | null) {
  const m = cleanMove(raw);
  if (typeof m === 'string') throw new StockError(m);
  const at = new Date().toISOString();
  await change((items) => {
    if (!items.some((i) => i.id === id)) throw new StockError('Ese producto ya no está en el inventario. Actualiza la página.');
    return items.map((i) =>
      i.id !== id
        ? i
        : {
            ...i,
            ...(m.kind === 'count' ? { base: m.qty, countedAt: at } : { base: i.base + (m.kind === 'in' ? m.qty : -m.qty) }),
            moves: [{ at, by, kind: m.kind, qty: m.qty, ...(m.note ? { note: m.note } : {}) }, ...i.moves].slice(0, 30),
          },
    );
  });
}

export async function removeItem(id: string) {
  await change((items) => items.filter((i) => i.id !== id));
}

// Every 5 minutes: one notice when a product gets low and another when it runs out.
export async function processStockAlerts() {
  const rows = await stockRows();
  if (!rows.length) return;
  const d = await db();
  const { data, error } = await d.from('settings').select('data').eq('id', ALERTS).maybeSingle();
  if (error) throw new Error(error.message);
  const before = (data?.data as Record<string, StockState> | undefined) || {};
  const after = Object.fromEntries(rows.map((r) => [r.id, r.state]));
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const saved = await d.from('settings').upsert({ id: ALERTS, data: after });
  if (saved.error) throw new Error(saved.error.message);
  const { pushToStore } = await import('@/lib/server/push');
  for (const r of rows) {
    const was = before[r.id] || 'ok';
    if (r.state === was || r.state === 'ok' || (r.state === 'low' && was === 'out')) continue;
    await pushToStore({
      kind: 'alert',
      chatId: `inventario-${r.id}`,
      title: r.state === 'out' ? `📦 Se agotó: ${r.name}` : `📦 Se está acabando: ${r.name}`,
      body: r.state === 'out' ? 'No quedan unidades para vender. Los pedidos siguen entrando.' : `Quedan ${r.available} ${r.available === 1 ? 'unidad' : 'unidades'} para vender.`,
      url: '/inventario',
    });
  }
}
