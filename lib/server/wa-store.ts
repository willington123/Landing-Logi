// Server-only storage for WhatsApp conversations and messages (Supabase).
import { UNREADABLE_TEXT, UNREADABLE_TYPES, isUnreadable, readableBody } from '@/lib/wa-unreadable';
import { randomUUID } from 'crypto';
import { unreadSettled, type UnreadMsg } from '@/lib/unread';
import { ordersOfPhone, phoneRowsFor, samePhone } from '@/lib/server/orders-by-phone';
import { allRows, db, patchOrderData, settingRow } from '@/lib/server/db';
import { adOfChat, getAssignments, isTiktokChat, markTiktokChat, mentionsTiktok, setConversationAd } from '@/lib/server/crm-store';
import { normalizePhone } from '@/lib/server/meta-capi';
import { VOID_STATUS_FILTER, type OrderItem, type OrderStatus } from '@/lib/types';
import type { InboundMessage, SendResult, StatusUpdate } from '@/lib/server/whatsapp';

export interface WaConversation {
  id: string; // customer phone, E.164 digits
  name: string | null;
  last_message: string | null;
  last_message_at: string | null;
  last_inbound_at: string | null;
  unread_count: number;
  order_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface WaMessage {
  id: string;
  conversation_id: string;
  wa_message_id: string | null;
  direction: 'in' | 'out';
  type: string;
  body: string;
  status: string | null;
  error: string | null;
  order_id: string | null;
  created_at: string;
  media?: WaMedia | null; // photo, voice note, video, document or sticker sent by the customer
  by?: string | null; // who on the team wrote it (panel replies)
  transcript?: string | null; // what the customer said in a voice note
  location?: { lat: number; lng: number; name?: string; address?: string } | null; // a location the customer shared
}

export interface WaMedia {
  id: string; // WhatsApp media id ('' for files the store sent by link)
  url?: string; // public link of a file the store sent (photo, video, voice note, document)
  kind: 'image' | 'audio' | 'video' | 'document' | 'sticker';
  mime?: string;
  caption?: string;
  filename?: string;
}

const MEDIA_KINDS = ['image', 'audio', 'video', 'document', 'sticker'] as const;

// A location the customer shared, from the raw webhook message saved in "payload".
export function locationFromPayload(payload: any): WaMessage['location'] {
  const l = payload?.type === 'location' ? payload.location : null;
  const lat = Number(l?.latitude);
  const lng = Number(l?.longitude);
  if (!l || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const s = (v: unknown) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 150) || undefined;
  return { lat, lng, name: s(l.name), address: s(l.address) };
}

// Media details from the raw webhook message saved in "payload".
export function mediaFromPayload(payload: any): WaMedia | null {
  const kind = MEDIA_KINDS.find((k) => k === payload?.type);
  const m = kind && payload?.[kind];
  // Sent by the store: a public link.
  if (kind && typeof m?.link === 'string' && /^https?:\/\//.test(m.link)) return { id: '', url: m.link, kind, mime: m.mime_type, caption: m.caption, filename: m.filename };
  if (!kind || !m?.id || !/^\d{5,40}$/.test(String(m.id))) return null;
  return { id: String(m.id), kind, mime: m.mime_type, caption: m.caption, filename: m.filename };
}

export const PENDING_STATUSES: OrderStatus[] = ['pending_call', 'retry_scheduled', 'needs_review', 'unanswered'];

export const preview = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160);

export async function getConversation(id: string): Promise<WaConversation | null> {
  const { data, error } = await (await db()).from('wa_conversations').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as WaConversation) || null;
}

async function upsertConversation(id: string, patch: Partial<WaConversation>) {
  const existing = await getConversation(id);
  const row = { ...(existing || { id, unread_count: 0 }), ...patch, id, updated_at: new Date().toISOString() };
  const { error } = await (await db()).from('wa_conversations').upsert(row);
  if (error) throw new Error(error.message);
  return row as WaConversation;
}

// Only ids of orders that exist can be linked (test buttons use "prueba"; an order may have been deleted).
async function existingOrderId(id?: string): Promise<string | null> {
  if (!id) return null;
  const { data } = await (await db()).from('orders').select('id').eq('id', id).maybeSingle();
  return (data?.id as string) || null;
}

// Saves a message we sent (template, auto-reply or manual reply).
// auto: an automatic reply. It doesn't count as answered, so the chat stays in "Sin responder".
// template = the Meta template's name (saved in payload.template, so the same one isn't sent twice: alreadySent).
export async function recordOutbound(p: { phone: string; name?: string; orderId?: string; type: string; body: string; result: SendResult; auto?: boolean; by?: { uid: string; name: string }; payload?: Record<string, unknown>; template?: string }) {
  const now = new Date().toISOString();
  const existing = await getConversation(p.phone);
  const orderId = await existingOrderId(p.orderId);
  await upsertConversation(p.phone, {
    name: existing?.name || p.name || null,
    order_id: orderId || existing?.order_id || null,
    last_message: preview(p.body),
    last_message_at: p.auto && existing?.last_message_at ? existing.last_message_at : now,
  });
  const { error } = await (await db()).from('wa_messages').insert({
    id: randomUUID(),
    conversation_id: p.phone,
    wa_message_id: p.result.messageId || null,
    direction: 'out',
    type: p.type,
    body: p.body,
    status: p.result.ok ? 'sent' : 'failed',
    error: p.result.error || null,
    order_id: orderId || existing?.order_id || null,
    ...(p.by || p.payload || p.template ? { payload: { ...(p.payload || {}), ...(p.by ? { by: p.by } : {}), ...(p.template ? { template: p.template } : {}) } } : {}),
    created_at: now,
  });
  if (error) throw new Error(error.message);
  if (p.result.ok && existing?.unread_count) await settleUnread([existing]).catch((e) => console.error('No leídos', e));
  // A person of the team wrote: the chat no longer "needs help" (also when the AI assistant is off).
  if (p.by && p.result.ok) await (await import('@/lib/server/bot')).personAnswered(p.phone).catch(() => {});
}

// The same automatic message already went to this chat: the same template for the same order (3 days), the same
// template without an order (24 h), or the same text (24 h). Failed sends don't count. Two flows (or a flow and a
// LogiGho / Pregona notice) that send the same thing then send it once.
export async function alreadySent(phone: string, m: { template?: string; text?: string; orderId?: string | null }): Promise<boolean> {
  const hours = m.template && m.orderId ? 3 * 24 : 24;
  let q = (await db())
    .from('wa_messages')
    .select('id')
    .eq('conversation_id', phone)
    .eq('direction', 'out')
    .neq('status', 'failed')
    .gte('created_at', new Date(Date.now() - hours * 3600_000).toISOString());
  if (m.template) {
    q = q.eq('payload->>template', m.template);
    if (m.orderId) q = q.eq('order_id', m.orderId);
  } else if (m.text) q = q.eq('body', m.text);
  else return false;
  const { data } = await q.limit(1);
  return Boolean(data?.length);
}

// The content of a message that Meta first announced as unavailable, sent later with the same id. True only once.
async function fillUnreadable(m: InboundMessage): Promise<boolean> {
  if (isUnreadable(m.type)) return false;
  const { data, error } = await (await db())
    .from('wa_messages')
    .update({ type: m.type, body: m.text, payload: m.raw })
    .eq('wa_message_id', m.waMessageId)
    .eq('direction', 'in')
    .in('type', UNREADABLE_TYPES)
    .select('id');
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

// Saves an incoming message. Returns false if Meta already delivered it (webhook retry).
export async function recordInbound(m: InboundMessage): Promise<{ isNew: boolean; conversation: WaConversation }> {
  const existing = await getConversation(m.from);
  if (!existing) await upsertConversation(m.from, { name: m.profileName || null });
  const orderId = await existingOrderId(m.orderId);
  const { data, error } = await (await db())
    .from('wa_messages')
    .upsert(
      {
        id: randomUUID(),
        conversation_id: m.from,
        wa_message_id: m.waMessageId,
        direction: 'in',
        type: m.type,
        body: m.text,
        status: 'received',
        order_id: orderId || existing?.order_id || null,
        payload: m.raw,
        created_at: m.timestamp,
      },
      { onConflict: 'wa_message_id', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw new Error(error.message);
  const late = !data?.length && (await fillUnreadable(m));
  if (!data?.length && !late) return { isNew: false, conversation: (existing || (await getConversation(m.from)))! };

  if (m.ad) await setConversationAd(m.from, m.ad).catch((e) => console.error('No se guardó el anuncio del chat', e));
  else if (mentionsTiktok(m.text) && !(await adOfChat(m.from).catch(() => null))) await markTiktokChat(m.from).catch((e) => console.error('No se marcó el chat de TikTok', e));
  const current = (await getConversation(m.from))!;
  if (late) {
    // Already counted as unread when it was announced; only the line in the list changes, if it's still the last one.
    const shows = readableBody(current.last_message || '') === preview(UNREADABLE_TEXT);
    const conversation = await upsertConversation(m.from, { name: current.name || m.profileName || null, ...(shows ? { last_message: preview(m.text) } : {}) });
    return { isNew: true, conversation };
  }
  const conversation = await upsertConversation(m.from, {
    name: current.name || m.profileName || null,
    last_message: preview(m.text),
    last_message_at: m.timestamp,
    last_inbound_at: m.timestamp,
    unread_count: (current.unread_count || 0) + 1,
  });
  return { isNew: true, conversation };
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

// Applies a sent/delivered/read/failed update. Never moves a status backwards.
export async function applyStatus(s: StatusUpdate) {
  const { data: row } = await (await db()).from('wa_messages').select('id, status, type, direction, conversation_id, payload').eq('wa_message_id', s.waMessageId).maybeSingle();
  if (!row) {
    // The daily summary isn't kept in Mensajes: a delivery that fails later is told in its settings.
    if (s.status === 'failed') await (await import('@/lib/server/daily-summary')).noteSummaryFailed(s.waMessageId, s.error || null);
    return;
  }
  if ((STATUS_RANK[s.status] || 0) <= (STATUS_RANK[row.status as string] || 0)) return;
  // A voice note WhatsApp couldn't process: sent once more as an MP3 audio, in the same message of the chat.
  if (s.status === 'failed' && (await resendAudioAsMp3(row).catch((e) => (console.error('Nota de voz como MP3', e), false)))) return;
  await (await db()).from('wa_messages').update({ status: s.status, error: s.error || null }).eq('id', row.id);
  // They stopped this business's marketing inside WhatsApp: out of the next mass sends.
  if (s.status === 'failed' && (row.payload as any)?.broadcast && /pidió no recibir/.test(s.error || '')) await (await import('@/lib/server/optout')).addOptOut(row.conversation_id as string, 'meta');
}

async function resendAudioAsMp3(row: any): Promise<boolean> {
  const link = row?.payload?.audio?.link;
  if (row?.type !== 'audio' || row.direction !== 'out' || row.payload?.mp3Retry || typeof link !== 'string' || !/^https:\/\//.test(link)) return false;
  const d = await db();
  // Marked first, so a second "failed" notice can't send it twice.
  await d.from('wa_messages').update({ payload: { ...row.payload, mp3Retry: new Date().toISOString() } }).eq('id', row.id);
  const file = await fetch(link, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!file.ok) return false;
  const { toMp3 } = await import('@/lib/server/product-media');
  const mp3 = await toMp3(Buffer.from(await file.arrayBuffer()));
  const { sendMp3 } = await import('@/lib/server/whatsapp');
  const result = await sendMp3(row.conversation_id, mp3);
  if (!result.ok || !result.messageId) return false;
  await d.from('wa_messages').update({ wa_message_id: result.messageId, status: 'sent', error: null }).eq('id', row.id);
  return true;
}

// ---------- orders ----------

const digits = (v: string) => (v || '').replace(/\D/g, '');

// The customer's most recent order still waiting for confirmation.
// With a button payload order id, only that order counts (and only if it belongs to this phone),
// so tapping a button on an old message never changes a different order.
export async function findPendingOrder(phone: string, orderId?: string): Promise<OrderItem | null> {
  const mine = await ordersOfPhone(phone, { statuses: PENDING_STATUSES });
  if (orderId) return mine.find((o) => o.id === orderId) || null;
  return mine[0] || null;
}

// Order by its public number ("LP-12345"); with pendingOnly, only if it still waits for confirmation.
export async function findOrderByNumber(orderNumber: string, pendingOnly = false): Promise<OrderItem | null> {
  let q = (await db()).from('orders').select('data, status').eq('order_number', orderNumber);
  if (pendingOnly) q = q.in('status', PENDING_STATUSES);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  const r = data?.[0];
  return r ? { ...(r.data as OrderItem), status: r.status as OrderStatus } : null;
}

// ---------- inbox (admin) ----------

export type OrderSummary = Pick<
  OrderItem,
  'id' | 'orderNumber' | 'productName' | 'comboName' | 'totalAmount' | 'status' | 'city' | 'department' | 'address' | 'customerName' | 'phone' | 'createdAt' | 'carrier' | 'trackingNumber' | 'trackingUrl' | 'adId' | 'adHeadline' | 'source' | 'askedChange' | 'riskReviewed'
>;

// Only what the chat list shows: the whole order (texts, call transcripts) every few seconds was most of the traffic.
const SUMMARY_FIELDS = ['orderNumber', 'productName', 'comboName', 'totalAmount', 'city', 'department', 'address', 'customerName', 'phone', 'createdAt', 'carrier', 'trackingNumber', 'trackingUrl', 'adId', 'adHeadline', 'source', 'askedChange', 'riskReviewed'];
const SUMMARY_COLUMNS = ['id', 'status', ...SUMMARY_FIELDS.map((f) => `${f}:data->${f}`)].join(', ');
async function orderSummaries(ids: string[]): Promise<Record<string, OrderSummary>> {
  if (!ids.length) return {};
  const d = await db();
  const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => d.from('orders').select(SUMMARY_COLUMNS).in('id', ids.slice(i * 200, i * 200 + 200))));
  const failed = parts.find((p) => p.error);
  if (failed?.error) throw new Error(failed.error.message);
  const out: Record<string, OrderSummary> = {};
  for (const r of parts.flatMap((p) => (p.data || []) as any[])) {
    const o = r as OrderItem;
    out[r.id] = {
      id: r.id,
      orderNumber: o.orderNumber,
      productName: o.productName,
      comboName: o.comboName,
      totalAmount: o.totalAmount,
      status: r.status as OrderStatus,
      city: o.city,
      department: o.department,
      address: o.address,
      customerName: o.customerName,
      phone: o.phone,
      createdAt: o.createdAt,
      askedChange: o.askedChange || null,
      riskReviewed: o.riskReviewed || null,
      carrier: o.carrier || null,
      trackingNumber: o.trackingNumber || null,
      trackingUrl: o.trackingUrl || null,
      adId: o.adId || undefined,
      adHeadline: o.adHeadline || null,
      source: o.source,
    };
  }
  return out;
}

// The newest chats, plus the ones in "include" even if older (chats waiting for a person must never be left out).
// include: chats that must be there even if they're old.
export async function listConversations(limit = 200, include: string[] = []) {
  const d = await db();
  const [{ data, error }, unread] = await Promise.all([
    d.from('wa_conversations').select('*').order('last_message_at', { ascending: false, nullsFirst: false }).limit(limit),
    // The menu counts every unread chat: the older ones must be in the list too, or nobody can find them.
    d.from('wa_conversations').select('*').gt('unread_count', 0).order('last_message_at', { ascending: false, nullsFirst: false }).limit(500),
  ]);
  if (error || unread.error) throw new Error((error || unread.error)!.message);
  const rows = (data || []) as WaConversation[];
  const have = new Set(rows.map((r) => r.id));
  for (const r of (unread.data || []) as WaConversation[]) if (!have.has(r.id)) rows.push(r), have.add(r.id);
  const missing = include.filter((id) => !have.has(id)).slice(0, 1100);
  for (let i = 0; i < missing.length; i += 200) {
    const { data: more, error: moreErr } = await (await db()).from('wa_conversations').select('*').in('id', missing.slice(i, i + 200));
    if (moreErr) throw new Error(moreErr.message);
    rows.push(...((more || []) as WaConversation[]));
  }
  const orders = await orderSummaries(Array.from(new Set(rows.map((r) => r.order_id).filter(Boolean) as string[])));
  const out = rows.map((r) => ({ ...r, order: (r.order_id && orders[r.order_id]) || null }));
  // Chats that would show as "Por retomar" (we wrote last, quiet 2–24 h) but have no linked order: the customer
  // may have bought from a landing, Shopify or another chat. Attach their latest order so they aren't chased again.
  const now = Date.now();
  const loose = out.filter((r) => {
    if (r.order || !r.last_inbound_at || !r.last_message_at || r.last_message_at <= r.last_inbound_at) return false;
    const quiet = now - new Date(r.last_inbound_at).getTime();
    return quiet >= 2 * 3600_000 && quiet < 24 * 3600_000;
  });
  if (loose.length) {
    const found = await latestOrdersFor(loose.map((r) => r.id), 60_000).catch(() => ({}) as Record<string, OrderSummary>);
    for (const r of loose) if (found[r.id]) r.order = found[r.id];
  }
  return out;
}

// Newest order (last 60 days, not cancelled) of each phone, matched like samePhone.
// maxAge: the list of phones may be that old (the chat list asks every few seconds).
export async function latestOrdersFor(phones: string[], maxAge = 0): Promise<Record<string, OrderSummary>> {
  if (!phones.length) return {};
  const data = await phoneRowsFor(phones, new Date(Date.now() - 60 * 86400_000).toISOString(), maxAge);
  const out: Record<string, string> = {};
  for (const r of data) {
    const o = { phone: r.phone || '', whatsappFrom: r.from || undefined, previousPhone: r.prev || undefined, whatsapp: r.to ? { to: r.to } : undefined } as any;
    for (const ph of phones) if (!out[ph] && samePhone(o, ph)) out[ph] = r.id;
  }
  const ids = Array.from(new Set(Object.values(out)));
  const sums = await orderSummaries(ids);
  return Object.fromEntries(Object.entries(out).filter(([, id]) => sums[id]).map(([ph, id]) => [ph, sums[id]]));
}

export async function getConversationWithOrder(id: string) {
  const c = await getConversation(id);
  if (!c) return null;
  const orders = c.order_id ? await orderSummaries([c.order_id]) : {};
  return { ...c, order: (c.order_id && orders[c.order_id]) || null };
}

const RESTORED = 'Plantilla de confirmación del pedido';
const confirmationOf = async (o: OrderItem) => (await import('@/lib/server/wa-actions')).confirmationText(o).catch(() => null);

// The order's confirmation template went out (the order says so) but its message isn't in the chat — e.g. saving it
// failed when it was sent. Put it back so the chat starts with it: move it here if it was saved under another chat,
// or add it from the order's record. Returns true when something changed.
export async function restoreConfirmation(conversationId: string, orderId: string | null, messages: WaMessage[]): Promise<boolean> {
  if (!orderId) return false;
  const { data: row } = await (await db()).from('orders').select('data').eq('id', orderId).maybeSingle();
  const o = row?.data as OrderItem | undefined;
  const wa = o?.whatsapp;
  if (!o || !wa?.ok || !wa.messageId || wa.to !== conversationId) return false;
  if (messages.some((m) => m.wa_message_id === wa.messageId)) return false;
  const d = await db();
  const { data: found } = await d.from('wa_messages').select('id, conversation_id').eq('wa_message_id', wa.messageId).limit(1);
  if (found?.length) {
    if (found[0].conversation_id === conversationId) return false;
    const { error } = await d.from('wa_messages').update({ conversation_id: conversationId }).eq('id', found[0].id);
    return !error;
  }
  const product = o.comboName && o.comboName.includes(o.productName) ? o.comboName : [o.productName, o.comboName].filter(Boolean).join(' - ');
  const body = (await confirmationOf(o)) || `${RESTORED} ${o.orderNumber}: ${o.customerName || ''} · ${product} · $${Number(o.totalAmount || 0).toLocaleString('es-CO')}`;
  const { error } = await d.from('wa_messages').insert({
    id: randomUUID(),
    conversation_id: conversationId,
    wa_message_id: wa.messageId,
    direction: 'out',
    type: 'template',
    body,
    status: 'sent',
    error: null,
    order_id: orderId,
    created_at: wa.at,
  });
  if (!error) await d.from('wa_conversations').update({ last_message: preview(body) }).eq('id', conversationId).like('last_message', `${RESTORED}%`);
  return !error;
}

export async function listMessages(conversationId: string, limit = 300): Promise<WaMessage[]> {
  const { data, error } = await (await db())
    .from('wa_messages')
    .select('id, conversation_id, wa_message_id, direction, type, body, status, error, order_id, created_at, payload')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data || [])
    .map(({ payload, ...m }: any) => ({ ...m, body: readableBody(m.body || ''), media: mediaFromPayload(payload), by: m.direction === 'out' && payload?.by?.name ? String(payload.by.name) : null, transcript: m.direction === 'in' && payload?.transcript ? String(payload.transcript) : null, location: m.direction === 'in' ? locationFromPayload(payload) : null }) as WaMessage)
    .reverse();
}

// For the menu badge and the new-message sound.
export async function unreadSummary(who: { agentId: string | null; restricted: boolean }) {
  const { data, error } = await (await db()).from('wa_conversations').select('id, name, last_message, unread_count, last_inbound_at, last_message_at').gt('unread_count', 0).limit(1000);
  if (error) throw new Error(error.message);
  const assign = who.agentId ? await getAssignments((data || []).map((r: any) => r.id)) : {};
  const isMine = (r: any) => Boolean(who.agentId) && assign[r.id] === who.agentId;
  const rows = who.restricted ? (data || []).filter(isMine) : data || [];
  const sum = (list: any[]) => ({
    unread: list.reduce((n, r) => n + (Number(r.unread_count) || 0), 0),
    chats: list.length,
    lastInboundAt: list.reduce<string | null>((max, r) => (r.last_inbound_at && (!max || r.last_inbound_at > max) ? r.last_inbound_at : max), null),
  });
  const mineRows = rows.filter(isMine);
  const latest = mineRows.sort((a: any, b: any) => String(b.last_inbound_at || '').localeCompare(String(a.last_inbound_at || '')))[0];
  return {
    ...sum(rows),
    // Chats assigned to the person signed in: for the "Míos" badge and the browser notice.
    mine: { ...sum(mineRows), latest: latest ? { id: latest.id, name: latest.name || `+${latest.id}`, preview: latest.last_message || '' } : null },
  };
}

// Chats the AI assistant passed to a person and nobody has answered yet (the "Esperan asesor" alert and count).
export async function handoffSummary(who: { agentId: string | null; restricted: boolean }) {
  const { waitingStates } = await import('@/lib/server/bot');
  const { getAgents } = await import('@/lib/server/crm-store');
  const states = await waitingStates();
  const assign = await getAssignments(Object.keys(states));
  const waiting = Object.entries(states)
    .filter(([id, s]) => s.reason === 'handoff' && (!who.restricted || assign[id] === who.agentId))
    .sort((a, b) => String(b[1].pausedAt || '').localeCompare(String(a[1].pausedAt || '')));
  if (!waiting.length) return { count: 0, latest: null };
  const [id, s] = waiting[0];
  const [{ data }, agents] = await Promise.all([(await db()).from('wa_conversations').select('name').eq('id', id).maybeSingle(), getAgents().catch(() => [])]);
  const assignee = agents.find((a) => a.id === assign[id]) || null;
  return {
    count: waiting.length,
    latest: { id, name: (data as any)?.name || (/^\d/.test(id) ? `+${id}` : 'Cliente'), note: s.note || '', at: s.pausedAt || null, assignee: assignee ? { id: assignee.id, name: assignee.name, userId: assignee.userId || null } : null },
  };
}

// Takes the unread count off the chats that no longer need it (rules in lib/unread.ts).
async function settleUnread(chats: Pick<WaConversation, 'id' | 'unread_count'>[]) {
  const d = await db();
  const { data, error } = await d
    .from('wa_messages')
    .select('conversation_id, direction, type, body, status, by:payload->by')
    .in('conversation_id', chats.map((c) => c.id))
    .order('created_at', { ascending: false })
    .limit(chats.length > 1 ? 1000 : 60);
  if (error) throw new Error(error.message);
  const byChat = new Map<string, UnreadMsg[]>();
  for (const m of (data || []) as unknown as (UnreadMsg & { conversation_id: string })[]) byChat.set(m.conversation_id, [...(byChat.get(m.conversation_id) || []), m]);
  for (const c of chats)
    if (unreadSettled(byChat.get(c.id) || [], c.unread_count)) await d.from('wa_conversations').update({ unread_count: 0 }).eq('id', c.id).eq('unread_count', c.unread_count); // not if they wrote meanwhile
}

// Once per store: chats that were left as unread before this rule existed.
export async function settleOldUnread() {
  if (await settingRow('unread_settled')) return;
  const d = await db();
  const { data, error } = await d.from('wa_conversations').select('id, unread_count').gt('unread_count', 0).order('last_message_at', { ascending: false }).limit(600);
  if (error) throw new Error(error.message);
  const chats = (data || []) as Pick<WaConversation, 'id' | 'unread_count'>[];
  await Promise.all(Array.from({ length: Math.ceil(chats.length / 30) }, (_, i) => settleUnread(chats.slice(i * 30, i * 30 + 30))));
  await d.from('settings').upsert({ id: 'unread_settled', data: { at: new Date().toISOString() } });
}

export async function markConversationRead(id: string) {
  const { error } = await (await db()).from('wa_conversations').update({ unread_count: 0 }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function linkConversationOrder(id: string, orderId: string) {
  await (await db()).from('wa_conversations').update({ order_id: orderId }).eq('id', id);
  await attachAdToOrder(id, orderId).catch(() => {});
}

// If the chat came from an ad, the order linked to it counts for that ad (unless it already has one).
// A chat from TikTok marks its chat order with source "tiktok", so sales by source show TikTok apart.
export async function attachAdToOrder(conversationId: string, orderId: string) {
  const ad = await adOfChat(conversationId);
  const tiktok = !ad && (await isTiktokChat(conversationId).catch(() => false));
  if (!ad && !tiktok) return;
  const { data: row } = await (await db()).from('orders').select('data').eq('id', orderId).maybeSingle();
  if (!row) return;
  const data = row.data as any;
  if (ad && !data?.adId) await patchOrderData(orderId, { adId: ad.id, adHeadline: ad.headline || null, adChannel: 'whatsapp' });
  if (tiktok && data?.utmSource === 'whatsapp') await patchOrderData(orderId, { utmSource: 'tiktok' });
}

// ---------- webhook health (shown in Integrations) ----------

export interface WebhookHealth {
  lastOkAt?: string; // last notice from Meta with a valid signature
  lastMessages?: number;
  lastStatuses?: number;
  lastInvalidAt?: string; // last notice rejected because the signature didn't match WHATSAPP_APP_SECRET
  lastErrorAt?: string;
  lastError?: string; // last error while processing a valid notice (e.g. missing tables)
}

export async function noteWebhook(patch: WebhookHealth) {
  try {
    const { data } = await (await db()).from('settings').select('data').eq('id', 'wa_webhook').maybeSingle();
    await (await db()).from('settings').upsert({ id: 'wa_webhook', data: { ...((data?.data as WebhookHealth) || {}), ...patch } });
  } catch {
    // Diagnostics must never break the webhook.
  }
}

export async function getWebhookHealth(): Promise<WebhookHealth | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', 'wa_webhook').maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as WebhookHealth) || null;
}

// ---------- confirmation mode ----------
// customer_first: the landing sends the customer to WhatsApp and they write first (no template, free).
// template: the confirmation template with buttons is sent to every new order.

export type WaConfirmMode = 'customer_first' | 'template';

export interface WaSettings {
  mode: WaConfirmMode;
  // customer_first only: send the template if the customer hasn't confirmed after this many minutes (0 = never).
  fallbackMinutes: number;
}

const FALLBACK_OPTIONS = [0, 10, 15, 30, 60, 120];

export async function getWaSettings(): Promise<WaSettings> {
  const { data } = await (await db()).from('settings').select('data').eq('id', 'whatsapp').maybeSingle();
  const d = (data?.data || {}) as Partial<WaSettings>;
  return {
    mode: d.mode === 'customer_first' ? 'customer_first' : 'template',
    fallbackMinutes: FALLBACK_OPTIONS.includes(Number(d.fallbackMinutes)) ? Number(d.fallbackMinutes) : 0,
  };
}

export async function getWaMode(): Promise<WaConfirmMode> {
  return (await getWaSettings()).mode;
}

export async function saveWaSettings(input: Partial<WaSettings>) {
  const current = await getWaSettings();
  const next: WaSettings = {
    mode: input.mode === 'customer_first' || input.mode === 'template' ? input.mode : current.mode,
    fallbackMinutes: FALLBACK_OPTIONS.includes(Number(input.fallbackMinutes)) ? Number(input.fallbackMinutes) : current.fallbackMinutes,
  };
  const { error } = await (await db()).from('settings').upsert({ id: 'whatsapp', data: next });
  if (error) throw new Error(error.message);
  return next;
}

// Orders whose fallback template time has come (set in order data as waFallbackAt). Only the last days: a store with
// tens of thousands of orders isn't read whole every 5 minutes, and a confirmation later than that makes no sense.
const FALLBACK_DAYS = 7;
export async function dueWaFallbackOrders(limit = 100): Promise<OrderItem[]> {
  const { data, error } = await (await db())
    .from('orders')
    .select('data, status')
    .gte('created_at', new Date(Date.now() - FALLBACK_DAYS * 86400_000).toISOString())
    .lte('data->>waFallbackAt', new Date().toISOString())
    .in('status', PENDING_STATUSES)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data || []).map((r) => ({ ...(r.data as OrderItem), status: r.status as OrderStatus }));
}

// Takes an order off the ones waiting for the fallback template. Null: another run took it, or it's no longer pending.
export async function takeWaFallback(order: OrderItem): Promise<OrderItem | null> {
  const d = await db();
  const { data: row, error } = await d.from('orders').select('data').eq('id', order.id).maybeSingle();
  if (error) throw new Error(error.message);
  const now = row?.data as OrderItem | undefined;
  if (!now?.waFallbackAt) return null;
  const { data, error: e } = await d
    .from('orders')
    .update({ data: { ...now, waFallbackAt: null } })
    .eq('id', order.id)
    .eq('data->>waFallbackAt', now.waFallbackAt)
    .in('status', PENDING_STATUSES)
    .select('data, status');
  if (e) throw new Error(e.message);
  return data?.length ? { ...(data[0].data as OrderItem), status: data[0].status as OrderStatus } : null;
}

// Different customers this store wrote to first with a template in the last 24 h (what Meta's daily limit counts).
export async function templateRecipients24h(): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const d = await db();
  const data = await allRows<{ conversation_id: string }>((a, b) =>
    d
      .from('wa_messages')
      .select('conversation_id')
      .eq('direction', 'out')
      .eq('type', 'template')
      .neq('status', 'failed')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(a, b),
  );
  return new Set(data.map((r: { conversation_id: string }) => r.conversation_id)).size;
}

// Templates sent by flows before the chat saved their full text show as "[envio_de_guia] Oscar · 2400…". When the
// chat is opened, those are rewritten once with the template's text from Meta (as the customer read it).
const TEMPLATE_SUMMARY = /^\[([a-z0-9_]{1,512})\] ([\s\S]*)$/;
export async function fixTemplateSummaries(conversationId: string, messages: WaMessage[], lastMessage?: string | null): Promise<WaMessage[]> {
  const restored = (m: WaMessage) => m.body.startsWith(RESTORED) && Boolean(m.order_id);
  const old = messages.filter((m) => m.direction === 'out' && m.type === 'template' && (TEMPLATE_SUMMARY.test(m.body) || restored(m)));
  if (!old.length) return messages;
  const { templateText } = await import('@/lib/server/whatsapp');
  const fixed = new Map<string, string>();
  for (const m of old.slice(-50)) {
    let text: string | null;
    if (restored(m)) {
      const { data } = await (await db()).from('orders').select('data').eq('id', m.order_id!).maybeSingle();
      text = data?.data ? await confirmationOf(data.data as OrderItem) : null;
    } else {
      const [, name, values] = m.body.match(TEMPLATE_SUMMARY)!;
      text = await templateText({ name, lang: 'es' }, values ? values.split(' · ') : []).catch(() => null);
    }
    if (!text) continue;
    const { error } = await (await db()).from('wa_messages').update({ body: text }).eq('id', m.id);
    if (error) continue;
    fixed.set(m.id, text);
    if (lastMessage && (lastMessage === preview(m.body) || (restored(m) && lastMessage.startsWith(RESTORED)))) {
      await (await db()).from('wa_conversations').update({ last_message: preview(text) }).eq('id', conversationId);
    }
  }
  return fixed.size ? messages.map((m) => (fixed.has(m.id) ? { ...m, body: fixed.get(m.id)! } : m)) : messages;
}

// Orders whose confirmation went out (the order says so) but whose chat was never saved — saving failed when it was
// sent. Creates those chats with the confirmation in them, so they show in Mensajes and can be searched. Looks at
// the last 7 days, at most every 5 minutes per store (or right away for the given phones).
const lastRepair = new Map<string, number>();
export async function restoreMissingChats(only?: string[]): Promise<number> {
  const d = await db();
  if (!only) {
    const last = lastRepair.get(d.orgId) || 0;
    if (Date.now() - last < 5 * 60_000) return 0;
    lastRepair.set(d.orgId, Date.now());
  }
  const { data, error } = await d
    .from('orders')
    .select('id, whatsapp:data->whatsapp, orderNumber:data->orderNumber, customerName:data->customerName')
    .gte('created_at', new Date(Date.now() - 7 * 86400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  const sent = (data || [])
    .map((r: any) => ({ id: r.id as string, o: r as OrderItem }))
    .filter(({ o }) => o?.whatsapp?.ok && o.whatsapp.messageId && o.whatsapp.to && (!only || only.includes(o.whatsapp.to)));
  if (!sent.length) return 0;
  const phones = Array.from(new Set(sent.map(({ o }) => o.whatsapp!.to as string)));
  const { data: have } = await d.from('wa_conversations').select('id').in('id', phones);
  const existing = new Set((have || []).map((r: { id: string }) => r.id));
  let made = 0;
  for (const { id, o } of sent) {
    const to = o.whatsapp!.to as string;
    if (existing.has(to)) continue;
    existing.add(to); // the newest order of the phone wins
    await upsertConversation(to, {
      name: o.customerName || null,
      order_id: id,
      last_message: preview(`${RESTORED} ${o.orderNumber}`),
      last_message_at: o.whatsapp!.at || new Date().toISOString(),
    });
    if (await restoreConfirmation(to, id, []).catch(() => false)) made++;
  }
  return made;
}
