// Phone calls by a person (asesor) through the store's Zadarma account (cheaper than Twilio for Colombia).
// Connecting: the store pastes its API key and secret (my.zadarma.com → Configuración → API) and picks the SIP line
// its team answers on. Calling ("Llamar"): Konnexa asks Zadarma for a callback — Zadarma first rings that SIP line
// (Zadarma's web phone opened inside Konnexa, or the Zadarma app on the phone) and, when the advisor answers, dials
// the customer showing the line's caller ID. When the call ends Zadarma tells /api/voice/zadarma/<org> (only with
// its PBX) and the result is noted in the customer's chat.
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { decrypt } from '@/lib/server/secrets';
import { storedIntegrations } from '@/lib/server/integrations';

export interface ZadarmaStored {
  key: string;
  secret: string; // encrypted
  sip: string; // SIP login (or PBX extension "123456-100") that answers first
  sipLabel: string;
  notifyUrl?: string; // where Zadarma reports finished calls (set when the account has a PBX)
  connectedAt: string;
}

export interface ZadarmaConfig {
  key: string;
  secret: string;
  sip: string;
  sipLabel: string;
  notifyUrl?: string;
}

export class ZadarmaError extends Error {}

const API = 'https://api.zadarma.com';

export async function zadarmaConfig(orgId: string): Promise<ZadarmaConfig | null> {
  const s = (await storedIntegrations(orgId)).zadarma;
  if (!s) return null;
  const secret = decrypt(s.secret);
  if (!s.key || !secret || !s.sip) return null;
  return { key: s.key, secret, sip: s.sip, sipLabel: s.sipLabel, notifyUrl: s.notifyUrl };
}

// PHP's http_build_query (RFC 1738): what Zadarma signs. Spaces as "+", everything but letters, digits and -_. escaped.
const phpEncode = (v: string) =>
  encodeURIComponent(v)
    .replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%20/g, '+');

export function paramsString(params: Record<string, string>) {
  return Object.keys(params)
    .sort()
    .map((k) => `${phpEncode(k)}=${phpEncode(params[k])}`)
    .join('&');
}

// Authorization: "<key>:" + base64( hex( HMAC-SHA1(secret, method + params + md5(params)) ) ) — base64 of the hex text,
// as Zadarma's own clients do.
export function zadarmaSign(secret: string, method: string, query: string) {
  const md5 = createHash('md5').update(query).digest('hex');
  const hex = createHmac('sha1', secret).update(method + query + md5).digest('hex');
  return Buffer.from(hex).toString('base64');
}

export async function zadarmaApi<T = any>(key: string, secret: string, method: string, params: Record<string, string> = {}, httpMethod: 'GET' | 'POST' | 'PUT' = 'GET'): Promise<T> {
  const query = paramsString({ ...params, format: 'json' });
  const get = httpMethod === 'GET';
  const res = await fetch(`${API}${method}${get ? `?${query}` : ''}`, {
    method: httpMethod,
    headers: { Authorization: `${key}:${zadarmaSign(secret, method, query)}`, ...(get ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }) },
    body: get ? undefined : query,
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  const data: any = await res.json().catch(() => ({}));
  if (res.status === 401 || /not authorized|wrong key|signature/i.test(String(data?.message || ''))) throw new ZadarmaError('Zadarma no aceptó la clave o el secreto de la API: revísalos en my.zadarma.com → Configuración → API.');
  if (res.status === 429) throw new ZadarmaError('Zadarma pidió esperar un momento (demasiadas solicitudes). Intenta de nuevo en un minuto.');
  if (!res.ok || data?.status !== 'success') throw new ZadarmaError(`Zadarma: ${data?.message || `error ${res.status}`}`);
  return data as T;
}

export interface SipOption {
  sip: string;
  label: string;
}

// The lines that can answer first: the account's SIP numbers and, with the PBX, its extensions.
export async function sipOptions(key: string, secret: string): Promise<SipOption[]> {
  const out: SipOption[] = [];
  const sips = await zadarmaApi<{ sips?: { id: string; display_name?: string }[] }>(key, secret, '/v1/sip/');
  for (const s of sips.sips || []) if (s?.id) out.push({ sip: String(s.id), label: `${s.id}${s.display_name ? ` · ${s.display_name}` : ''}` });
  try {
    const pbx = await zadarmaApi<{ pbx_id?: number | string; numbers?: (number | string)[] }>(key, secret, '/v1/pbx/internal/');
    for (const n of pbx.numbers || []) if (pbx.pbx_id) out.push({ sip: `${pbx.pbx_id}-${n}`, label: `${pbx.pbx_id}-${n} · extensión de la central` });
  } catch {
    // No PBX: only the SIP numbers.
  }
  return out;
}

export async function balance(key: string, secret: string): Promise<string | null> {
  try {
    const b = await zadarmaApi<{ balance?: number; currency?: string }>(key, secret, '/v1/info/balance/');
    return typeof b.balance === 'number' ? `${b.balance.toFixed(2)} ${b.currency || 'USD'}` : null;
  } catch {
    return null;
  }
}

// Key for Zadarma's web phone inside Konnexa (valid 72 h).
export async function webPhoneKey(c: ZadarmaConfig): Promise<string> {
  const d = await zadarmaApi<{ key?: string }>(c.key, c.secret, '/v1/webrtc/get_key/', { sip: c.sip });
  if (!d.key) throw new ZadarmaError('Zadarma no entregó la llave del teléfono web.');
  return String(d.key);
}

// Ring the team's line first; when it answers, Zadarma dials the customer (digits with country code).
export async function callback(c: ZadarmaConfig, to: string) {
  await zadarmaApi(c.key, c.secret, '/v1/request/callback/', { from: c.sip, to, sip: c.sip });
}

// Best effort, when connecting: allow Konnexa's address in the web phone and have finished calls reported here.
export async function prepareAccount(key: string, secret: string, host: string, notifyUrl: string): Promise<{ notify: boolean }> {
  await zadarmaApi(key, secret, '/v1/webrtc/domain/', { domain: host }, 'POST').catch(() => zadarmaApi(key, secret, '/v1/webrtc/create/', { domain: host }, 'POST').catch(() => null));
  try {
    await zadarmaApi(key, secret, '/v1/pbx/callinfo/url/', { url: notifyUrl }, 'POST');
    await zadarmaApi(key, secret, '/v1/pbx/callinfo/notifications/', { notify_out_end: 'true' }, 'POST');
    return { notify: true };
  } catch {
    return { notify: false };
  }
}

// Zadarma's "Signature" header on call notifications: base64(hex(HMAC-SHA1(secret, fields joined))).
export function notifySignatureOk(secret: string, data: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(createHmac('sha1', secret).update(data).digest('hex')).toString('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const OUTCOME: Record<string, string> = {
  answered: 'contestó',
  busy: 'ocupado',
  cancel: 'se colgó antes de que contestara',
  'no answer': 'no contestó',
  failed: 'no se pudo llamar',
  'call failed': 'no se pudo llamar',
  'no money': 'sin saldo en Zadarma',
  'no money, no limit': 'sin saldo en Zadarma',
  'unallocated number': 'el número no existe',
};

// "📞 Llamada: contestó · 2 min 31 s."
export function resultNote(disposition: string, seconds: number) {
  const out = OUTCOME[disposition] || disposition || 'terminó';
  const dur = disposition === 'answered' && seconds > 0 ? ` · ${seconds >= 60 ? `${Math.floor(seconds / 60)} min ` : ''}${seconds % 60} s` : '';
  return `📞 Resultado de la llamada: ${out}${dur}.`;
}

export const startNote = (agent: string) => `📞 ${agent || 'Un asesor'} llamó a este cliente desde Konnexa.`;
