// Server-only data access for Supabase. Import only from API routes / server components.
// Uses the service role key, so it must never reach the browser.
import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudEnabled, rawDb } from '@/lib/server/supabase';
import { currentOrgId } from '@/lib/server/tenant';
import { access, assertCanAddLanding } from '@/lib/server/billing';
import type { LandingPageConfig, OrderItem } from '@/lib/types';
import { isConfirmedStatus } from '@/lib/order-filters';
import { stockLog } from '@/lib/inventory';
import { forgetLanding, forgetVisits, landingVisits, withVisits } from '@/lib/server/landing-public';

export { cloudEnabled };

const BUCKET = 'landing-images';

// Tables whose rows belong to one account (organization). db() limits every query to the current one.
const TENANT_TABLES = new Set(['landings', 'orders', 'settings', 'calls', 'wa_conversations', 'wa_messages', 'appointments']);

const withOrg = (v: any, org: string) => (Array.isArray(v) ? v.map((r) => ({ ...r, org_id: org })) : { ...v, org_id: org });
const withoutOrg = (v: any) => {
  if (!v || typeof v !== 'object') return v;
  const { org_id: _ignored, ...rest } = v;
  return rest;
};

type TableBuilder = ReturnType<SupabaseClient['from']>;
export interface ScopedTable {
  select: TableBuilder['select'];
  update: TableBuilder['update'];
  delete: TableBuilder['delete'];
  insert: TableBuilder['insert'];
  upsert: TableBuilder['upsert'];
}
export interface ScopedDb {
  from(table: string): ScopedTable;
  orgId: string;
}

// Database access for the current account: reads, updates and deletes are filtered by org_id,
// inserts and upserts get it set. Rows of other accounts are never visible or writable.
export async function db(): Promise<ScopedDb> {
  if (!cloudEnabled()) rawDb(); // throws the "not configured" message
  const org = await currentOrgId();
  const c = rawDb();
  return {
    orgId: org,
    from(table: string) {
      if (!TENANT_TABLES.has(table)) throw new Error(`Tabla sin cuenta: ${table}. Usa rawDb() para tablas globales.`);
      const b = c.from(table);
      return {
        select: (...args: any[]) => (b.select as any)(...args).eq('org_id', org),
        update: (v: any, o?: any) => b.update(withoutOrg(v), o).eq('org_id', org),
        delete: (o?: any) => b.delete(o).eq('org_id', org),
        insert: (v: any, o?: any) => b.insert(withOrg(v, org), o),
        // Only for tables whose primary key includes org_id (settings, wa_conversations) or with ignoreDuplicates.
        upsert: (v: any, o?: any) => b.upsert(withOrg(v, org), o),
      } as ScopedTable;
    },
  };
}

// One row of "settings" of the current account (null if it isn't there). Rows asked for at the same moment travel in one
// query: a screen such as Mensajes needs a dozen of them every few seconds. Nothing is kept: every call reads fresh data.
const ROWS_AT_ONCE = 150; // ids per query (they travel in the address)
type Waiting = { id: string; ok: (data: unknown) => void; no: (e: Error) => void };
const waitingRows = new Map<string, Waiting[]>();
export async function settingRow<T>(id: string): Promise<T | null> {
  return (await settingRows<T>([id]))[0];
}
// Several rows, in the same order (null for the ones that aren't there).
export async function settingRows<T>(ids: string[]): Promise<(T | null)[]> {
  if (!cloudEnabled()) rawDb(); // throws the "not configured" message
  const org = await currentOrgId();
  return Promise.all(
    ids.map(
      (id) =>
        new Promise<T | null>((ok, no) => {
          const list = waitingRows.get(org);
          const item: Waiting = { id, ok: ok as (data: unknown) => void, no };
          if (list) return void list.push(item);
          waitingRows.set(org, [item]);
          setImmediate(() => readTogether(org));
        }),
    ),
  );
}
async function readTogether(org: string) {
  const list = waitingRows.get(org) || [];
  waitingRows.delete(org);
  try {
    const ids = Array.from(new Set(list.map((w) => w.id)));
    const found = new Map<string, unknown>();
    await Promise.all(
      Array.from({ length: Math.ceil(ids.length / ROWS_AT_ONCE) }, async (_, i) => {
        const { data, error } = await rawDb().from('settings').select('id, data').eq('org_id', org).in('id', ids.slice(i * ROWS_AT_ONCE, (i + 1) * ROWS_AT_ONCE));
        if (error) throw new Error(error.message);
        for (const r of data || []) found.set(r.id as string, r.data);
      }),
    );
    const given = new Set<string>();
    for (const w of list) {
      const v = found.get(w.id) ?? null;
      // Callers change what they read before saving it: each one gets its own copy.
      w.ok(given.has(w.id) ? structuredClone(v) : v);
      given.add(w.id);
    }
  } catch (e) {
    for (const w of list) w.no(e as Error);
  }
}

// Changes one row of "settings" without losing what someone else saves at the same moment: it is only saved if the row
// is still the one that was read ("rev" goes up with every change); if not, fn runs again with the new one.
// fn only calculates (it may run several times) and returns undefined to leave the row as it is.
const CHANGE_TRIES = 40;
export async function changeSetting<T extends object>(id: string, fn: (cur: T | null) => Omit<T, 'rev'> | undefined, orgId?: string): Promise<T | null> {
  const org = orgId || (await currentOrgId());
  const table = () => rawDb().from('settings');
  for (let i = 0; i < CHANGE_TRIES; i++) {
    if (i) await new Promise((r) => setTimeout(r, Math.random() * Math.min(400, 20 * i)));
    const read = await table().select('data').eq('org_id', org).eq('id', id).maybeSingle();
    if (read.error) throw new Error(read.error.message);
    const cur = (read.data?.data as (T & { rev?: number }) | undefined) ?? null;
    const rev = cur?.rev;
    const next = fn(cur);
    if (next === undefined) return cur;
    const data = { ...next, rev: (Number(rev) || 0) + 1 };
    if (!cur) {
      const { data: made, error } = await table().upsert({ org_id: org, id, data }, { onConflict: 'org_id,id', ignoreDuplicates: true }).select('id');
      if (error) throw new Error(error.message);
      if (made?.length) return data as unknown as T;
      continue;
    }
    const same = table().update({ data }).eq('org_id', org).eq('id', id);
    const { data: done, error } = await (rev == null ? same.is('data->>rev', null) : same.eq('data->>rev', String(rev))).select('id');
    if (error) throw new Error(error.message);
    if (done?.length) return data as unknown as T;
  }
  throw new Error('No se pudo guardar: hay muchos cambios al mismo tiempo. Inténtalo de nuevo.');
}

// Supabase returns at most 1000 rows per request, whatever .limit() says: anything that adds up orders or messages
// reads page by page. The query needs a fixed order (created_at, then id) so no row is skipped between pages.
const ROWS_PAGE = 1000;
export async function allRows<T>(query: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>, max = 100_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += ROWS_PAGE) {
    const { data, error } = await query(from, from + ROWS_PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data || []) as T[]));
    if (!data || data.length < ROWS_PAGE) break;
  }
  return out;
}

// ---------- images ----------

// Uploads every base64 image inside the landing to Storage and swaps it for its public URL.
// Files are named by content hash, so the same image is never uploaded twice.
// Uploads one image (data URL) to the public bucket under a folder; returns its URL.
export async function uploadPublicImage(folder: string, dataUrl: string): Promise<string> {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i.exec(dataUrl || '');
  if (!m) throw Object.assign(new Error('La imagen debe ser JPG, PNG o WEBP.'), { userFacing: true });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) throw Object.assign(new Error('La imagen pesa más de 3 MB.'), { userFacing: true });
  const ext = m[1].split('/')[1].replace('jpeg', 'jpg');
  const path = `${folder}/${createHash('sha1').update(buf).digest('hex').slice(0, 20)}.${ext}`;
  const { error } = await rawDb().storage.from(BUCKET).upload(path, buf, { contentType: m[1], upsert: false, cacheControl: '31536000' });
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`No se pudo subir la imagen: ${error.message}`);
  return rawDb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// A one-time link the browser uploads a file to directly (big videos never pass through our server).
export async function signedUpload(path: string): Promise<{ uploadUrl: string; path: string }> {
  const { data, error } = await rawDb().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new Error(`No se pudo preparar la subida: ${error?.message || 'sin respuesta'}`);
  return { uploadUrl: data.signedUrl, path: data.path || path };
}
export const publicFileUrl = (path: string) => rawDb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
export async function downloadFile(path: string): Promise<Buffer> {
  const { data, error } = await rawDb().storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`No se pudo leer el archivo: ${error?.message || 'sin respuesta'}`);
  return Buffer.from(await data.arrayBuffer());
}

// Uploads any file (e.g. a product's voice note) to the public bucket; returns its URL.
export async function uploadPublicFile(folder: string, data: Buffer, contentType: string, ext: string): Promise<string> {
  const path = `${folder}/${createHash('sha1').update(data).digest('hex').slice(0, 20)}.${ext}`;
  const { error } = await rawDb().storage.from(BUCKET).upload(path, data, { contentType, upsert: false, cacheControl: '31536000' });
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`No se pudo subir el archivo: ${error.message}`);
  return rawDb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

async function uploadInlineImages(landing: LandingPageConfig): Promise<{ landing: LandingPageConfig; replaced: Record<string, string> }> {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === 'string') {
      if (v.startsWith('data:image/')) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(landing);
  if (!found.size) return { landing, replaced: {} };

  const replaced: Record<string, string> = {};
  for (const dataUrl of Array.from(found)) {
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl);
    if (!m) continue;
    const buf = Buffer.from(m[2], 'base64');
    const ext = m[1].split('/')[1].replace('jpeg', 'jpg').replace('+xml', '');
    const path = `${landing.id}/${createHash('sha1').update(buf).digest('hex').slice(0, 20)}.${ext}`;
    const { error } = await rawDb().storage.from(BUCKET).upload(path, buf, { contentType: m[1], upsert: false, cacheControl: '31536000' });
    if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`No se pudo subir una imagen: ${error.message}`);
    replaced[dataUrl] = rawDb().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  const swap = (v: any): any => {
    if (typeof v === 'string') return replaced[v] || v;
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return { landing: swap(landing), replaced };
}

// ---------- landings ----------

// Only values that are safe inside a PostgREST filter.
const safeKey = (v: string) => (/^[\w-]{1,120}$/.test(v || '') ? v : '__invalid__');

export async function upsertLanding(input: LandingPageConfig) {
  const uploaded = await uploadInlineImages(input);
  const replaced = uploaded.replaced;
  const d = await (await db());
  // The id and the link (slug) are unique across all accounts: never touch another account's landing.
  const { data: taken } = await rawDb().from('landings').select('id, slug, org_id').or(`id.eq.${safeKey(input.id)},slug.eq.${safeKey(input.slug)}`);
  for (const t of taken || []) {
    if (t.org_id !== d.orgId) {
      if (t.slug === input.slug) throw new Error('Ese enlace de landing ya está en uso. Cambia el enlace (slug) por otro.');
      throw new Error('No se pudo guardar la landing. Vuelve a cargar la página e inténtalo de nuevo.');
    }
  }
  // Visits are counted on the server; never let a save from the editor lower them.
  const { data: existing } = await d.from('landings').select('slug, data').eq('id', input.id).maybeSingle();
  const storedViews = (existing?.data as LandingPageConfig | undefined)?.viewsCount || 0;
  const stored = (existing?.data as LandingPageConfig | undefined)?.vslStats || {};
  const sent = uploaded.landing.vslStats || {};
  const vslStats = { views: Math.max(stored.views || 0, sent.views || 0), shown: Math.max(stored.shown || 0, sent.shown || 0), clicks: Math.max(stored.clicks || 0, sent.clicks || 0) };
  const landing = { ...uploaded.landing, viewsCount: Math.max(storedViews, uploaded.landing.viewsCount || 0), vslStats };
  const row = { slug: landing.slug, data: landing, published: landing.isPublished !== false, updated_at: new Date().toISOString() };
  if (!existing) await assertCanAddLanding(d.orgId);
  const { error } = existing ? await d.from('landings').update(row).eq('id', landing.id) : await d.from('landings').insert({ id: landing.id, ...row });
  if (error) throw new Error(/landings_slug_key|duplicate key/.test(error.message) ? 'Ese enlace de landing ya está en uso. Cambia el enlace (slug) por otro.' : error.message);
  forgetLanding(landing.id, landing.slug, existing?.slug as string | undefined);
  return { landing, replaced };
}

// Just what the pixels page needs of each landing.
export async function listLandingRefs(): Promise<{ id: string; name: string; slug: string; published: boolean; metaPixelId?: string; tiktokPixelId?: string }[]> {
  const { data, error } = await (await db())
    .from('landings')
    .select('id, slug, published, name:data->>productName, meta:data->>metaPixelId, tiktok:data->>tiktokPixelId')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((r: any) => ({ id: r.id, name: r.name || r.slug, slug: r.slug, published: Boolean(r.published), metaPixelId: r.meta || undefined, tiktokPixelId: r.tiktok || undefined }));
}

export async function listLandings(): Promise<LandingPageConfig[]> {
  const { data, error } = await (await db()).from('landings').select('data').order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  const landings = (data || []).map((r) => r.data as LandingPageConfig);
  // Orders are counted from the orders table (the number stored in the landing JSON is never updated by the server).
  const [counts, visits] = await Promise.all([countOrdersByLanding(landings.map((l) => l.id)), landingVisits().catch(() => ({}) as Awaited<ReturnType<typeof landingVisits>>)]);
  return landings.map((l) => ({ ...withVisits(l, visits[l.id]), ordersCount: counts[l.id] ?? l.ordersCount ?? 0 }));
}

// Number of orders per landing (one small count query each, run in parallel).
async function countOrdersByLanding(ids: string[]): Promise<Record<string, number>> {
  const entries = await Promise.all(
    ids.map(async (id) => {
      const { count, error } = await (await db()).from('orders').select('id', { count: 'exact', head: true }).eq('landing_id', id);
      return [id, error ? undefined : count ?? 0] as const;
    }),
  );
  const out: Record<string, number> = {};
  for (const [id, n] of entries) if (n !== undefined) out[id] = n;
  return out;
}

// A published landing by its link or id, from any account (public pages). orgId says whose it is.
export async function getPublicLandingWithOrg(slugOrId: string): Promise<{ landing: LandingPageConfig; orgId: string } | null> {
  // Only slug-like values reach the filter (prevents filter injection).
  if (!/^[a-z0-9-]{1,120}$/i.test(slugOrId)) return null;
  const { data, error } = await rawDb()
    .from('landings')
    .select('data, org_id')
    .or(`slug.eq.${slugOrId},id.eq.${slugOrId}`)
    .eq('published', true)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  // A store whose plan ended more than a few days ago stops selling.
  const a = await access(data.org_id as string);
  if (a.landingsOff || a.noSales) return null;
  return { landing: data.data as LandingPageConfig, orgId: data.org_id as string };
}

export async function getPublicLanding(slugOrId: string): Promise<LandingPageConfig | null> {
  return (await getPublicLandingWithOrg(slugOrId))?.landing || null;
}

// One landing of the current store (for the Conversions API after an order changes status).
export async function getLandingById(id: string): Promise<LandingPageConfig | null> {
  const { data } = await (await db()).from('landings').select('data').eq('id', safeKey(id)).maybeSingle();
  return (data?.data as LandingPageConfig) || null;
}

export async function deleteLanding(id: string) {
  const { data: gone, error } = await (await (await db())).from('landings').delete().eq('id', id).select('id, slug');
  if (error) throw new Error(error.message);
  if (!gone?.length) return; // not this account's landing: leave its images alone
  forgetLanding(id, gone[0].slug as string);
  await forgetVisits(id).catch(() => {});
  const { data: files } = await rawDb().storage.from(BUCKET).list(id, { limit: 1000 });
  if (files?.length) await rawDb().storage.from(BUCKET).remove(files.map((f) => `${id}/${f.name}`));
}

// ---------- orders ----------

// A number the store hasn't used: five digits, or more once those run out (a store with 1.000 orders a day repeated them,
// and a customer's "confirmo mi pedido LP-12345" could reach somebody else's order).
export async function newOrderNumber(prefix: 'LP' | 'CA'): Promise<string> {
  const pick = (digits: number) => `${prefix}-${Math.floor((1 + Math.random() * 9) * 10 ** (digits - 1))}`;
  const options = [5, 5, 5, 6, 6, 7, 7, 8].map(pick);
  const { data, error } = await (await db()).from('orders').select('order_number').in('order_number', options);
  if (error) throw new Error(error.message);
  const used = new Set((data || []).map((r) => r.order_number as string));
  return options.find((n) => !used.has(n)) || options[options.length - 1];
}

export async function createOrder(order: OrderItem) {
  const { error } = await (await db()).from('orders').insert({
    id: order.id,
    order_number: order.orderNumber,
    landing_id: order.landingPageId && !order.landingPageId.startsWith('prd-') ? order.landingPageId : null, // WhatsApp products have no landing row
    data: { ...order, ...stockLog(undefined, null, order.status, order.createdAt) },
    status: order.status,
    created_at: order.createdAt,
  });
  if (error) throw new Error(error.message);
  const flows = await import('@/lib/server/flows');
  await flows.emitFlowEvent({ type: 'order_created', order });
  // Born confirmed (the assistant, a manual order): the "changes to Confirmado" automations run too.
  if (order.status === 'confirmed_by_voice') await flows.emitFlowEvent({ type: 'order_status', order, from: 'new' });
  await (await import('@/lib/server/dropi-orders')).autoSendToDropi(order);
  await (await import('@/lib/server/hoko-orders')).autoSendToHoko(order);
  await (await import('@/lib/server/pregona-orders')).autoPregona(order);
  // "💰 ¡Nuevo pedido!" on the team's phones (never throws, waits at most 4 s).
  await (await import('@/lib/server/push')).pushNewOrder(order as any).catch(() => 0);
  return order;
}

// One page of orders for the panel, newest first, and how many there are in all.
export async function ordersPage(offset: number, limit: number): Promise<{ orders: OrderItem[]; total: number }> {
  const { data, error, count } = await (await db())
    .from('orders')
    .select('data, status', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1);
  // Asking past the end (orders were deleted meanwhile) is an empty page, not a failure.
  if (error) {
    if (offset > 0 && (error as { code?: string }).code === 'PGRST103') return { orders: [], total: 0 };
    throw new Error(error.message);
  }
  return { orders: (data || []).map((r) => ({ ...(r.data as OrderItem), status: r.status as OrderItem['status'] })), total: count ?? (data || []).length };
}

// Merges extra fields into an order's JSON (e.g. the Conversions API result).
export async function patchOrderData(id: string, patch: Record<string, unknown>) {
  const { data: row } = await (await db()).from('orders').select('data').eq('id', id).maybeSingle();
  if (!row) return;
  await (await db()).from('orders').update({ data: { ...(row.data as object), ...patch } }).eq('id', id);
}

export async function listOrders(limit = 500): Promise<OrderItem[]> {
  const { data, error } = await (await db()).from('orders').select('data, status').order('created_at', { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return (data || []).map((r) => ({ ...(r.data as OrderItem), status: r.status as OrderItem['status'] }));
}

// by: the person who changed it in the panel. Whoever confirms the order is kept for Asesores.
export async function updateOrderStatus(id: string, status: OrderItem['status'], by?: { uid: string; name: string }) {
  const { data: row, error: readErr } = await (await db()).from('orders').select('data').eq('id', id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!row) return;
  const from = (row.data as OrderItem).status;
  const now = new Date().toISOString();
  const closes = isConfirmedStatus(status) && !isConfirmedStatus(from);
  const data: OrderItem = {
    ...(row.data as OrderItem),
    status,
    ...(status === 'confirmed_by_voice' ? { confirmedAt: now } : {}),
    ...(status === 'admitted' ? { admittedAt: now } : {}),
    ...stockLog((row.data as OrderItem).stock, from, status, now),
    ...(closes ? { confirmedBy: by ? { ...by, at: now } : undefined } : {}),
  };
  const { error } = await (await db()).from('orders').update({ status, data }).eq('id', id);
  if (error) throw new Error(error.message);
  // A confirmed/delivered order is a real sale: tell Meta (never blocks the status change).
  await (await import('@/lib/server/conversions')).reportSale(data).catch((e) => console.error('Conversions API', e));
  await (await import('@/lib/server/flows')).emitFlowEvent({ type: 'order_status', order: data, from });
  await (await import('@/lib/server/dropi-orders')).autoSendToDropi(data, from);
  await (await import('@/lib/server/hoko-orders')).autoSendToHoko(data, from);
  await (await import('@/lib/server/pregona-orders')).autoPregona(data, from);
}

// Corrects the delivery address. The first address is kept as previousAddress.
export async function updateOrderAddress(id: string, fields: { address: string; city: string; department: string }) {
  const { data: row, error: readErr } = await (await db()).from('orders').select('data').eq('id', id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!row) return null;
  const cur = row.data as OrderItem;
  const changed = cur.address !== fields.address || cur.city !== fields.city || cur.department !== fields.department;
  const prev = [cur.address, cur.city, cur.department].filter(Boolean).join(', ');
  const data = { ...cur, ...fields, ...(changed && !cur.previousAddress ? { previousAddress: prev } : {}) };
  const { error } = await (await db()).from('orders').update({ data }).eq('id', id);
  if (error) throw new Error(error.message);
  return data;
}

// Customer data corrected by the team (name, phone, address). A new phone clears the last template result,
// so the confirmation can go out again to the right number.
export async function updateOrderCustomer(id: string, fields: { customerName: string; phone: string; address: string; city: string; department: string }) {
  const { data: row, error: readErr } = await (await db()).from('orders').select('data').eq('id', id).maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!row) return null;
  const cur = row.data as OrderItem;
  const digits = (v: string) => (v || '').replace(/\D/g, '');
  const phoneChanged = digits(cur.phone) !== digits(fields.phone);
  const addrChanged = cur.address !== fields.address || cur.city !== fields.city || cur.department !== fields.department;
  const prevAddr = [cur.address, cur.city, cur.department].filter(Boolean).join(', ');
  const data: OrderItem = {
    ...cur,
    ...fields,
    ...(addrChanged && !cur.previousAddress ? { previousAddress: prevAddr } : {}),
    ...(phoneChanged ? { previousPhone: cur.phone, whatsapp: undefined } : {}),
  };
  const { error } = await (await db()).from('orders').update({ data }).eq('id', id);
  if (error) throw new Error(error.message);
  return { order: data, phoneChanged };
}

// "Editar pedido" (team): customer data, notes, product, units and total. Returns null when the order isn't there.
export interface OrderEdit {
  customerName: string;
  phone: string;
  department: string;
  city: string;
  address: string;
  notes: string;
  document?: string; // cédula ('' clears it)
  product?: { id: string; name: string; offerName: string } | null; // another product (landing or WhatsApp product)
  units: number;
  totalAmount: number;
}
export async function editOrder(id: string, e: OrderEdit) {
  const r = await updateOrderCustomer(id, { customerName: e.customerName, phone: e.phone, address: e.address, city: e.city, department: e.department });
  if (!r) return null;
  const cur = r.order;
  const productChanged = Boolean(e.product && e.product.id !== cur.landingPageId);
  const unitsChanged = e.units !== cur.units;
  const data: OrderItem = {
    ...cur,
    notes: e.notes || undefined,
    ...(e.document !== undefined ? { document: e.document || undefined } : {}),
    units: e.units,
    totalAmount: e.totalAmount,
    ...(e.product && (productChanged || unitsChanged) ? { comboName: e.product.offerName } : !e.product && unitsChanged ? { comboName: `${e.units} ${e.units === 1 ? 'unidad' : 'unidades'}` } : {}),
    // A new product replaces the Shopify lines (the order is now that product).
    ...(productChanged && e.product ? { landingPageId: e.product.id, productName: e.product.name, shopifyItems: undefined } : {}),
    editedAt: new Date().toISOString(),
    ...(unitsChanged || productChanged || e.totalAmount !== cur.totalAmount ? { askedChange: null } : {}), // what they asked for in the chat is done
  };
  const { error } = await (await db()).from('orders').update({ data }).eq('id', id);
  if (error) throw new Error(error.message);
  return { order: data, phoneChanged: r.phoneChanged };
}

// Deletes orders for good. WhatsApp conversations keep their messages; their order link is cleared.
export async function deleteOrders(ids: string[]): Promise<number> {
  const { data, error } = await (await db()).from('orders').delete().in('id', ids).select('id');
  if (error) throw new Error(error.message);
  return data?.length || 0;
}

// ---------- settings ----------

export async function getSettings<T>(): Promise<T | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', 'default').maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as T) || null;
}

export async function saveSettings(settings: unknown) {
  const { error } = await (await db()).from('settings').upsert({ id: 'default', data: settings });
  if (error) throw new Error(error.message);
}
