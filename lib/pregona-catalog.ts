// Pregona's catalog on the client: several Pregona products can be the same item in the warehouse (same store and
// "ID Stock", e.g. "Horse Boost" and "Horse b meta venta 2" made from Shopify variants). They are shown as one.
export interface PregonaCatProduct {
  id: number;
  storeId: number;
  name: string;
  size: string;
  stockId: string;
}
export interface PregonaGroup extends PregonaCatProduct {
  aka: string[]; // other names in Pregona for the same stock
  ids: number[]; // every ID Pregona of the group
}

export const plainText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Long numeric "sizes" in Pregona's Excel are Shopify variant codes, not sizes.
export const sizeLabel = (size: string) => (size && !/^\d{5,}$/.test(size.trim()) ? size.trim() : '');

// One entry per store + stock (each size has its own stock in the warehouse); the first product of the Excel stands for the group.
export function groupByStock(products: PregonaCatProduct[]): PregonaGroup[] {
  const map = new Map<string, PregonaGroup>();
  for (const p of products) {
    const k = p.stockId ? `${p.storeId}:${p.stockId}` : `${p.storeId}:id${p.id}`;
    const g = map.get(k);
    if (!g) map.set(k, { ...p, aka: [], ids: [p.id] });
    else {
      g.ids.push(p.id);
      if (plainText(p.name) !== plainText(g.name) && !g.aka.some((a) => plainText(a) === plainText(p.name))) g.aka.push(p.name);
    }
  }
  return Array.from(map.values());
}

// How sure we are that two product names are the same: 3 = same name, 2 = every word of one is in the other.
export function nameScore(a: string, b: string) {
  const pa = plainText(a);
  const pb = plainText(b);
  if (!pa || !pb) return 0;
  if (pa === pb) return 3;
  const wa = pa.split(' ').filter((w) => w.length >= 3);
  const wb = pb.split(' ').filter((w) => w.length >= 3);
  if (wa.length && wb.length && (wa.every((w) => wb.includes(w)) || wb.every((w) => wa.includes(w)))) return 2;
  return 0;
}

// Best Pregona items for a name (any of the item's names counts), only stores that receive sales by API.
export function suggestFor(name: string, groups: PregonaGroup[], apiStore: (id: number) => boolean, max = 8) {
  return groups
    .filter((g) => apiStore(g.storeId))
    .map((g) => ({ g, s: Math.max(nameScore(name, g.name), ...g.aka.map((a) => nameScore(name, a))) }))
    .filter((x) => x.s >= 2)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.g);
}
