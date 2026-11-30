import { NextRequest } from 'next/server';
import { seal, storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { HokoError, hokoConfig, hokoConnect, newHookKey, searchStocks, type HokoLink } from '@/lib/server/hoko';
import { publicBaseUrl } from '@/lib/server/vapi';
import { listLandings } from '@/lib/server/db';
import { getProducts } from '@/lib/server/products';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const handle = (e: any) => (e instanceof Forbidden ? fail(e.message, 403) : e instanceof HokoError ? fail(e.message, 400) : failFrom(e));
const COURIERS = ['cheapest', 'ENVIA', 'INTERRAPIDISIMO', 'COORDINADORA', 'SERVIENTREGA', 'HOKO', 'SAFERBO'];

// Hoko of the current store: account, auto-send, courier, each product with its linked stock, webhook address.
export async function GET(req: NextRequest) {
  try {
    const orgId = await currentOrgId();
    const role = await currentRole();
    const s = (await storedIntegrations(orgId)).hoko;
    const [landings, products] = await Promise.all([listLandings().catch(() => []), getProducts().catch(() => [])]);
    return ok({
      canManage: role === 'owner' || role === 'admin',
      connected: Boolean(s?.password),
      email: s?.email || null,
      storeName: s?.storeName || null,
      autoSend: Boolean(s?.autoSend),
      courier: s?.courier || 'cheapest',
      webhookUrl: s?.hookKey ? `${publicBaseUrl(req.nextUrl.origin)}/api/hoko/webhook/${orgId}?k=${s.hookKey}` : null,
      log: s?.log || [],
      products: [
        ...landings.map((l) => ({ id: l.id, name: l.productName || l.title, image: l.mainImage || null, kind: 'landing', link: s?.links?.[l.id] || null })),
        ...products.map((p) => ({ id: p.id, name: p.name, image: p.image || null, kind: 'product', link: s?.links?.[p.id] || null })),
      ],
    });
  } catch (e) {
    return handle(e);
  }
}

// { email, password } connects (logs in first); { autoSend } / { courier } change the settings; { disconnect: true }.
export async function PUT(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    if (b.disconnect) {
      await updateIntegrations((s) => {
        const { hoko: _gone, ...rest } = s;
        return rest;
      });
      return ok();
    }
    const email = String(b.email ?? '').trim().slice(0, 200);
    const password = String(b.password ?? '').slice(0, 200);
    if (email || password) {
      if (!/@/.test(email) || !password) return fail('Escribe el correo y la contraseña con los que entras a Hoko.', 400);
      const r = await hokoConnect(email, password);
      await updateIntegrations((s) => ({
        ...s,
        hoko: {
          email,
          password: seal(password),
          token: seal(r.token),
          tokenAt: new Date().toISOString(),
          storeName: r.storeName,
          autoSend: b.autoSend !== undefined ? Boolean(b.autoSend) : (s.hoko?.autoSend ?? false),
          courier: s.hoko?.courier || 'cheapest',
          links: s.hoko?.links || {},
          hookKey: s.hoko?.hookKey || newHookKey(),
          connectedAt: new Date().toISOString(),
          log: s.hoko?.log || [],
        },
      }));
      return ok({ storeName: r.storeName });
    }
    const cur = await updateIntegrations((s) =>
      s.hoko
        ? {
            ...s,
            hoko: {
              ...s.hoko,
              ...(b.autoSend !== undefined ? { autoSend: Boolean(b.autoSend) } : {}),
              ...(COURIERS.includes(b.courier) ? { courier: String(b.courier) } : {}),
            },
          }
        : s,
    );
    if (!cur.hoko) return fail('Conecta Hoko primero.', 400);
    return ok();
  } catch (e) {
    return handle(e);
  }
}

// Link a product to a Hoko stock: { productId, link: HokoLink | null }.
export async function PATCH(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const id = String(b.productId || '');
    if (!/^[\w-]{1,80}$/.test(id)) return fail('Producto no válido.', 400);
    const l = b.link;
    const link: HokoLink | null =
      l && Number(l.stockId) > 0
        ? { stockId: Number(l.stockId), productId: Number(l.productId) || null, name: String(l.name || '').slice(0, 120), image: l.image ? String(l.image).slice(0, 500) : null, price: Number(l.price) || null }
        : null;
    const cur = await updateIntegrations((s) => {
      if (!s.hoko) return s;
      const links = { ...(s.hoko.links || {}) };
      if (link) links[id] = link;
      else delete links[id];
      return { ...s, hoko: { ...s.hoko, links } };
    });
    if (!cur.hoko) return fail('Conecta Hoko primero.', 400);
    return ok();
  } catch (e) {
    return handle(e);
  }
}

// Search the store's stocks and Hoko's shared stock: { q }.
export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const cfg = await hokoConfig();
    if (!cfg) return fail('Conecta Hoko primero.', 400);
    return ok({ results: await searchStocks(cfg, String(b.q || '').slice(0, 80)) });
  } catch (e) {
    return handle(e);
  }
}
