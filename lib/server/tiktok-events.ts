// TikTok Events API (server-side events). Server-only: uses the Events API access token.
// Sends the same event_id as the browser pixel so TikTok deduplicates them.
import { createHash } from 'crypto';
import { normalizePhone } from '@/lib/phone';
import type { ServerPixel } from '@/lib/server/pixels';

export const TIKTOK_PIXEL_RE = /^[A-Z0-9]{15,30}$/;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

// Browser data saved with a landing order, so a later Purchase still matches the ad click.
export interface TiktokClient {
  ip?: string;
  userAgent?: string;
  ttp?: string; // _ttp cookie set by the TikTok pixel
  ttclid?: string; // click id TikTok adds to the ad's link
  url?: string;
}

export interface TiktokEvent {
  event: 'Purchase' | 'SubmitForm';
  pixel: Pick<ServerPixel, 'pixelId' | 'token' | 'testCode'>;
  eventId: string;
  value: number;
  currency: string;
  contentId: string;
  contentName: string;
  quantity: number;
  phone: string;
  country?: string;
  client: TiktokClient;
}

export async function sendTiktokEvent(p: TiktokEvent): Promise<{ ok: boolean; error?: string }> {
  const { pixelId, token, testCode } = p.pixel;
  if (!token || !TIKTOK_PIXEL_RE.test(pixelId || '')) return { ok: false, error: 'TikTok no configurado' };

  const digits = normalizePhone(p.phone, p.country);
  const user: Record<string, string | undefined> = {
    phone: digits ? sha256(`+${digits}`) : undefined, // E.164, hashed
    external_id: digits ? sha256(digits) : undefined,
    ttclid: p.client.ttclid || undefined,
    ttp: p.client.ttp || undefined,
    ip: p.client.ip || undefined,
    user_agent: p.client.userAgent || undefined,
  };
  Object.keys(user).forEach((k) => user[k] === undefined && delete user[k]);

  const body: Record<string, unknown> = {
    event_source: 'web',
    event_source_id: pixelId,
    data: [
      {
        event: p.event,
        event_time: Math.floor(Date.now() / 1000),
        event_id: p.eventId,
        user,
        page: p.client.url ? { url: p.client.url } : undefined,
        properties: {
          currency: p.currency,
          value: p.value,
          content_type: 'product',
          contents: [{ content_id: p.contentId, content_name: p.contentName, quantity: p.quantity }],
        },
      },
    ],
  };
  if (testCode) body.test_event_code = testCode;
  return post(token, body);
}

// One visit marked with the "Test events" code of TikTok's Events Manager.
export async function sendTiktokTest(p: { pixelId: string; token: string; code: string; url: string; userAgent: string }) {
  return post(p.token, {
    event_source: 'web',
    event_source_id: p.pixelId,
    test_event_code: p.code,
    data: [
      {
        event: 'ViewContent',
        event_time: Math.floor(Date.now() / 1000),
        event_id: `test-${Date.now()}`,
        user: { user_agent: p.userAgent, external_id: sha256('konnexa-test') },
        page: { url: p.url },
        properties: { content_type: 'product', contents: [{ content_id: 'prueba', content_name: 'Prueba de Konnexa', quantity: 1 }] },
      },
    ],
  });
}

async function post(token: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('https://business-api.tiktok.com/open_api/v1.3/event/track/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Access-Token': token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.message || `HTTP ${res.status}` };
    if (data?.code !== 0) return { ok: false, error: data?.message || `Código ${data?.code}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'TikTok no respondió a tiempo' : e?.message || String(e) };
  }
}
