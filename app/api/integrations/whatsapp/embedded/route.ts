import { NextRequest } from 'next/server';
import { randomInt } from 'crypto';
import { seal, updateIntegrations, waConfig } from '@/lib/server/integrations';
import { phoneNumberInfo, GRAPH_VERSION } from '@/lib/server/whatsapp';
import { randomToken } from '@/lib/server/secrets';
import { Forbidden, assertNumberFree, graphGet, graphPost, requireManager } from '@/lib/server/integrations-api';
import { requestSync } from '@/lib/server/wa-coexist';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const env = (k: string) => (process.env[k] || '').trim();

// Finishes "Conectar con Facebook" (Meta Embedded Signup, for Tech Providers).
// Body: { code, phoneNumberId?, wabaId?, coexist? } from the Facebook popup. If the popup's session message didn't arrive,
// the WhatsApp account comes from the token's granted assets and the number from that account.
// 1) exchanges the code for the store's business token, 2) subscribes the platform app to the store's
// WhatsApp account (its notices then reach /api/whatsapp/webhook), 3) registers the number for the Cloud API.
// coexist: the number stays in the WhatsApp Business app of the store's phone (it scanned a QR). It is already
// registered (registering it again could take it off the phone); instead, its contacts and chats are requested.
const onPhone = (token: string, id: string) =>
  graphGet(`${id}?fields=is_on_biz_app,platform_type`, token)
    .then((d) => d?.is_on_biz_app === true)
    .catch(() => false);

const timedOut = (e: any) => e?.name === 'TimeoutError' || e?.name === 'AbortError';

// Turns the number on in the Cloud API. The first time Meta can take well over 10 s, and it may finish even when the
// answer never arrives: on an error, what counts is whether the number ended up connected.
async function registerNumber(token: string, id: string) {
  try {
    await graphPost(`${id}/register`, token, { messaging_product: 'whatsapp', pin: String(randomInt(100000, 999999)) }, 30000);
  } catch (e: any) {
    if (/already registered|registrad/i.test(e.message)) return;
    console.error('Registro del número', e?.message);
    for (let i = 0; i < (timedOut(e) ? 3 : 1); i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000));
      const d = await graphGet(`${id}?fields=status,platform_type`, token).catch(() => null);
      if (d?.status === 'CONNECTED' && d?.platform_type === 'CLOUD_API') return;
    }
    throw e;
  }
}

// The WhatsApp accounts the person shared (debug_token's granular scopes) and, in them, the one number to use.
async function numberFromGrant(token: string, appId: string, appSecret: string, wabaId: string, coexist: boolean): Promise<{ phoneNumberId: string; wabaId: string } | { error: string }> {
  let wabas = wabaId ? [wabaId] : [];
  if (!wabas.length) {
    const dbg = await graphGet(`debug_token?input_token=${encodeURIComponent(token)}`, `${appId}|${appSecret}`).catch(() => null);
    const scopes: any[] = dbg?.data?.granular_scopes || [];
    const ids = scopes.filter((g) => /^whatsapp_business_(management|messaging)$/.test(g.scope)).flatMap((g) => g.target_ids || []);
    wabas = Array.from(new Set(ids.map(String)));
  }
  if (!wabas.length) return { error: 'No elegiste ninguna cuenta de WhatsApp en la ventana de Facebook. Vuelve a intentarlo y termina todos los pasos.' };
  const numbers: { id: string; waba: string; phone: string }[] = [];
  for (const w of wabas.slice(0, 10)) {
    const list = await graphGet(`${w}/phone_numbers?fields=id,display_phone_number&limit=100`, token).catch(() => null);
    for (const n of list?.data || []) numbers.push({ id: String(n.id), waba: w, phone: String(n.display_phone_number || n.id) });
  }
  if (!numbers.length) return { error: 'La cuenta de WhatsApp que elegiste no tiene números. Agrega el número en la ventana de Facebook y vuelve a intentarlo.' };
  if (numbers.length > 1 && coexist) {
    const inApp = await Promise.all(numbers.slice(0, 20).map((n) => onPhone(token, n.id)));
    const only = numbers.filter((_, i) => inApp[i]);
    if (only.length === 1) return { phoneNumberId: only[0].id, wabaId: only[0].waba };
  }
  if (numbers.length > 1)
    return { error: `Facebook no indicó cuál número elegiste y esa cuenta tiene varios (${numbers.map((n) => n.phone).join(', ')}). Vuelve a intentarlo y termina todos los pasos de la ventana.` };
  return { phoneNumberId: numbers[0].id, wabaId: numbers[0].waba };
}

export async function POST(req: NextRequest) {
  try {
    await requireManager();
    const appId = env('META_APP_ID');
    const appSecret = env('META_APP_SECRET');
    if (!appId || !appSecret || !env('META_ES_CONFIG_ID')) return fail('La conexión con Facebook aún no está habilitada en esta plataforma.', 503);
    const b = await req.json().catch(() => ({}));
    const code = String(b.code || '');
    let phoneNumberId = String(b.phoneNumberId || '').replace(/\D/g, '');
    let wabaId = String(b.wabaId || '').replace(/\D/g, '');
    const finishedOnPhone = b.coexist === true;
    if (!code) return fail('Facebook no devolvió la autorización. Vuelve a intentarlo.');

    const tokenRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?client_id=${encodeURIComponent(appId)}&client_secret=${encodeURIComponent(appSecret)}&code=${encodeURIComponent(code)}`,
      { signal: AbortSignal.timeout(15000), cache: 'no-store' },
    );
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) return fail(`Meta no entregó el acceso: ${tokenData?.error?.message || `HTTP ${tokenRes.status}`}`, 502);
    const token = String(tokenData.access_token);

    if (!phoneNumberId) {
      const picked = await numberFromGrant(token, appId, appSecret, wabaId, finishedOnPhone);
      if ('error' in picked) return fail(picked.error);
      phoneNumberId = picked.phoneNumberId;
      wabaId = picked.wabaId;
    }
    if (!wabaId) return fail('Facebook no devolvió la cuenta de WhatsApp. Vuelve a intentarlo y termina todos los pasos.');
    await assertNumberFree(phoneNumberId);

    // Subscribing twice is harmless: a slow answer is asked again.
    await graphPost(`${wabaId}/subscribed_apps`, token, {}).catch((e) => {
      if (!timedOut(e)) throw e;
      return graphPost(`${wabaId}/subscribed_apps`, token, {});
    });
    const coexist = finishedOnPhone || (await onPhone(token, phoneNumberId));
    if (!coexist) await registerNumber(token, phoneNumberId);
    const info = await phoneNumberInfo({ token, phoneNumberId });
    await updateIntegrations((s) => ({
      ...s,
      whatsapp: {
        mode: 'embedded',
        phoneNumberId,
        wabaId,
        displayPhone: info.ok ? info.info.display_phone_number || null : null,
        token: seal(token),
        appSecret: null,
        verifyToken: s.whatsapp?.verifyToken || randomToken(),
        confirmTemplate: s.whatsapp?.confirmTemplate || null,
        templateLang: s.whatsapp?.templateLang || 'es',
        ...(coexist ? { coexist: true } : {}),
        connectedAt: new Date().toISOString(),
      },
    }));
    if (coexist) await requestSync(token, phoneNumberId, true).catch((e) => console.error('Chats del celular', e));
    return ok({ displayPhone: info.ok ? info.info.display_phone_number : null, coexist });
  } catch (e: any) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    if (e?.status === 401) return failFrom(e);
    if (timedOut(e)) return fail('Meta tardó demasiado en responder. Espera un minuto y toca otra vez «Conectar con Facebook» con el mismo número.', 504);
    return fail(`No se pudo terminar la conexión: ${e?.message || e}`, 502);
  }
}

// "Volver a pedir los chats": the request for the phone's contacts and earlier chats failed (only in the first 24 h).
export async function PUT() {
  try {
    await requireManager();
    const wa = await waConfig();
    if (!wa?.coexist) return fail('Este número no está en el celular.');
    await requestSync(wa.token, wa.phoneNumberId, false);
    return ok();
  } catch (e: any) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    if (e?.userFacing) return fail(e.message);
    return failFrom(e);
  }
}
