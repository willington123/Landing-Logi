// Shopify abandoned carts → WhatsApp. The store adds a webhook in Shopify (Configuración → Notificaciones →
// Webhooks: "Creación de pago" / "Actualización de pago", "Creación de pedido preliminar" for contraentrega forms like
// Releasit, and "Creación de pedido") pointing to
// /api/shopify/webhook/<org>. Each checkout with a phone is kept here; if it isn't paid after the store's delay,
// Konnexa sends the "recuperar_carrito" template with Confirmar pedido / No, gracias. "Confirmar pedido" creates the
// order in Konnexa (contraentrega), like any other.
import { createHmac, timingSafeEqual } from 'crypto';
import { changeSetting, db, createOrder, cloudEnabled, newOrderNumber, settingRow as read } from '@/lib/server/db';
import { recordOutbound, linkConversationOrder } from '@/lib/server/wa-store';
import { ordersOfPhone } from '@/lib/server/orders-by-phone';
import { listTemplates, sendText, whatsappEnabled, sendCartTemplate } from '@/lib/server/whatsapp';
import { CART_PRESET } from '@/lib/wa-templates';
import { normalizePhone } from '@/lib/phone';
import { eachUntil } from '@/lib/server/parallel';
import { localPhoneDigits } from '@/lib/order-form';
import type { OrderItem } from '@/lib/types';

export interface ShopifySettings {
  enabled: boolean;
  secret: string; // Shopify's webhook signing key (Notificaciones → Webhooks)
  delayMinutes: number; // wait before writing (the customer may still be buying)
  // Orders: each new Shopify order ("Creación de pedido") becomes an order in Konnexa (lib/server/shopify-orders.ts).
  importOrders?: boolean;
  onlyCod?: boolean; // skip orders already paid online (default true)
  confirmOrders?: boolean; // send a WhatsApp confirmation template to each one
  confirmTemplate?: { name: string; lang: string } | null; // null = the store's confirmation template
}
export const DEFAULT_SHOPIFY: ShopifySettings = { enabled: false, secret: '', delayMinutes: 2, importOrders: false, onlyCod: true, confirmOrders: true, confirmTemplate: null };
// Minutes to wait before writing.
export const CART_DELAYS = [2, 5, 10, 15, 30, 60, 120, 240, 720];

export type CartStatus = 'waiting' | 'sent' | 'recovered' | 'declined' | 'purchased' | 'skipped' | 'failed';
export interface ShopifyCart {
  token: string;
  name: string;
  phone: string; // E.164 digits (WhatsApp)
  email?: string;
  items: { title: string; qty: number; price: number }[];
  total: number;
  currency: string;
  address: string;
  city: string;
  department: string;
  url?: string; // Shopify's link to finish the checkout
  createdAt: string;
  updatedAt: string;
  status: CartStatus;
  note?: string; // why it was skipped / the send error
  sentAt?: string;
  orderId?: string;
  orderNumber?: string;
}

const SETTINGS = 'shopify';
const CARTS = 'shopify_carts';
const KEEP_DAYS = 15;
const MAX_AGE_TO_WRITE_H = 48; // older carts aren't written to (too late, and outside what the customer expects)

async function write(id: string, data: unknown) {
  const { error } = await (await db()).from('settings').upsert({ id, data });
  if (error) throw new Error(error.message);
}

export async function getShopifySettings(): Promise<ShopifySettings> {
  const s = (await read<Partial<ShopifySettings>>(SETTINGS)) || {};
  const delay = Number(s.delayMinutes);
  return { ...DEFAULT_SHOPIFY, ...s, delayMinutes: CART_DELAYS.includes(delay) ? delay : DEFAULT_SHOPIFY.delayMinutes };
}
export const saveShopifySettings = (s: ShopifySettings) => write(SETTINGS, s);

// Each cart has its own row, "cart:<token>". They used to be one list per store with the latest 400: a store with
// thousands of checkouts a day lost the older ones within hours, and a customer answering later got "no disponible".
const row = (token: string) => `cart:${token}`;
const okToken = (token: string) => Boolean(token) && token.length <= 120;

const checked = new Map<string, number>(); // store → when this server last saw there was no old list
async function moveOldList() {
  const d = await db();
  if (Date.now() - (checked.get(d.orgId) || 0) < 5 * 60_000) return;
  const old = await read<{ items?: Record<string, ShopifyCart> }>(CARTS);
  if (old) {
    const list = Object.values(old.items || {}).filter((c) => okToken(c?.token));
    // A cart that already has its row keeps it: that one is newer.
    if (list.length) {
      const { error } = await d.from('settings').upsert(list.map((c) => ({ id: row(c.token), data: c })), { onConflict: 'org_id,id', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }
    const { error } = await d.from('settings').delete().eq('id', CARTS);
    if (error) throw new Error(error.message);
  }
  checked.set(d.orgId, Date.now());
}

async function findCarts(filter: (q: any) => any): Promise<ShopifyCart[]> {
  await moveOldList();
  const { data, error } = await filter((await db()).from('settings').select('data').like('id', 'cart:%'));
  if (error) throw new Error(error.message);
  return (data || []).map((r: any) => r.data as ShopifyCart);
}
// The latest ones, for the panel.
export const latestCarts = (limit = 300) => findCarts((q) => q.order('data->>updatedAt', { ascending: false }).limit(limit));
export async function cartsOfPhones(phones: string[]): Promise<ShopifyCart[]> {
  const list = Array.from(new Set(phones.filter(Boolean)));
  const parts = Array.from({ length: Math.ceil(list.length / 200) }, (_, i) => list.slice(i * 200, i * 200 + 200));
  return (await Promise.all(parts.map((p) => findCarts((q) => q.in('data->>phone', p))))).flat();
}
async function oneCart(token: string): Promise<ShopifyCart | null> {
  await moveOldList();
  return okToken(token) ? read<ShopifyCart>(row(token)) : null;
}
// fn gets the cart as it is now and returns what it must be (undefined = leave it). It may run again with a newer one
// (Shopify sends several notices at once), so it only calculates. True when it was changed.
async function changeCart(token: string, fn: (cur: ShopifyCart | null) => ShopifyCart | undefined): Promise<boolean> {
  await moveOldList();
  let changed = false;
  await changeSetting<ShopifyCart>(row(token), (cur) => {
    const next = fn(cur);
    changed = next !== undefined;
    return next;
  });
  return changed;
}
const patchCart = (token: string, patch: Partial<ShopifyCart>) => changeCart(token, (cur) => (cur ? { ...cur, ...patch } : undefined));

export async function dropOldCarts() {
  await (await db()).from('settings').delete().like('id', 'cart:%').lt('data->>updatedAt', new Date(Date.now() - KEEP_DAYS * 86400000).toISOString());
}

// ---------- webhook ----------

// Shopify signs the raw body with the key shown under Notificaciones → Webhooks (base64 HMAC-SHA256).
export function validShopifySignature(raw: string, header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const want = createHmac('sha256', secret).update(raw, 'utf8').digest();
  const got = Buffer.from(header, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}

const clean = (v: unknown, max = 160) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v: unknown) => Math.round(Number(v) || 0);

export function phoneOf(c: any): string {
  const raw = c?.phone || c?.shipping_address?.phone || c?.billing_address?.phone || c?.customer?.phone || c?.sms_marketing_phone || '';
  const country = /mex/i.test(c?.shipping_address?.country || '') ? 'México' : 'Colombia';
  const d = normalizePhone(String(raw), country);
  return d.length >= 10 ? d : '';
}


// Cities that forms leave as placeholders ("Toca Para Seleccionar", "-", "S", "Ciudad").
export function cleanCity(v: unknown): string {
  const c = clean(v, 80);
  if (/^(toca para seleccionar|selecciona.*|ciudad|municipio|-+|\.+|.)$/i.test(c)) return '';
  // "VILLAVICENCIO" → "Villavicencio" (all caps only; "Bogotá D.C." stays).
  return c === c.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(c) ? c.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()) : c;
}

// Releasit (contraentrega form) saves an abandoned form as a draft order tagged "abandoned_checkout_releasit_cod_form",
// with the form's answers in note_attributes. As the checkout shape cartFromCheckout reads, or null if it isn't one.
export function draftAsCheckout(d: any): any | null {
  const attrs: Record<string, string> = {};
  for (const a of Array.isArray(d?.note_attributes) ? d.note_attributes : []) attrs[String(a?.name || '').toLowerCase()] = String(a?.value ?? '');
  // A form's abandoned order: Releasit's tag (it may only arrive in a later update), or the form's own answers
  // ("Recovery URL", "Número celular"). A draft the store makes by hand has none of these.
  const fromForm = /abandon|releasit|cod.?form/i.test(String(d?.tags || '')) || 'recovery url' in attrs || 'número celular' in attrs || 'numero celular' in attrs;
  if (!fromForm) return null;
  const ship = d?.shipping_address || d?.billing_address || {};
  const fullName = attrs['nombre completo'] || ship.name || '';
  return {
    token: `draft-${d?.id}`,
    created_at: d?.created_at,
    completed_at: d?.completed_at || (d?.status === 'completed' ? d?.updated_at || new Date().toISOString() : null),
    phone: ship.phone || attrs['número celular'] || attrs['numero celular'] || attrs['celular'] || d?.customer?.phone || '',
    email: d?.email,
    customer: d?.customer,
    shipping_address: {
      ...ship,
      first_name: ship.first_name || fullName,
      last_name: ship.first_name ? ship.last_name : '',
      city: ship.city || attrs['ciudad'],
      province: ship.province || attrs['departamento'],
      address1: ship.address1 || attrs['dirección'] || attrs['direccion'],
    },
    line_items: d?.line_items,
    total_price: d?.total_price,
    currency: d?.currency,
    abandoned_checkout_url: attrs['recovery url'] || '',
  };
}

// A Shopify checkout (webhook or Admin API) as a cart, or null without a phone or products.
function cartFromCheckout(body: any, prev: ShopifyCart | undefined, now: string): ShopifyCart | null {
  const token = clean(body?.token || body?.cart_token || body?.id, 80);
  const phone = phoneOf(body);
  if (!token || !phone) return null;
  const ship = body?.shipping_address || body?.billing_address || {};
  const name = clean([ship.first_name || body?.customer?.first_name, ship.last_name || body?.customer?.last_name].filter(Boolean).join(' '), 120)
    .replace(/(^|\s)['-]+(?=\s|$)/g, ' ') // forms fill the last name with "-"
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(^|\s)\S/g, (m) => m.toUpperCase());
  const items = (Array.isArray(body?.line_items) ? body.line_items : [])
    .slice(0, 10)
    .map((li: any) => ({ title: clean([li.title, li.variant_title].filter(Boolean).join(' - '), 120), qty: Math.max(1, Number(li.quantity) || 1), price: money(li.price) }))
    .filter((li: { title: string }) => li.title);
  if (!items.length) return null;
  return {
    ...(prev || { createdAt: clean(body?.created_at, 40) || now, status: 'waiting' as CartStatus }),
    token,
    name,
    phone,
    email: clean(body?.email, 120) || undefined,
    items,
    total: money(body?.total_price) || items.reduce((s: number, i: { qty: number; price: number }) => s + i.qty * i.price, 0),
    currency: clean(body?.presentment_currency || body?.currency, 5) || 'COP',
    address: clean([ship.address1, ship.address2].filter(Boolean).join(', ')),
    city: cleanCity(ship.city),
    department: clean(ship.province, 80),
    url: clean(body?.abandoned_checkout_url, 500) || undefined,
    updatedAt: now,
  };
}

// checkouts/create and checkouts/update: keep the cart (or mark it paid); orders/create: the customer bought.
export async function handleShopifyEvent(topic: string, body: any): Promise<{ kept: boolean; why: string }> {
  const now = new Date().toISOString();
  const bought = (c: ShopifyCart | null) => (c ? { ...c, status: (c.status === 'sent' ? 'recovered' : 'purchased') as CartStatus, note: 'Compró en Shopify.', updatedAt: now } : undefined);
  if (/^orders\//.test(topic)) {
    const token = body?.checkout_token || body?.cart_token;
    const phone = phoneOf(body);
    const own = token ? await oneCart(String(token)) : null;
    const others = phone ? await cartsOfPhones([phone]) : [];
    for (const c of [...(own ? [own] : []), ...others.filter((x) => x.token !== own?.token && ['waiting', 'sent'].includes(x.status))]) await changeCart(c.token, bought);
    // Bring the order to Konnexa (and confirm it by WhatsApp) when the store turned it on.
    if (/^orders\/create/.test(topic)) {
      const r = await (await import('@/lib/server/shopify-orders')).importShopifyOrder(body);
      if (r) return r;
    }
    return { kept: false, why: 'Pedido: si tenía carrito pendiente, quedó como comprado.' };
  }
  // Releasit's abandoned forms arrive as draft orders.
  if (/^draft_orders\//.test(topic)) {
    const asCheckout = draftAsCheckout(body);
    if (!asCheckout) return { kept: false, why: 'Borrador hecho a mano (no es de un formulario): se ignora.' };
    body = asCheckout;
  } else if (!/^checkouts\//.test(topic)) return { kept: false, why: `Aviso «${topic}» que Konnexa no usa.` };
  const token = clean(body?.token || body?.cart_token || body?.id, 80);
  if (!token) return { kept: false, why: 'Sin identificador.' };
  if (body?.completed_at) {
    await changeCart(token, bought);
    return { kept: false, why: 'Ya terminó la compra.' };
  }
  const cart = cartFromCheckout(body, undefined, now);
  if (!cart) return { kept: false, why: phoneOf(body) ? 'Sin productos.' : 'Sin celular.' }; // nobody / nothing to write about
  await changeCart(token, (prev) => cartFromCheckout(body, prev || undefined, now)!);
  // One message per customer: an older cart of the same phone still waiting is replaced by this one.
  const older = (c: ShopifyCart) => c.status === 'waiting' && (c.updatedAt < now || (c.updatedAt === now && c.token < token));
  for (const c of await cartsOfPhones([cart.phone]))
    if (c.token !== token && older(c)) await changeCart(c.token, (cur) => (cur && older(cur) ? { ...cur, status: 'skipped', note: 'Tiene un carrito más reciente.' } : undefined));
  return { kept: true, why: `Carrito guardado (${cart.name || `+${cart.phone}`}).` };
}

// ---------- what Shopify sent (to check the setup) ----------

export interface Delivery {
  at: string;
  topic: string;
  ref: string; // #D25, the checkout token…
  result: string;
  ok: boolean;
}
export async function getDeliveries(): Promise<Delivery[]> {
  return (await read<{ items?: Delivery[] }>('shopify_log'))?.items || [];
}
export async function logDelivery(d: Omit<Delivery, 'at'>) {
  const items = [{ ...d, at: new Date().toISOString() }, ...(await getDeliveries())].slice(0, 30);
  await write('shopify_log', { items });
}

// ---------- sending ----------

const firstName = (n: string) => ((n || '').trim().split(/\s+/)[0] || 'hola').toLowerCase().replace(/^./, (x) => x.toUpperCase());
const productText = (c: ShopifyCart) => c.items.map((i) => (i.qty > 1 ? `${i.qty} x ${i.title}` : i.title)).join(', ').slice(0, 200);
const totalText = (c: ShopifyCart) => `$${c.total.toLocaleString('es-CO')}${c.currency && c.currency !== 'COP' ? ` ${c.currency}` : ''}`;
export const cartVars = (c: ShopifyCart): string[] => [firstName(c.name), productText(c), totalText(c), c.city || 'tu ciudad'];

async function cartTemplate(): Promise<{ status: string; lang: string } | null> {
  const list = await listTemplates().catch(() => []);
  const t = list.find((x) => x.name === CART_PRESET.name && x.status === 'APPROVED') || list.find((x) => x.name === CART_PRESET.name);
  return t ? { status: t.status, lang: t.language || 'es' } : null;
}

// Did this customer already order in Konnexa lately (e.g. with the contraentrega form)? Then don't write.
async function orderedLately(phone: string, since: number): Promise<boolean> {
  return (await ordersOfPhone(phone, { since: new Date(since).toISOString(), limit: 1 })).length > 0;
}

export async function sendCart(c: ShopifyCart): Promise<{ ok: boolean; error?: string }> {
  if (!(await whatsappEnabled())) return { ok: false, error: 'WhatsApp no está conectado.' };
  const tpl = await cartTemplate();
  if (!tpl) return { ok: false, error: 'Crea la plantilla «Recuperar carrito» en Plantillas.' };
  if (tpl.status !== 'APPROVED') return { ok: false, error: `La plantilla «${CART_PRESET.name}» aún no está aprobada por Meta (${tpl.status}).` };
  const vars = cartVars(c);
  const result = await sendCartTemplate(c.phone, tpl, vars, c.token);
  const text = CART_PRESET.body.replace(/\{\{(\d)\}\}/g, (_, i) => vars[Number(i) - 1] || '');
  await recordOutbound({ phone: c.phone, name: c.name, type: 'template', body: text, result, auto: true });
  return result.ok ? { ok: true } : { ok: false, error: result.error || 'error de WhatsApp' };
}

const BATCH = 200;
const AT_ONCE = 6;

// Marks the cart as sent before writing, so two runs (a webhook's timer and the scheduled task) never write twice.
async function sendOnce(c: ShopifyCart, from: CartStatus[]): Promise<{ ok: boolean; error?: string } | null> {
  const mine = await changeCart(c.token, (cur) => (cur && from.includes(cur.status) && cur.updatedAt === c.updatedAt ? { ...cur, status: 'sent', sentAt: new Date().toISOString(), note: undefined } : undefined));
  if (!mine) return null;
  const r = await sendCart(c).catch((e: any) => ({ ok: false as const, error: String(e?.message || e) }));
  // Nothing went out: it goes back, unless the customer bought meanwhile.
  if (!r.ok) await changeCart(c.token, (cur) => (cur?.status === 'sent' ? { ...cur, status: 'failed', sentAt: c.sentAt, note: r.error } : undefined));
  return r;
}

// Scheduled: carts that waited the store's delay and weren't paid.
export async function processCarts(now = new Date(), deadline = Date.now() + 40_000): Promise<{ sent: number; skipped: number; failed: number } | null> {
  if (!cloudEnabled()) return null;
  const s = await getShopifySettings();
  if (!s.enabled) return null;
  const out = { sent: 0, skipped: 0, failed: 0 };
  const skip = async (c: ShopifyCart, note: string) => {
    if (await changeCart(c.token, (cur) => (cur?.status === 'waiting' && cur.updatedAt === c.updatedAt ? { ...cur, status: 'skipped', note } : undefined))) out.skipped++;
  };
  const one = async (c: ShopifyCart) => {
    if (now.getTime() - Date.parse(c.updatedAt) > MAX_AGE_TO_WRITE_H * 3600000) return skip(c, 'Pasaron más de 48 horas.');
    if (await orderedLately(c.phone, Date.parse(c.createdAt) - 3600000).catch(() => false)) return skip(c, 'Ya tiene un pedido en Konnexa.');
    if ((await cartsOfPhones([c.phone])).some((o) => o.token !== c.token && o.sentAt && now.getTime() - Date.parse(o.sentAt) < 3 * 86400000)) return skip(c, 'Ya se le escribió por otro carrito hace poco.');
    const r = await sendOnce(c, ['waiting']);
    if (r) r.ok ? out.sent++ : out.failed++;
  };
  while (Date.now() < deadline) {
    const due = await findCarts((q) =>
      q
        .eq('data->>status', 'waiting')
        .lte('data->>updatedAt', new Date(now.getTime() - s.delayMinutes * 60000).toISOString())
        .order('data->>updatedAt')
        .limit(BATCH),
    );
    await eachUntil(due, AT_ONCE, deadline, one);
    if (due.length < BATCH) break;
  }
  return out;
}

// ---------- the customer's answer ----------

// "Confirmar pedido" / "No, gracias" on the cart template (payload cart_confirm:<token> / cart_cancel:<token>).
export async function cartButton(phone: string, action: 'confirm' | 'cancel', token: string): Promise<string> {
  const c = await oneCart(token);
  if (!c || c.phone !== phone) return 'Este carrito ya no está disponible. Si quieres hacer un pedido, escríbenos por aquí.';
  if (c.status === 'recovered' || c.orderId) return `Tu pedido ya quedó registrado${c.orderNumber ? ` (${c.orderNumber})` : ''} ✅ Si necesitas cambiar algo, escríbenos por aquí.`;
  if (action === 'cancel') {
    await patchCart(token, { status: 'declined', note: 'El cliente respondió que no.' });
    return 'Entendido, gracias por avisarnos 🙏 Si más adelante lo quieres, escríbenos por aquí.';
  }
  const now = new Date().toISOString();
  const complete = c.address.length >= 6 && /\d/.test(c.address) && c.city.length >= 2;
  const units = c.items.reduce((s, i) => s + i.qty, 0);
  const order: OrderItem = {
    id: `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    orderNumber: await newOrderNumber('CA'), // CA = carrito abandonado (SH- = pedido de Shopify)
    landingPageId: '',
    productName: c.items.map((i) => i.title).join(' + ').slice(0, 160),
    comboName: c.items.map((i) => `${i.qty} x ${i.title}`).join(', ').slice(0, 200),
    units,
    totalAmount: c.total,
    customerName: c.name || 'Cliente Shopify',
    phone: localPhoneDigits(c.phone),
    email: c.email,
    department: c.department,
    city: c.city,
    address: c.address,
    notes: 'Carrito abandonado de Shopify recuperado por WhatsApp.',
    paymentMethod: 'cash_on_delivery',
    status: complete ? 'confirmed_by_voice' : 'needs_review',
    ...(complete ? { confirmedAt: now } : {}),
    confirmedVia: 'whatsapp',
    source: 'shopify_cart',
    utmSource: 'shopify',
    utmCampaign: 'carrito-abandonado',
    whatsappFrom: phone,
    createdAt: now,
  };
  await createOrder(order);
  await linkConversationOrder(phone, order.id).catch(() => {});
  await patchCart(token, { status: 'recovered', orderId: order.id, orderNumber: order.orderNumber, note: undefined });
  return complete
    ? `¡Listo ${firstName(c.name)}! Tu pedido quedó confirmado ✅ Lo enviamos a ${c.city} y pagas al recibir. Te avisamos cuando salga con el número de guía.`
    : `¡Perfecto ${firstName(c.name)}! Para enviarte tu pedido necesitamos la dirección completa (calle y número, barrio), ciudad y departamento. Escríbela aquí 🙏`;
}

// "Enviar ahora": the template to the chosen carts, one by one (at most 50).
export async function sendCarts(tokens: string[]): Promise<{ sent: number; failed: number; error?: string }> {
  const out: { sent: number; failed: number; error?: string } = { sent: 0, failed: 0 };
  for (const t of Array.from(new Set(tokens)).slice(0, 50)) {
    const c = await oneCart(t);
    if (!c || !['waiting', 'failed'].includes(c.status)) continue;
    const r = await sendOnce(c, ['waiting', 'failed']);
    if (!r) continue;
    if (r.ok) out.sent++;
    else {
      out.failed++;
      out.error = r.error;
      // The template isn't ready or WhatsApp isn't connected: stop and leave the cart as it was.
      if (/plantilla|WhatsApp no está conectado/.test(r.error || '')) {
        await changeCart(t, (cur) => (cur?.status === 'failed' ? { ...cur, status: c.status, note: c.note } : undefined));
        break;
      }
    }
  }
  return out;
}

export async function replyText(phone: string, text: string, orderId?: string) {
  const result = await sendText(phone, text);
  await recordOutbound({ phone, orderId, type: 'text', body: text, result, auto: true });
}
