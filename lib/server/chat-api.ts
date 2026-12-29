// API for other programs to read a store's chats (Integraciones → API de conversaciones). Read-only.
// A chat's id in the database is the customer's phone, and WhatsApp's message ids carry it inside too: neither ever
// leaves through here. Chats go out with an id made for the API; messages, with Konnexa's own.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { changeSetting, db, settingRow } from '@/lib/server/db';
import { getConversationTags, getTags } from '@/lib/server/crm-store';
import { locationFromPayload, mediaFromPayload, type WaConversation, type WaMedia } from '@/lib/server/wa-store';
import { readableBody } from '@/lib/wa-unreadable';
import { orderStatusName } from '@/lib/order-status';
import { CHAT_ID_RE, chatChannel } from '@/lib/social';

export interface ApiKey {
  id: string;
  name: string; // who uses it
  hash: string; // the key itself is shown once and never saved
  tail: string;
  phones: boolean; // whole phone numbers
  files: boolean; // photos, voice notes, documents
  createdAt: string;
  lastUsedAt?: string;
}
interface Stored {
  idKey: string; // turns a chat's id into the one the API shows
  keys: ApiKey[];
}
const ROW = 'chat_api';
export const MAX_KEYS = 10;

export class ApiInputError extends Error {}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const read = () => settingRow<Stored>(ROW);
export const apiKeys = async () => (await read())?.keys || [];

export async function createApiKey(o: { name: string; phones: boolean; files: boolean }): Promise<string> {
  const key = `kxa_${randomBytes(32).toString('base64url')}`;
  const made: ApiKey = { id: randomBytes(6).toString('hex'), ...o, hash: sha(key), tail: key.slice(-4), createdAt: new Date().toISOString() };
  const saved = await changeSetting<Stored>(ROW, (cur) =>
    (cur?.keys || []).length >= MAX_KEYS ? undefined : { idKey: cur?.idKey || randomBytes(32).toString('hex'), keys: [...(cur?.keys || []), made] },
  );
  if (!saved?.keys.some((k) => k.id === made.id)) throw new ApiInputError(`Ya hay ${MAX_KEYS} llaves. Elimina una que no uses.`);
  return key;
}

export const deleteApiKey = (id: string) => changeSetting<Stored>(ROW, (cur) => (cur ? { ...cur, keys: cur.keys.filter((k) => k.id !== id) } : undefined));

export interface Caller {
  key: ApiKey;
  idKey: Buffer;
  base: string; // address of this store's API
}

export async function callerOf(given: string, base: string): Promise<Caller | null> {
  if (!/^kxa_[\w-]{43}$/.test(given)) return null;
  const s = await read();
  const hash = Buffer.from(sha(given));
  const key = s?.keys.find((k) => k.hash.length === hash.length && timingSafeEqual(Buffer.from(k.hash), hash));
  if (!s || !key) return null;
  // Shown in Integraciones; at most one write a minute.
  if (!key.lastUsedAt || Date.now() - new Date(key.lastUsedAt).getTime() > 60_000)
    await changeSetting<Stored>(ROW, (cur) => (cur ? { ...cur, keys: cur.keys.map((k) => (k.id === key.id ? { ...k, lastUsedAt: new Date().toISOString() } : k)) } : undefined)).catch(() => {});
  return { key, idKey: Buffer.from(s.idKey, 'hex'), base };
}

// ---------- ids ----------

// The same chat always gets the same id. Its start is a signature of the content, so an invented id opens nothing.
const sign = (k: Buffer, id: string) => createHmac('sha256', k).update(id).digest().subarray(0, 16);
export function publicId(k: Buffer, id: string): string {
  const iv = sign(k, id);
  const c = createCipheriv('aes-256-cbc', k, iv);
  return Buffer.concat([iv, c.update(id, 'utf8'), c.final()]).toString('base64url');
}
export function chatIdOf(k: Buffer, given: string): string | null {
  try {
    const b = Buffer.from(given, 'base64url');
    const iv = b.subarray(0, 16);
    const d = createDecipheriv('aes-256-cbc', k, iv);
    const id = Buffer.concat([d.update(b.subarray(16)), d.final()]).toString('utf8');
    return CHAT_ID_RE.test(id) && timingSafeEqual(iv, sign(k, id)) ? id : null;
  } catch {
    return null;
  }
}

// ---------- hidden phones ----------

const hide = (found: string) => {
  const d = found.replace(/\D/g, '').slice(-10);
  return `${d.slice(0, 3)}•••${d.slice(-4)}`;
};
const spaced = (digits: string) => digits.split('').join('[\\s().-]{0,3}');
const MOBILE = /(?<!\d)(?:\+?57[\s().-]{0,3})?3(?:[\s().-]{0,3}\d){9}(?!\d)/g; // a Colombian mobile, however it's written
// Phones are hidden in the texts too: customers write them, and templates repeat them.
export function hidePhones(text: string, chatId: string): string {
  const own = chatChannel(chatId) === 'whatsapp' ? chatId.slice(-10) : '';
  const out = own ? text.replace(new RegExp(`\\+?(?:\\d{1,3}[\\s().-]{0,3})?${spaced(own)}(?!\\d)`, 'g'), hide) : text;
  return out.replace(MOBILE, hide);
}

// ---------- what is asked ----------

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function dateParam(q: URLSearchParams, name: 'desde' | 'hasta'): string | null {
  const v = (q.get(name) || '').trim();
  if (!v) return null;
  // A plain day is Colombia's; "hasta" includes that whole day.
  const t = DAY.test(v) ? Date.parse(`${v}T00:00:00-05:00`) + (name === 'hasta' ? 86400_000 : 0) : /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v.replace(' ', '+')) : NaN;
  if (!Number.isFinite(t)) throw new ApiInputError(`«${name}» no es una fecha válida. Usa 2026-01-31 o 2026-01-31T15:00:00Z.`);
  return new Date(t).toISOString();
}
function limitParam(q: URLSearchParams): number {
  const v = q.get('limite');
  if (!v) return 50;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw new ApiInputError('«limite» debe ser un número de 1 a 100.');
  return n;
}
// Where the next page starts: the last row's date (as the database gave it) and its id.
const cursorOf = (at: string, id: string) => Buffer.from(JSON.stringify([at, id])).toString('base64url');
function cursorParam(q: URLSearchParams): [string, string] | null {
  const v = q.get('cursor');
  if (!v) return null;
  try {
    const [at, id] = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(at) && /^[\w-]{1,80}$/.test(id)) return [at, id];
  } catch {}
  throw new ApiInputError('«cursor» no es válido: envía el que llegó en «siguiente».');
}
const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

// ---------- chats ----------

async function chatsOut(c: Caller, rows: WaConversation[]) {
  const ids = rows.map((r) => r.id);
  const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter(Boolean))) as string[];
  const [tags, names, orders] = await Promise.all([
    getConversationTags(ids),
    getTags(),
    orderIds.length
      ? (await db()).from('orders').select('id, status, numero:data->>orderNumber').in('id', orderIds)
      : { data: [], error: null },
  ]);
  if (orders.error) throw new Error(orders.error.message);
  const tagName = new Map(names.map((t) => [t.id, t.name]));
  const order = new Map(((orders.data || []) as any[]).map((o) => [o.id, { numero: o.numero, estado: orderStatusName(o.status) }]));
  return rows.map((r) => {
    const show = (s: string | null) => (s && !c.key.phones ? hidePhones(s, r.id) : s);
    const channel = chatChannel(r.id);
    return {
      id: publicId(c.idKey, r.id),
      canal: channel,
      nombre: show(r.name),
      celular: channel !== 'whatsapp' ? null : c.key.phones ? `+${r.id}` : hide(r.id),
      ultimo_mensaje: show(r.last_message && readableBody(r.last_message)),
      ultimo_mensaje_en: iso(r.last_message_at),
      cliente_escribio_en: iso(r.last_inbound_at),
      sin_leer: r.unread_count || 0,
      etiquetas: (tags[r.id] || []).map((t) => tagName.get(t)).filter(Boolean),
      pedido: (r.order_id && order.get(r.order_id)) || null,
    };
  });
}

// Newest first.
export async function listChats(c: Caller, q: URLSearchParams) {
  const [since, until, limit, cur] = [dateParam(q, 'desde'), dateParam(q, 'hasta'), limitParam(q), cursorParam(q)];
  const after = cur && chatIdOf(c.idKey, cur[1]);
  if (cur && !after) throw new ApiInputError('«cursor» no es válido: envía el que llegó en «siguiente».');
  let s: any = (await db()).from('wa_conversations').select('*').not('last_message_at', 'is', null);
  if (since) s = s.gte('last_message_at', since);
  if (until) s = s.lt('last_message_at', until);
  if (cur) s = s.or(`last_message_at.lt."${cur[0]}",and(last_message_at.eq."${cur[0]}",id.lt."${after}")`);
  const { data, error } = await s.order('last_message_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1);
  if (error) throw new Error(error.message);
  const rows = (data || []) as WaConversation[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { conversaciones: await chatsOut(c, page), siguiente: rows.length > limit ? cursorOf(last.last_message_at!, publicId(c.idKey, last.id)) : null };
}

export async function oneChatOut(c: Caller, id: string) {
  const { data, error } = await (await db()).from('wa_conversations').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? (await chatsOut(c, [data as WaConversation]))[0] : null;
}

// ---------- messages ----------

const STATE: Record<string, string> = { received: 'recibido', sent: 'enviado', delivered: 'entregado', read: 'leido', failed: 'fallido' };

function messageOut(c: Caller, m: any) {
  const show = (s?: string | null) => (s ? (c.key.phones ? s : hidePhones(s, m.conversation_id)) : null);
  const file = mediaFromPayload(m.payload);
  const place = m.direction === 'in' ? locationFromPayload(m.payload) : null;
  return {
    id: m.id,
    conversacion: publicId(c.idKey, m.conversation_id),
    fecha: iso(m.created_at),
    de: m.direction === 'in' ? 'cliente' : 'tienda',
    asesor: (m.direction === 'out' && m.payload?.by?.name) || null,
    tipo: m.type,
    texto: show(readableBody(m.body || '')) || '',
    transcripcion: m.direction === 'in' ? show(m.payload?.transcript) : null,
    ubicacion: place && { latitud: place.lat, longitud: place.lng, nombre: show(place.name), direccion: show(place.address) },
    estado: STATE[m.status] || null,
    archivo: file && { tipo: file.kind, formato: file.mime || null, nombre: show(file.filename), descargar: c.key.files ? `${c.base}/mensajes/${m.id}/archivo` : null, enlace: c.key.files ? `${c.base}/mensajes/${m.id}/enlace` : null },
  };
}

// Oldest first, of one chat or of the whole store, so a program can keep a copy up to date.
export async function listMessagesOut(c: Caller, q: URLSearchParams, chatId?: string) {
  const [since, until, limit, cur] = [dateParam(q, 'desde'), dateParam(q, 'hasta'), limitParam(q), cursorParam(q)];
  if (!chatId && !since && !cur) throw new ApiInputError('Falta «desde»: la fecha del primer mensaje que quieres, por ejemplo ?desde=2026-01-31.');
  let s: any = (await db()).from('wa_messages').select('id, conversation_id, direction, type, body, status, created_at, payload');
  if (chatId) s = s.eq('conversation_id', chatId);
  if (since) s = s.gte('created_at', since);
  if (until) s = s.lt('created_at', until);
  if (cur) s = s.or(`created_at.gt."${cur[0]}",and(created_at.eq."${cur[0]}",id.gt."${cur[1]}")`);
  const { data, error } = await s.order('created_at', { ascending: true }).order('id', { ascending: true }).limit(limit + 1);
  if (error) throw new Error(error.message);
  const rows = (data || []) as any[];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return { mensajes: page.map((m) => messageOut(c, m)), siguiente: rows.length > limit ? cursorOf(last.created_at, last.id) : null };
}

export async function fileOf(messageId: string): Promise<{ media: WaMedia; row: { id: string; created_at: string; payload: any } } | null> {
  const { data, error } = await (await db()).from('wa_messages').select('id, created_at, payload').eq('id', messageId).maybeSingle();
  if (error) throw new Error(error.message);
  const media = data && mediaFromPayload(data.payload);
  return media ? { media, row: data as any } : null;
}
