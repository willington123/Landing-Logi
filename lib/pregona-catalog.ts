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
