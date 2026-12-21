import { NextRequest } from 'next/server';
import { isVoidStatus } from '@/lib/types';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { PregonaError, checkPregonaKey, parseCatalog, pregonaPlan, shopifyKey, shopifyLines, type PregonaAuto, type PregonaCatalog, type PregonaLink } from '@/lib/server/pregona';
import { db, listLandings, listOrders } from '@/lib/server/db';
import { getProducts } from '@/lib/server/products';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { newPregonaHookKey } from '@/lib/server/pregona-hook';
import { publicBaseUrl } from '@/lib/server/vapi';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e instanceof PregonaError ? fail(e.message, 400) : failFrom(e));
const MODES: PregonaAuto[] = ['off', 'created', 'confirmed'];
const FUENTE = /^[A-Z0-9_]{2,60}$/;

const cleanLink = (l: any): PregonaLink | null =>
  l && Number(l.storeId) > 0 && Number(l.productId) > 0
    ? { storeId: Math.round(Number(l.storeId)), storeName: String(l.storeName || '').slice(0, 120), productId: Math.round(Number(l.productId)), name: String(l.name || '').slice(0, 160), size: l.size ? String(l.size).slice(0, 40) : null }
    : null;

async function readCatalog(): Promise<PregonaCatalog | null> {
  const { data } = await (await db()).from('settings').select('data').eq('id', 'pregona_catalog').maybeSingle();
  return (data?.data as PregonaCatalog) || null;
}

// Pregona of the current store: connection, auto-send, the Excel's stores and products, each Konnexa product with its link.
export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const canManage = role === 'owner' || role === 'admin';
    let s = (await storedIntegrations(orgId)).pregona;
    // Stores connected before the webhook existed get its key the first time a manager opens the card.
    if (canManage && s?.key && !s.hookKey) s = (await updateIntegrations((st) => (st.pregona && !st.pregona.hookKey ? { ...st, pregona: { ...st.pregona, hookKey: newPregonaHookKey() } } : st))).pregona;
    const [landings, products, catalog, orders] = await Promise.all([
      listLandings().catch(() => []),
      getProducts().catch(() => []),
      canManage ? readCatalog().catch(() => null) : null,
      s?.key && canManage ? listOrders(300).catch(() => []) : [],
    ]);
    // Product names of recent orders that Pregona wouldn't know (Shopify orders, unlinked products): rule ideas.
    const cfg = { links: s?.links || {}, rules: s?.rules || [], shopifyLinks: s?.shopifyLinks || {} };
    const live = orders.filter((o) => !isVoidStatus(o.status));
    const unmatched = Array.from(new Set(live.filter((o) => o.productName && o.source !== 'shopify' && !pregonaPlan(cfg, o).ok).map((o) => o.productName.trim()))).slice(0, 15);
    // Shopify products seen in recent orders (product - variant), most ordered first, plus the ones already linked.
    const seen = new Map<string, { key: string; title: string; orders: number }>();
    for (const o of live) for (const l of shopifyLines(o)) {
      const k = shopifyKey(l.title);
      if (!k) continue;
      const cur = seen.get(k) || { key: k, title: l.title, orders: 0 };
      cur.orders++;
      seen.set(k, cur);
    }
    for (const [k, v] of Object.entries(cfg.shopifyLinks)) if (!seen.has(k)) seen.set(k, { key: k, title: v.title, orders: 0 });
    const shopify = Array.from(seen.values())
      .sort((a, b) => b.orders - a.orders || a.title.localeCompare(b.title))
      .slice(0, 200)
      .map((x) => ({ ...x, link: cfg.shopifyLinks[x.key]?.link || null }));
    return ok({
      canManage,
      connected: Boolean(s?.key),
      fuente: s?.fuente || null,
      // Pregona → Konnexa (only managers see the key: it opens these two addresses).
      hook:
        canManage && s?.hookKey
          ? {
              key: s.hookKey,
              ordersUrl: `${publicBaseUrl(req.nextUrl.origin)}/api/pregona/pedidos/${orgId}`,
              webhookUrl: `${publicBaseUrl(req.nextUrl.origin)}/api/pregona/webhook/${orgId}`,
              log: s.hookLog || [],
              lastReadAt: s.lastReadAt || null,
            }
          : null,
      autoSend: s?.autoSend || 'off',
      catalog,
      rules: s?.rules || [],
      unmatched,
      shopify,
      products: [
        ...landings.map((l) => ({ id: l.id, name: l.productName || l.title, image: l.mainImage || null, kind: 'landing', link: s?.links?.[l.id] || null })),
        ...products.map((p) => ({ id: p.id, name: p.name, image: p.image || null, kind: 'product', link: s?.links?.[p.id] || null })),
      ],
    });
  } catch (e) {
    return handle(e);
  }
}

// { key, fuente } connects (the key is checked first); { autoSend } / { fuente } change settings; { disconnect: true }.
export async function PUT(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    if (b.disconnect) {
      await updateIntegrations((s) => {
        const { pregona: _gone, ...rest } = s;
        return rest;
      });
      return ok();
    }
    const fuente = b.fuente !== undefined ? String(b.fuente).trim().toUpperCase() : undefined;
    if (fuente !== undefined && !FUENTE.test(fuente)) return fail('La «fuente» va en mayúsculas, con letras, números o _ (la que te dio Pregona).', 400);
    const autoSend = MODES.includes(b.autoSend) ? (b.autoSend as PregonaAuto) : undefined;
    const key = String(b.key ?? '').trim();
    if (key) {
      if (key.length < 8 || key.length > 500 || /\s/.test(key)) return fail('La llave no parece válida. Cópiala completa, sin espacios.', 400);
      await checkPregonaKey(key);
      await updateIntegrations((s) => ({
        ...s,
        pregona: {
          ...(s.pregona || {}), // a new key keeps the links, rules and the webhook key
          key: seal(key),
          fuente: fuente || s.pregona?.fuente || 'SECRET_PREGONA_ALL',
          autoSend: autoSend || s.pregona?.autoSend || 'off',
          links: s.pregona?.links || {},
          hookKey: s.pregona?.hookKey || newPregonaHookKey(),
          connectedAt: new Date().toISOString(),
        },
      }));
      return ok();
    }
    // A new webhook key (the old one stops working): { newHookKey: true }.
    if (b.newHookKey) {
      const cur = await updateIntegrations((s) => (s.pregona ? { ...s, pregona: { ...s.pregona, hookKey: newPregonaHookKey(), hookLog: [], lastReadAt: undefined } } : s));
      if (!cur.pregona) return fail('Conecta Pregona primero.', 400);
      return ok();
    }
    // Name rules, all at once: { rules: [{ match, link }] }.
    const rules = Array.isArray(b.rules)
      ? (b.rules as any[])
          .slice(0, 100)
          .map((r) => ({ match: String(r?.match || '').replace(/\s+/g, ' ').trim().slice(0, 80), link: cleanLink(r?.link) }))
          .filter((r): r is { match: string; link: PregonaLink } => r.match.length >= 2 && Boolean(r.link))
      : undefined;
    // Shopify products: { shopifyLinks: [{ title, link | null }] } (one or several; null removes).
    const shop = Array.isArray(b.shopifyLinks) ? (b.shopifyLinks as any[]).slice(0, 200).map((x) => ({ title: String(x?.title || '').trim().slice(0, 160), link: cleanLink(x?.link) })).filter((x) => shopifyKey(x.title)) : null;
    const cur = await updateIntegrations((s) => {
      if (!s.pregona) return s;
      let shopifyLinks = s.pregona.shopifyLinks;
      if (shop) {
        shopifyLinks = { ...(shopifyLinks || {}) };
        for (const x of shop) {
          if (x.link) shopifyLinks[shopifyKey(x.title)] = { title: x.title, link: x.link };
          else delete shopifyLinks[shopifyKey(x.title)];
        }
      }
      return { ...s, pregona: { ...s.pregona, hookKey: s.pregona.hookKey || newPregonaHookKey(), ...(fuente ? { fuente } : {}), ...(autoSend ? { autoSend } : {}), ...(rules ? { rules } : {}), ...(shop ? { shopifyLinks } : {}) } };
    });
    if (!cur.pregona) return fail('Conecta Pregona primero.', 400);
    return ok();
  } catch (e) {
    return handle(e);
  }
}

// Link a Konnexa product to a Pregona product: { productId, link: PregonaLink | null }.
export async function PATCH(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    // Several at once (automatic linking by name): { links: [{ productId, link }] }.
    if (Array.isArray(b.links)) {
      const list = (b.links as any[]).slice(0, 200).map((x) => ({ id: String(x?.productId || ''), link: cleanLink(x?.link) })).filter((x) => /^[\w-]{1,80}$/.test(x.id) && x.link);
      const cur = await updateIntegrations((s) => {
        if (!s.pregona) return s;
        const links = { ...(s.pregona.links || {}) };
        for (const x of list) links[x.id] = x.link!;
        return { ...s, pregona: { ...s.pregona, links } };
      });
      if (!cur.pregona) return fail('Conecta Pregona primero.', 400);
      return ok({ linked: list.length });
    }
    const id = String(b.productId || '');
    if (!/^[\w-]{1,80}$/.test(id)) return fail('Producto no válido.', 400);
    const l = b.link;
    const link = cleanLink(l);
    if (l && !link) return fail('Escribe el ID de la tienda y el ID del producto en Pregona (solo números).', 400);
    const cur = await updateIntegrations((s) => {
      if (!s.pregona) return s;
      const links = { ...(s.pregona.links || {}) };
      if (link) links[id] = link;
      else delete links[id];
      return { ...s, pregona: { ...s.pregona, links } };
    });
    if (!cur.pregona) return fail('Conecta Pregona primero.', 400);
    return ok();
  } catch (e) {
    return handle(e);
  }
}

// Upload Pregona's Excel (Tiendas y Productos): the file's bytes as the body, its name in ?name=.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const buf = Buffer.from(await req.arrayBuffer());
    if (!buf.length) return fail('Elige el Excel que te mandó Pregona.', 400);
    if (buf.length > 8 * 1024 * 1024) return fail('El archivo es muy grande (máximo 8 MB).', 400);
    let catalog: PregonaCatalog;
    try {
      catalog = parseCatalog(buf, req.nextUrl.searchParams.get('name'));
    } catch (e: any) {
      return fail(e instanceof PregonaError ? e.message : 'No pudimos leer el Excel. Súbelo como .xlsx, tal como te lo mandó Pregona.', 400);
    }
    const { error } = await (await db()).from('settings').upsert({ id: 'pregona_catalog', data: catalog });
    if (error) throw new Error(error.message);
    return ok({ stores: catalog.stores.length, products: catalog.products.length });
  } catch (e) {
    return handle(e);
  }
}
