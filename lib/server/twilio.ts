// Phone calls by a person (asesor) from the browser, through the store's Twilio account.
// Connecting: the store gives its Account SID, Auth Token and the number customers will see; Konnexa creates an
// API key and a TwiML App in that account. Calling: the browser gets a short-lived token (Voice SDK), Twilio asks
// /api/voice/twilio/<org>/twiml what to do and Konnexa answers "dial this customer from the store's number".
// When the call ends Twilio tells /done and the call is noted in the customer's chat (internal notes).
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { decrypt } from '@/lib/server/secrets';
import { storedIntegrations } from '@/lib/server/integrations';

export interface TwilioStored {
  accountSid: string;
  authToken: string; // encrypted
  apiKeySid: string;
  apiKeySecret: string; // encrypted
  appSid: string; // TwiML App whose voice URL is Konnexa's
  callerId: string; // E.164 shown to the customer (+57…)
  voiceUrl: string; // the TwiML App's voice URL (Twilio signs its requests with it)
  connectedAt: string;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  apiKeySid: string;
  apiKeySecret: string;
  appSid: string;
  callerId: string;
  voiceUrl: string;
}

export class TwilioError extends Error {}

const API = 'https://api.twilio.com/2010-04-01';

export async function twilioConfig(orgId: string): Promise<TwilioConfig | null> {
  const s = (await storedIntegrations(orgId)).twilio;
  if (!s) return null;
  const authToken = decrypt(s.authToken);
  const apiKeySecret = decrypt(s.apiKeySecret);
  if (!authToken || !apiKeySecret || !s.appSid || !s.callerId) return null;
  return { accountSid: s.accountSid, authToken, apiKeySid: s.apiKeySid, apiKeySecret, appSid: s.appSid, callerId: s.callerId, voiceUrl: s.voiceUrl };
}

// Twilio REST with the account's own credentials (form-encoded, like Twilio expects).
export async function twilioApi<T = any>(sid: string, token: string, path: string, form?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API}/Accounts/${sid}${path}`, {
    method: form ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new TwilioError('Twilio no aceptó el Account SID o el Auth Token: revísalos en console.twilio.com.');
  if (!res.ok) throw new TwilioError(`Twilio: ${data?.message || `error ${res.status}`}`);
  return data as T;
}

// Numbers the account can show as caller: its own Twilio numbers and the verified ones (e.g. the store's cell phone).
export async function callerOptions(sid: string, token: string): Promise<{ number: string; label: string }[]> {
  const [own, verified] = await Promise.all([
    twilioApi<{ incoming_phone_numbers?: any[] }>(sid, token, '/IncomingPhoneNumbers.json?PageSize=50'),
    twilioApi<{ outgoing_caller_ids?: any[] }>(sid, token, '/OutgoingCallerIds.json?PageSize=50'),
  ]);
  const out: { number: string; label: string }[] = [];
  for (const n of own.incoming_phone_numbers || []) if (n?.phone_number) out.push({ number: n.phone_number, label: `${n.phone_number} · número de Twilio` });
  for (const n of verified.outgoing_caller_ids || [])
    if (n?.phone_number && !out.some((o) => o.number === n.phone_number)) out.push({ number: n.phone_number, label: `${n.phone_number} · número verificado${n.friendly_name && n.friendly_name !== n.phone_number ? ` (${n.friendly_name})` : ''}` });
  return out;
}

// API key (signs the browser tokens) and TwiML App (where Twilio asks what to dial) in the store's account.
export async function createVoiceSetup(sid: string, token: string, voiceUrl: string): Promise<{ apiKeySid: string; apiKeySecret: string; appSid: string }> {
  const key = await twilioApi<{ sid: string; secret: string }>(sid, token, '/Keys.json', { FriendlyName: 'Konnexa llamadas' });
  const app = await twilioApi<{ sid: string }>(sid, token, '/Applications.json', { FriendlyName: 'Konnexa llamadas', VoiceUrl: voiceUrl, VoiceMethod: 'POST' });
  return { apiKeySid: key.sid, apiKeySecret: key.secret, appSid: app.sid };
}

export async function updateVoiceUrl(c: TwilioConfig, voiceUrl: string) {
  await twilioApi(c.accountSid, c.authToken, `/Applications/${c.appSid}.json`, { VoiceUrl: voiceUrl, VoiceMethod: 'POST' });
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

// Access token for the Voice SDK in the browser (outgoing calls only), valid one hour.
export function voiceToken(c: TwilioConfig, identity: string, ttlSeconds = 3600): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' };
  const payload = {
    jti: `${c.apiKeySid}-${now}-${randomUUID().slice(0, 8)}`,
    iss: c.apiKeySid,
    sub: c.accountSid,
    iat: now,
    nbf: now - 5,
    exp: now + ttlSeconds,
    grants: { identity, voice: { outgoing: { application_sid: c.appSid } } },
  };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${body}.${b64url(createHmac('sha256', c.apiKeySecret).update(body).digest())}`;
}

// X-Twilio-Signature: HMAC-SHA1 of the full URL plus the POST fields sorted by name, with the Auth Token.
export function twilioSignatureOk(authToken: string, url: string, params: Record<string, string>, signature: string | null): boolean {
  if (!signature) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  const expected = createHmac('sha1', authToken).update(Buffer.from(data, 'utf-8')).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function twiml(inner: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
}

export function dialTwiml(callerId: string, to: string, actionUrl: string) {
  return twiml(`<Dial callerId="${xml(callerId)}" answerOnBridge="true" timeout="40" action="${xml(actionUrl)}" method="POST"><Number>${xml(to)}</Number></Dial>`);
}

export function sayTwiml(text: string) {
  return twiml(`<Say language="es-MX">${xml(text)}</Say><Hangup/>`);
}

// "+573001234567" from a chat id or phone in E.164 digits.
export const e164 = (digits: string) => {
  const d = (digits || '').replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
};

const OUTCOME: Record<string, string> = {
  completed: 'contestó',
  answered: 'contestó',
  'no-answer': 'no contestó',
  busy: 'ocupado',
  failed: 'no se pudo llamar',
  canceled: 'colgaste antes de que contestara',
};

// "📞 Llamada de Ana: contestó · 2 min 31 s"
export function callNote(agent: string, status: string, seconds: number) {
  const out = OUTCOME[status] || status || 'terminó';
  const dur = seconds > 0 ? ` · ${seconds >= 60 ? `${Math.floor(seconds / 60)} min ` : ''}${seconds % 60} s` : '';
  return `📞 Llamada${agent ? ` de ${agent}` : ''}: ${out}${status === 'completed' || status === 'answered' ? dur : ''}.`;
}
