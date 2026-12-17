import { NextRequest } from 'next/server';
import { updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { pregonaConfig, pregonaProductName, type PregonaCatalog, type PregonaLink } from '@/lib/server/pregona';
import { addProducts } from '@/lib/server/products';
import { cleanProduct, type CatalogProduct } from '@/lib/products';
import { db } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e?.userFacing ? fail(e.message, 400) : failFrom(e));

// Bring several Pregona products into Konnexa as WhatsApp products, already linked:
// { items: [{ storeId, productId, price, name? }] } (price of 1 unit, in pesos).
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const cfg = await pregonaConfig();
    if (!cfg) return fail('Conecta Pregona primero.', 400);
    const b = await req.json().catch(() => ({}));
    const items: any[] = Array.isArray(b.items) ? b.items.slice(0, 100) : [];
    if (!items.length) return fail('Elige al menos un producto.', 400);
    const { data } = await (await db()).from('settings').select('data').eq('id', 'pregona_catalog').maybeSingle();
    const catalog = data?.data as PregonaCatalog | null;
    if (!catalog) return fail('Sube primero el Excel de Pregona.', 400);
    const already = new Set(Object.values(cfg.links).map((l) => `${l.storeId}:${l.productId}`));
    const made: { product: CatalogProduct; link: PregonaLink }[] = [];
    for (const it of items) {
      const storeId = Number(it?.storeId);
      const productId = Number(it?.productId);
      const row = catalog.products.find((p) => p.id === productId && p.storeId === storeId);
      if (!row || already.has(`${storeId}:${productId}`)) continue;
      const store = catalog.stores.find((s) => s.id === storeId);
      if (store && !store.api) continue;
      const name = String(it?.name || '').trim() || pregonaProductName(row);
      const p = cleanProduct({ name, offers: [{ units: 1, price: it?.price }], description: '', details: '', image: '', active: true });
      if (typeof p === 'string') return fail(p, 400);
      made.push({ product: p, link: { storeId, storeName: store?.name || '', productId, name: row.name, size: row.size || null } });
      already.add(`${storeId}:${productId}`);
    }
    if (!made.length) return fail('Esos productos ya estaban en Konnexa o su tienda no recibe ventas por API.', 400);
    const added = await addProducts(made.map((m) => m.product));
    await updateIntegrations((s) => {
      if (!s.pregona) return s;
      const links = { ...(s.pregona.links || {}) };
      for (const m of made.slice(0, added.length)) links[m.product.id] = m.link;
      return { ...s, pregona: { ...s.pregona, links } };
    });
    return ok({ added: added.length, skipped: items.length - added.length });
  } catch (e) {
    return handle(e);
  }
}
