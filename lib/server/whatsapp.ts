// WhatsApp Business Cloud API: sending, webhook signature check and payload parsing.
// Server-only. Each store uses its own connection (lib/server/integrations); the store that owns the
// keys in Vercel uses those.
import { explainWaError } from '@/lib/wa-errors';
import { adFromReferral, type AdRef } from '@/lib/ads';
import { createHmac, timingSafeEqual } from 'crypto';
import { waConfig, type WaConfig } from '@/lib/server/integrations';
import { guessVars } from '@/lib/broadcast';
import { soundJson } from '@/lib/server/sound-json';
import { UNREADABLE_TEXT } from '@/lib/wa-unreadable';

export const GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v26.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export const WHATSAPP_ENV = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_CONFIRM_TEMPLATE'] as const;

// Can send messages (free text and templates).
export async function whatsappEnabled(): Promise<boolean> {
  return Boolean(await waConfig());
}

// Can send the automatic order confirmation template.
export async function confirmTemplateEnabled(): Promise<boolean> {
  return Boolean((await waConfig())?.confirmTemplate);
}

export async function whatsappStatus() {
  const c = await waConfig();
  return {
    managed: true, // every store can connect its own WhatsApp
    connected: Boolean(c),
    source: c?.source || null, // 'env' (Vercel) or 'store' (connected in the panel)
    mode: c?.mode || null,
    sending: Boolean(c),
    confirmTemplate: Boolean(c?.confirmTemplate),
    templateName: c?.confirmTemplate || null,
    webhook: Boolean(c && c.verifyToken && c.appSecret),
    cron: Boolean((process.env.CRON_SECRET || '').trim()), // scheduled task, needed for the fallback template
    missing: c?.source === 'env' ? WHATSAPP_ENV.filter((k) => !(process.env[k] || '').trim()) : [],
    phoneNumberId: c?.phoneNumberId || null,
    wabaId: c?.wabaId || null,
  };
}

// Checks X-Hub-Signature-256 ("sha256=<hex>") against HMAC-SHA256(rawBody, app secret).
export function verifySignature(rawBody: string, header: string | null, secret: string | null | undefined): boolean {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  const given = Buffer.from(header.slice(7), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------- sending ----------

export interface SendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

const graphError = (data: any, status: number) => data?.error?.error_data?.details || data?.error?.message || `HTTP ${status}`;
// Send errors shown to the team: in plain Spanish when Meta's code is known.
const sendError = (data: any, status: number) => explainWaError(graphError(data, status), Number(data?.error?.code) || null);

async function send(body: Record<string, unknown>, cfg?: WaConfig | null): Promise<SendResult> {
  const c = cfg ?? (await waConfig());
  if (!c) return { ok: false, error: 'WhatsApp no está configurado' };
  try {
    const res = await fetch(`${GRAPH}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: soundJson(JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...body })),
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: sendError(data, res.status) };
    return { ok: true, messageId: data?.messages?.[0]?.id };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'WhatsApp no respondió a tiempo' : e?.message || String(e) };
  }
}

// Messenger / Instagram chats ("m…" / "i…") go through the Facebook Page; templates are WhatsApp only.
const social = (to: string) => /^[mi]\d/.test(to);
const NOT_WHATSAPP: SendResult = { ok: false, error: 'Las plantillas son solo para WhatsApp.' };

export async function sendText(to: string, text: string): Promise<SendResult> {
  if (social(to)) return (await import('@/lib/server/social')).sendSocialText(to, text);
  return send({ to, type: 'text', text: { preview_url: false, body: text.slice(0, 4096) } });
}

// A photo by link (public URL), with an optional caption. WhatsApp only.
export async function sendImage(to: string, link: string, caption?: string): Promise<SendResult> {
  if (social(to)) return { ok: false, error: 'Las fotos solo se envían por WhatsApp por ahora.' };
  return send({ to, type: 'image', image: { link, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } });
}

// Any file by link: photo, video, audio (OGG/Opus shows as a voice note) or document. WhatsApp only.
// A voice note goes to WhatsApp as an uploaded file (by id, with `voice: true`), not as a link: Meta often fails
// to fetch an OGG by link ("no pudo procesar el archivo", error 131053, after the message was accepted).
// The file comes as bytes when the caller has them (no second download); the upload is tried twice.
async function uploadAudio(source: string | Buffer, c: WaConfig, file: { mime: string; name: string } = { mime: 'audio/ogg', name: 'nota-de-voz.ogg' }): Promise<{ id?: string; error?: string }> {
  let buf: Buffer;
  try {
    if (typeof source === 'string') {
      const file = await fetch(source, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
      if (!file.ok) return { error: `no se pudo leer el audio (HTTP ${file.status})` };
      buf = Buffer.from(await file.arrayBuffer());
    } else buf = source;
  } catch (e: any) {
    return { error: e?.name === 'TimeoutError' ? 'el audio tardó demasiado en leerse' : e?.message || String(e) };
  }
  if (!buf.byteLength || buf.byteLength > 16 * 1024 * 1024) return { error: 'el audio está vacío o pesa más de 16 MB' };
  let error = '';
  for (let i = 0; i < 2; i++) {
    try {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', file.mime);
      form.append('file', new Blob([new Uint8Array(buf)], { type: file.mime }), file.name);
      const res = await fetch(`${GRAPH}/${c.phoneNumberId}/media`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}` }, body: form, signal: AbortSignal.timeout(25000), cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.id) return { id: String(data.id) };
      error = data?.error?.message || `HTTP ${res.status}`;
    } catch (e: any) {
      error = e?.name === 'TimeoutError' ? 'WhatsApp tardó demasiado en recibir el audio' : e?.message || String(e);
    }
  }
  return { error };
}
async function sendVoice(to: string, link: string, data?: Buffer): Promise<SendResult> {
  const c = await waConfig();
  if (!c) return { ok: false, error: 'WhatsApp no está configurado' };
  if (!data && !/\.ogg(\?|$)/i.test(link)) return send({ to, type: 'audio', audio: { link } }, c);
  const up = await uploadAudio(data || link, c);
  if (up.id) return send({ to, type: 'audio', audio: { id: up.id, voice: true } }, c);
  console.error('WhatsApp: no se pudo subir la nota de voz, va por enlace:', up.error);
  return send({ to, type: 'audio', audio: { link } }, c);
}

// A voice note WhatsApp couldn't process, again as a plain MP3 audio (uploaded, so Meta doesn't fetch a link).
export async function sendMp3(to: string, mp3: Buffer): Promise<SendResult> {
  const c = await waConfig();
  if (!c) return { ok: false, error: 'WhatsApp no está configurado' };
  const up = await uploadAudio(mp3, c, { mime: 'audio/mpeg', name: 'nota-de-voz.mp3' });
  if (!up.id) return { ok: false, error: up.error || 'no se pudo subir el audio' };
  return send({ to, type: 'audio', audio: { id: up.id } }, c);
}

export async function sendMedia(
  to: string,
  kind: 'image' | 'video' | 'audio' | 'document',
  link: string,
  opts: { caption?: string; filename?: string; data?: Buffer } = {},
): Promise<SendResult> {
  if (social(to)) return { ok: false, error: 'Por ahora los archivos solo se envían por WhatsApp.' };
  if (kind === 'audio') return sendVoice(to, link, opts.data);
  const caption = opts.caption ? { caption: opts.caption.slice(0, 1024) } : {};
  const filename = kind === 'document' && opts.filename ? { filename: opts.filename.slice(0, 120) } : {};
  return send({ to, type: kind, [kind]: { link, ...caption, ...filename } });
}

// An audio by link. An OGG/Opus file shows in the chat as a voice note. WhatsApp only.
export async function sendAudio(to: string, link: string): Promise<SendResult> {
  if (social(to)) return { ok: false, error: 'Las notas de voz solo se envían por WhatsApp por ahora.' };
  return sendVoice(to, link);
}

// Template params can't contain newlines, tabs or more than 4 spaces in a row.
const param = (v: string) => ({ type: 'text', text: (v || '-').replace(/[\n\t\r]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 200) || '-' });

// The store's confirmation template can be the preset (with Confirmar / Cancelar buttons) or any other approved
// template, e.g. "pedido_en_proceso" (no buttons, city before total). Its shape comes from Meta and is cached.
interface TemplateShape {
  vars: number; // {{n}} in the body
  quickReplies: number; // quick-reply buttons (they get the order id)
  replies: string[]; // their texts, in order
  imageHeader: boolean;
  body: string;
}
const shapes = new Map<string, { at: number; shape: TemplateShape | null }>();
async function templateShape(c: WaConfig, name: string, lang: string): Promise<TemplateShape | null> {
  const key = `${c.phoneNumberId}:${name}:${lang}`;
  const hit = shapes.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.shape;
  let shape: TemplateShape | null = null;
  try {
    const list = await listTemplates();
    const t = list.find((x) => x.name === name && x.language === lang) || list.find((x) => x.name === name);
    if (t) {
      const comps = t.components || [];
      const body = String(comps.find((x: any) => x.type === 'BODY')?.text || '');
      const nums = Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1]));
      const buttons = comps.find((x: any) => x.type === 'BUTTONS')?.buttons || [];
      shape = {
        vars: nums.length ? Math.max(...nums) : 0,
        quickReplies: buttons.filter((b: any) => b.type === 'QUICK_REPLY').length,
        replies: buttons.filter((b: any) => b.type === 'QUICK_REPLY').map((b: any) => String(b.text || '')),
        imageHeader: comps.some((x: any) => x.type === 'HEADER' && x.format === 'IMAGE'),
        body,
      };
    }
  } catch {
    shape = null; // Meta didn't answer: send as the preset
  }
  shapes.set(key, { at: Date.now(), shape });
  return shape;
}

type ConfirmVars = { name: string; product: string; total: string; city: string; address?: string };
type ConfirmTemplate = { name: string; lang: string } | null;

// Order confirmation template. Preset order: {{1}} name, {{2}} product, {{3}} total, {{4}} city; "pedido_en_proceso":
// name, product, city, total. Quick-reply buttons (if the template has them) carry the order id, so the reply maps
// to the exact order.
// `template`: another approved template for this send (e.g. the one chosen for Shopify orders). Its data is
// placed by the words before each {{n}} ("Hola {{1}}" = name, "de {{2}}" = product, "por" = total, "en" = city).
export async function sendConfirmTemplate(to: string, vars: ConfirmVars, orderId: string, template?: ConfirmTemplate): Promise<SendResult & { text?: string }> {
  if (social(to)) return NOT_WHATSAPP;
  const f = await fillConfirm(vars, template);
  if ('error' in f) return { ok: false, error: f.error };
  const { c, tplName, lang, shape, values, text } = f;
  const components: any[] = [];
  if (values.length) components.push({ type: 'body', parameters: values.map(param) });
  // Each button says what it does by its text: "Actualizar datos" must never cancel the order.
  const actions = shape ? buttonActions(shape.replies) : (['confirm', 'cancel'] as const);
  actions.forEach((a, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: `${a}:${orderId}` }] }));
  const result = await send({ to, type: 'template', template: { name: tplName, language: { code: lang }, components } }, c);
  return { ...result, text }; // text: what the customer reads, for the chat
}

// What the customer reads in the confirmation template, without sending it (null: Meta didn't give its text).
export async function confirmText(vars: ConfirmVars, template?: ConfirmTemplate): Promise<string | null> {
  const f = await fillConfirm(vars, template);
  return ('text' in f && f.text) || null;
}

async function fillConfirm(vars: ConfirmVars, template?: ConfirmTemplate) {
  const c = await waConfig();
  const tplName = template?.name || c?.confirmTemplate;
  if (!c || !tplName) return { error: 'Plantilla de confirmación no configurada' };
  const lang = template?.name ? template.lang || 'es' : c.templateLang || 'es';
  const shape = await templateShape(c, tplName, lang);
  if (shape?.imageHeader) return { error: `La plantilla «${tplName}» lleva foto: elige otra para confirmar pedidos.` };
  let ordered = tplName === 'pedido_en_proceso' ? [vars.name, vars.product, vars.city, vars.total] : [vars.name, vars.product, vars.total, vars.city];
  if (template?.name && shape) {
    const cells = [vars.product, vars.total, vars.city, vars.address || vars.city];
    ordered = guessVars(shape.body, shape.vars, ['Producto', 'Total', 'Ciudad', 'Dirección']).map((v) => (v.kind === 'name' ? vars.name : v.kind === 'col' ? cells[v.col] || vars.product : v.text || vars.name));
  }
  const values = shape ? ordered.slice(0, shape.vars) : ordered;
  const text = shape?.body ? shape.body.replace(/\{\{(\d+)\}\}/g, (_, i) => values[Number(i) - 1] ?? '') : undefined;
  return { c, tplName, lang, shape, values, text };
}

// What each quick-reply button of an order template does, by its text: confirm ("Confirmar", "Sí"), cancel
// ("Cancelar", "No lo quiero") or anything else = the customer wants to change something ("Actualizar datos").
export function buttonActions(texts: string[]): ('confirm' | 'cancel' | 'edit')[] {
  return texts.slice(0, 3).map((raw, i) => {
    const t = norm(raw);
    if (!t) return i === 0 ? 'confirm' : 'edit';
    if (/^(cancel|anular|no\b|ya no)/.test(t)) return 'cancel';
    if (/(actualiz|modific|cambi|correg|editar|corrijo|otro dato|datos? mal)/.test(t)) return 'edit';
    if (/^(confirm|si\b|correcto|acepto|listo|ok\b|todo bien|esta bien|de acuerdo)/.test(t) || /confirm/.test(t)) return 'confirm';
    return 'edit';
  });
}

// Appointment reminder template: {{1}} name, {{2}} service, {{3}} when, {{4}} with whom / where.
// Buttons "Confirmar cita" / "Cancelar cita" carry the appointment id.
export function sendAppointmentTemplate(to: string, t: { name: string; lang: string }, vars: [string, string, string, string], apptId: string): Promise<SendResult> {
  if (social(to)) return Promise.resolve(NOT_WHATSAPP);
  return send({
    to,
    type: 'template',
    template: {
      name: t.name,
      language: { code: t.lang || 'es' },
      components: [
        { type: 'body', parameters: vars.map(param) },
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `appt_confirm:${apptId}` }] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: `appt_cancel:${apptId}` }] },
      ],
    },
  });
}

// Abandoned-cart template ("recuperar_carrito"): {{1}} name, {{2}} products, {{3}} total, {{4}} city.
// Its buttons carry the Shopify checkout token.
export function sendCartTemplate(to: string, t: { name?: string; lang: string }, vars: string[], token: string): Promise<SendResult> {
  if (social(to)) return Promise.resolve(NOT_WHATSAPP);
  return send({
    to,
    type: 'template',
    template: {
      name: t.name || 'recuperar_carrito',
      language: { code: t.lang || 'es' },
      components: [
        { type: 'body', parameters: vars.map(param) },
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: `cart_confirm:${token}` }] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: `cart_cancel:${token}` }] },
      ],
    },
  });
}

// What the customer reads in a template (its body with the values in place, and its quick-reply buttons), for the
// chat. Null when Meta's copy of the template can't be read.
export async function templateText(t: { name: string; lang: string }, vars: string[]): Promise<string | null> {
  const c = await waConfig();
  if (!c) return null;
  const shape = await templateShape(c, t.name, t.lang || 'es');
  if (!shape?.body) return null;
  const text = shape.body.replace(/\{\{(\d+)\}\}/g, (_, i) => param(vars[Number(i) - 1] ?? '').text);
  return shape.replies.length ? `${text}\n\n${shape.replies.map((r) => `[${r}]`).join(' ')}` : text;
}

// Any approved template with body variables (its quick-reply buttons send their own text back).
export function sendTemplate(to: string, t: { name: string; lang: string }, vars: string[], headerImage?: string): Promise<SendResult> {
  if (social(to)) return Promise.resolve(NOT_WHATSAPP);
  const components: any[] = [];
  if (headerImage) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: headerImage } }] });
  if (vars.length) components.push({ type: 'body', parameters: vars.map(param) });
  return send({ to, type: 'template', template: { name: t.name, language: { code: t.lang || 'es' }, components } });
}

// Free-form message with up to 3 reply buttons (only inside the 24 h window).
export function sendButtons(to: string, body: string, buttons: { id: string; title: string }[]): Promise<SendResult> {
  if (social(to)) return sendText(to, body);
  return send({
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) },
    },
  });
}

export { formatMoney } from '@/lib/whatsapp-link';

// Meta's default "hello_world" template: works on any number, good for testing the connection.
export function sendHelloWorld(to: string): Promise<SendResult> {
  return send({ to, type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } });
}

export interface PhoneNumberInfo {
  display_phone_number?: string;
  verified_name?: string;
  name_status?: string;
  quality_rating?: string;
  code_verification_status?: string;
}

// Details of the connected number (also proves the token and the phone number ID work).
export async function phoneNumberInfo(cfg?: { token: string; phoneNumberId: string }): Promise<{ ok: true; info: PhoneNumberInfo } | { ok: false; error: string }> {
  const c = cfg ?? (await waConfig());
  if (!c) return { ok: false, error: 'WhatsApp no está configurado' };
  try {
    const fields = 'display_phone_number,verified_name,name_status,quality_rating,code_verification_status';
    const res = await fetch(`${GRAPH}/${c.phoneNumberId}?fields=${fields}`, {
      headers: { Authorization: `Bearer ${c.token}` },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message || `HTTP ${res.status}` };
    return { ok: true, info: data };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// Downloads a file the customer sent (photo, voice note…). Meta's file URL needs the token and expires in minutes,
// so the panel always goes through this with the media id.
export async function fetchMedia(mediaId: string): Promise<{ ok: true; res: Response; mime: string } | { ok: false; status: number; error: string }> {
  const c = await waConfig();
  if (!c) return { ok: false, status: 503, error: 'WhatsApp no está configurado' };
  try {
    const auth = { Authorization: `Bearer ${c.token}` };
    const meta = await fetch(`${GRAPH}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(8000), cache: 'no-store' });
    const info = await meta.json().catch(() => ({}));
    if (!meta.ok || !info?.url) return { ok: false, status: meta.status === 404 ? 404 : 502, error: info?.error?.message || 'El archivo ya no está disponible en WhatsApp.' };
    const res = await fetch(info.url, { headers: auth, signal: AbortSignal.timeout(20000), cache: 'no-store' });
    if (!res.ok || !res.body) return { ok: false, status: 502, error: `No se pudo descargar el archivo (HTTP ${res.status}).` };
    return { ok: true, res, mime: info.mime_type || res.headers.get('content-type') || 'application/octet-stream' };
  } catch (e: any) {
    return { ok: false, status: 502, error: e?.name === 'TimeoutError' ? 'WhatsApp no respondió a tiempo' : e?.message || String(e) };
  }
}

// ---------- webhook parsing ----------

export type Intent = 'confirm' | 'cancel' | 'edit' | null;

export interface InboundMessage {
  waMessageId: string;
  from: string; // E.164 digits, no plus
  profileName?: string;
  timestamp: string; // ISO
  type: string;
  text: string; // what the customer wrote or tapped
  intent: Intent;
  orderId?: string; // from a button payload like "confirm:<orderId>"
  orderNumber?: string; // "LP-12345" written in the message (e.g. the landing's pre-filled text)
  appt?: { action: 'confirm' | 'cancel'; id: string }; // tapped Confirmar cita / Cancelar cita
  cart?: { action: 'confirm' | 'cancel'; token: string }; // tapped a button on the Shopify abandoned-cart template
  phoneNumberId?: string; // the store's number that received it (routes the notice to its store)
  ad?: AdRef; // the customer wrote from a click-to-WhatsApp ad
  raw: unknown;
}

export interface StatusUpdate {
  waMessageId: string;
  recipient: string;
  status: 'sent' | 'delivered' | 'read' | 'failed' | string;
  timestamp: string;
  error?: string;
  phoneNumberId?: string;
}

const norm = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9: ]/g, '')
    .trim();

// Reads a button payload ("confirm:<id>") or a reply text ("Confirmar pedido" / "Cancelar").
// A plain "yes" in free text ("Sí", "si señor", "dale", "claro que sí 👍"). It only confirms an order when it answers
// a message that asked for the confirmation (see asksConfirmation), never on its own.
export function isPlainYes(text: string): boolean {
  const t = norm(text || '').replace(/\s+/g, ' ');
  return /^(si+|sip|sii+ ?si+|si (senor|senora|sr|sra|por favor|claro|claro que si|esta bien|todo bien|correcto|confirmo|lo confirmo|confirmado|gracias|perfecto|de una|listo|ok|dale)|claro|claro que si|claro si|dale|dale si|ok si|okey si|vale si|de una|correcto|confirmado|esta bien|perfecto si|listo si)$/.test(t);
}

// Our message asked the customer to confirm an order (the confirmation template, a retoma, or a text asking for it).
export function asksConfirmation(body: string): boolean {
  const t = norm(body || '');
  if (/(quedo|esta|fue|ha sido|queda) confirmad/.test(t)) return false; // our "ya quedó confirmado" doesn't ask anything
  return /confirm|retoma pedido|retomapedido/.test(t);
}

export function detectIntent(payload: string, text: string, isButton: boolean): { intent: Intent; orderId?: string; orderNumber?: string } {
  if (/^(appt|cart)_(confirm|cancel):/.test(payload || '')) return { intent: null }; // appointment and cart buttons (handled apart)
  const p = /^(confirm|cancel|edit):([\w-]{1,80})$/.exec(payload || '');
  if (p) {
    // Templates sent before buttons were read by their text gave the 2nd button "cancel" whatever it said:
    // a tapped "Actualizar datos" never cancels.
    if (p[1] === 'cancel' && isButton && text && buttonActions([text])[0] !== 'cancel') return { intent: 'edit', orderId: p[2] };
    return { intent: p[1] as Intent, orderId: p[2] };
  }
  // The landing's pre-filled message: "Quiero confirmar mi pedido ... *Pedido:* LP-12345 ...".
  const code = /\b(LP-\d{3,8})\b/i.exec(text || '');
  if (!isButton && code) {
    const orderNumber = code[1].toUpperCase();
    return /confirm/.test(norm(text)) ? { intent: 'confirm', orderNumber } : { intent: null, orderNumber };
  }
  const t = norm(text || payload || '');
  const confirm = ['confirmar pedido', 'confirmar', 'confirmo', 'confirm'];
  const cancel = ['cancelar', 'cancelar pedido', 'cancel'];
  if (isButton) {
    // A button without our payload (e.g. a template sent from another tool): only clear wording counts.
    if (t.startsWith('confirm')) return { intent: 'confirm' };
    if (t.startsWith('cancel')) return { intent: 'cancel' };
    if (/^(actualizar|modificar|cambiar|corregir|editar) (datos|mis datos|pedido|direccion)/.test(t)) return { intent: 'edit' };
  } else {
    // Free text only counts when it is exactly the button wording.
    if (confirm.includes(t)) return { intent: 'confirm' };
    if (cancel.includes(t)) return { intent: 'cancel' };
  }
  return { intent: null };
}

// What a message says, for the chat: its text, the button tapped or "[image] caption".
export function messageText(m: any): { text: string; payload: string; isButton: boolean } {
  let text = '';
  let payload = '';
  let isButton = false;
  switch (m.type) {
    case 'text':
      text = m.text?.body || '';
      break;
    case 'button': // quick reply on a template
      text = m.button?.text || '';
      payload = m.button?.payload || '';
      isButton = true;
      break;
    case 'interactive': {
      const r = m.interactive?.button_reply || m.interactive?.list_reply;
      text = r?.title || '';
      payload = r?.id || '';
      isButton = true;
      break;
    }
    case 'reaction':
      text = m.reaction?.emoji ? `Reaccionó ${m.reaction.emoji}` : '';
      break;
    case 'location': // shared location: readable for the team, the assistant and the order
      text = locationText(m.location) || '[location]';
      break;
    case 'unsupported':
    case 'errors':
      text = UNREADABLE_TEXT;
      break;
    default:
      text = m[m.type]?.caption ? `[${m.type}] ${m[m.type].caption}` : `[${m.type}]`;
  }
  return { text, payload, isButton };
}

export const isoTime = (ts?: string) => (ts && /^\d+$/.test(ts) ? new Date(Number(ts) * 1000).toISOString() : new Date().toISOString());

export function parseWebhook(body: any): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  if (body?.object !== 'whatsapp_business_account') return { messages, statuses };

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;
      const v = change.value || {};
      const phoneNumberId = v.metadata?.phone_number_id ? String(v.metadata.phone_number_id) : undefined;
      const names: Record<string, string> = {};
      for (const c of v.contacts || []) if (c?.wa_id) names[c.wa_id] = c.profile?.name;

      for (const m of v.messages || []) {
        if (!m?.id || !m?.from) continue;
        if (m.type === 'edit' || m.type === 'revoke') continue; // changes of an earlier message: lib/server/wa-coexist.ts
        const { text, payload, isButton } = messageText(m);
        const { intent, orderId, orderNumber } = detectIntent(payload, text, isButton);
        const ap = /^appt_(confirm|cancel):([\w-]{1,80})$/.exec(payload || '');
        const cp = /^cart_(confirm|cancel):([\w-]{1,80})$/.exec(payload || '');
        messages.push({
          waMessageId: m.id,
          from: String(m.from).replace(/\D/g, ''),
          profileName: names[m.from],
          timestamp: isoTime(m.timestamp),
          type: m.type,
          text,
          intent,
          orderId,
          orderNumber,
          ...(ap ? { appt: { action: ap[1] as 'confirm' | 'cancel', id: ap[2] } } : {}),
          ...(cp ? { cart: { action: cp[1] as 'confirm' | 'cancel', token: cp[2] } } : {}),
          phoneNumberId,
          ad: adFromReferral(m.referral, isoTime(m.timestamp)) || undefined,
          raw: m,
        });
      }

      for (const s of v.statuses || []) {
        if (!s?.id || !s?.status) continue;
        statuses.push({
          waMessageId: s.id,
          recipient: String(s.recipient_id || '').replace(/\D/g, ''),
          status: s.status,
          timestamp: isoTime(s.timestamp),
          error: s.errors?.[0] ? explainWaError([s.errors[0].title || s.errors[0].message, s.errors[0].error_data?.details].filter(Boolean).join(': '), Number(s.errors[0].code) || null) : undefined,
          phoneNumberId,
        });
      }
    }
  }
  return { messages, statuses };
}

// WhatsApp only allows free text within 24 h of the customer's last message.
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
export function insideServiceWindow(lastInboundAt?: string | null): boolean {
  return Boolean(lastInboundAt && Date.now() - new Date(lastInboundAt).getTime() < SERVICE_WINDOW_MS);
}

// A location the customer shared: "📍 Ubicación: Casa, Calle 10 # 5-20 · https://maps.google.com/?q=4.6,-74.08".
export function locationText(l: any): string {
  const lat = Number(l?.latitude);
  const lng = Number(l?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  const place = [l?.name, l?.address].map((v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 150)).filter(Boolean).join(', ');
  return `📍 Ubicación${place ? `: ${place}` : ''} · https://maps.google.com/?q=${lat},${lng}`;
}

// ---------- message templates (needs the WhatsApp Business Account id) ----------

export interface WaTemplate {
  id: string;
  name: string;
  language: string;
  status: string; // APPROVED, PENDING, REJECTED, PAUSED, DISABLED
  category: string;
  rejected_reason?: string;
  components?: any[];
}

export async function listTemplates(): Promise<WaTemplate[]> {
  const c = await waConfig();
  if (!c) throw new Error('Conecta WhatsApp primero.');
  if (!c.wabaId) throw new Error('Falta el identificador de la cuenta de WhatsApp Business (WABA ID) en la conexión.');
  const res = await fetch(`${GRAPH}/${c.wabaId}/message_templates?fields=id,name,language,status,category,rejected_reason,components&limit=100`, {
    headers: { Authorization: `Bearer ${c.token}` },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(graphError(data, res.status));
  return (data.data || []) as WaTemplate[];
}

export async function createTemplate(t: { name: string; language: string; category: 'UTILITY' | 'MARKETING'; body: string; examples: string[]; buttons: string[]; headerImageHandle?: string }) {
  const c = await waConfig();
  if (!c) throw new Error('Conecta WhatsApp primero.');
  if (!c.wabaId) throw new Error('Falta el identificador de la cuenta de WhatsApp Business (WABA ID) en la conexión.');
  const components: any[] = [{ type: 'BODY', text: t.body, ...(t.examples.length ? { example: { body_text: [t.examples] } } : {}) }];
  // Photo on top (e.g. the shipping label): Meta reviews it with a sample image (an upload handle).
  if (t.headerImageHandle) components.unshift({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [t.headerImageHandle] } });
  if (t.buttons.length) components.push({ type: 'BUTTONS', buttons: t.buttons.map((text) => ({ type: 'QUICK_REPLY', text })) });
  const res = await fetch(`${GRAPH}/${c.wabaId}/message_templates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
    body: JSON.stringify({ name: t.name, language: t.language, category: t.category, components }),
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.error_user_msg || graphError(data, res.status));
  return data as { id: string; status: string; category: string };
}

export async function deleteTemplate(name: string) {
  const c = await waConfig();
  if (!c?.wabaId) throw new Error('Conecta WhatsApp primero.');
  const res = await fetch(`${GRAPH}/${c.wabaId}/message_templates?name=${encodeURIComponent(name)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${c.token}` },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(graphError(data, res.status));
}

// ---------- number health and messaging limits ----------

// How many different customers the number may start conversations with (templates) in a rolling 24 h.
export const LIMIT_TIERS: Record<string, number | null> = {
  TIER_50: 50,
  TIER_250: 250,
  TIER_1K: 1000,
  TIER_2K: 2000,
  TIER_10K: 10000,
  TIER_100K: 100000,
  TIER_UNLIMITED: null, // no limit
};

// TIER_2K → 2000, TIER_UNLIMITED → null; anything unreadable → undefined.
export function tierLimit(tier: string | null): number | null | undefined {
  if (!tier) return undefined;
  if (tier in LIMIT_TIERS) return LIMIT_TIERS[tier];
  if (/UNLIMITED/i.test(tier)) return null;
  const m = /TIER_(\d+)(K)?/i.exec(tier);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : undefined;
}

export interface NumberHealth {
  displayPhone: string | null;
  verifiedName: string | null;
  nameStatus: string | null;
  quality: string | null; // GREEN | YELLOW | RED | UNKNOWN
  tier: string | null; // TIER_250…
  limit: number | null | undefined; // undefined = unknown, null = unlimited
  throughput: string | null; // STANDARD | HIGH
  status: string | null; // CONNECTED, FLAGGED, RESTRICTED…
  // Meta's own answer to "can this number send?" (health_status): AVAILABLE | LIMITED | BLOCKED, with its reasons.
  canSend: string | null;
  sendProblems: { where: string; code: number | null; text: string; solution: string | null; kind?: 'payment' | 'verification' }[];
  callingOnly?: boolean;
  // Permissions of the connection's token (null = Meta didn't say, e.g. some business tokens).
  permissions: string[] | null;
}

// Meta adds and renames fields over time: the extra ones are asked separately so a missing field never
// breaks the basic check.
export async function numberHealth(): Promise<{ ok: true; health: NumberHealth } | { ok: false; error: string }> {
  const c = await waConfig();
  if (!c) return { ok: false, error: 'WhatsApp no está conectado.' };
  const get = async (fields: string) => {
    const res = await fetch(`${GRAPH}/${c.phoneNumberId}?fields=${fields}`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(8000), cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(graphError(data, res.status));
    return data as Record<string, any>;
  };
  try {
    const basic = await get('display_phone_number,verified_name,name_status,quality_rating');
    const extra = await get('throughput,status').catch(() => ({}) as Record<string, any>);
    // Meta replaced messaging_limit_tier with whatsapp_business_manager_messaging_limit (limits now belong to
    // the business portfolio). Ask the new field first and fall back to the old one.
    const tierOf = (v: any): string | null => (typeof v === 'string' && v ? v : typeof v?.tier === 'string' ? v.tier : null);
    const now = await get('whatsapp_business_manager_messaging_limit').catch(() => ({}) as Record<string, any>);
    let tier = tierOf(now.whatsapp_business_manager_messaging_limit);
    if (!tier) tier = tierOf((await get('messaging_limit_tier').catch(() => ({}) as Record<string, any>)).messaging_limit_tier);
    const hs = await get('health_status').catch(() => ({}) as Record<string, any>);
    const entities: any[] = Array.isArray(hs.health_status?.entities) ? hs.health_status.entities : [];
    const WHERE: Record<string, string> = { PHONE_NUMBER: 'Número', WABA: 'Cuenta de WhatsApp', BUSINESS: 'Portafolio de Meta', APP: 'App de Meta', MESSAGE_TEMPLATE: 'Plantilla' };
    const allProblems = entities.flatMap((e) => (Array.isArray(e.errors) ? e.errors : []));
    const isCalling = (x: any) => /\b(SIP|calling)\b/i.test(String(x.error_description || '')) || (Number(x.error_code) >= 138000 && Number(x.error_code) < 139000);
    const callingOnly = allProblems.length > 0 && allProblems.every(isCalling);
    const sendProblems = entities
      .flatMap((e) =>
        (Array.isArray(e.errors) ? e.errors : []).map((x: any) => ({
          where: WHERE[e.entity_type] || String(e.entity_type || ''),
          code: Number(x.error_code) || null,
          text: String(x.error_description || ''),
          solution: x.possible_solution ? String(x.possible_solution) : null,
        })),
      )
      // WhatsApp *calling* (voice calls over SIP) isn't used by Konnexa: those notices don't affect messages.
      .filter((p) => !(/\b(SIP|calling)\b/i.test(p.text) || (p.code && p.code >= 138000 && p.code < 139000)))
      .map((p) =>
        // Payment method missing or failing: replies still go out, messages the store starts (templates) don't.
        p.code === 141006 || /payment method/i.test(p.text)
          ? {
              ...p,
              kind: 'payment' as const,
              text: 'Hay un problema con el método de pago de la cuenta de WhatsApp. Puedes responder a los clientes que te escriben, pero no escribir primero con plantillas (confirmaciones, guías, carritos).',
              solution:
                'En business.facebook.com → WhatsApp Manager → tu cuenta de WhatsApp → Configuración de la cuenta → Método de pago (o Facturación y pagos), agrega una tarjeta que acepte compras internacionales en línea.',
            }
          : // The store's portfolio isn't verified: Meta may say BLOCKED for it although the number is connected and replies go out.
            /business verification/i.test(p.text)
            ? {
                ...p,
                kind: 'verification' as const,
                text: 'El negocio dueño de este número no está verificado en Meta. Puedes responder a los clientes que te escriben; Meta puede limitar los mensajes que envías primero (plantillas).',
                solution: 'En business.facebook.com → Configuración del negocio → Centro de seguridad, inicia la verificación con los documentos de la empresa.',
              }
            : p,
      );
    // System-user tokens list their permissions; business integration tokens may not answer.
    const perms = await fetch(`${GRAPH}/me/permissions`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(8000), cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()).data as any[]) : null))
      .catch(() => null);
    const permissions = Array.isArray(perms) ? perms.filter((p) => p.status === 'granted').map((p) => String(p.permission)) : null;
    return {
      ok: true,
      health: {
        displayPhone: basic.display_phone_number || null,
        verifiedName: basic.verified_name || null,
        nameStatus: basic.name_status || null,
        quality: basic.quality_rating || null,
        tier,
        limit: tierLimit(tier),
        throughput: extra.throughput?.level || null,
        status: extra.status || null,
        canSend: hs.health_status?.can_send_message || null,
        callingOnly, // every notice Meta gave is about WhatsApp calling (not messages)
        sendProblems,
        permissions,
      },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}
