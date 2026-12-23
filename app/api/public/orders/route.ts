import { AD_ID_RE } from '@/lib/ads';
import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled, createOrder, getPublicLandingWithOrg, patchOrderData } from '@/lib/server/db';
import { runWithOrg } from '@/lib/server/tenant';
import { sendCapiPurchase } from '@/lib/server/meta-capi';
import { formEvents, summary, type CapiClient } from '@/lib/server/conversions';
import { serverPixels } from '@/lib/server/pixels';
import type { PixelEvent } from '@/lib/pixels';
import { sendTiktokEvent, type TiktokClient } from '@/lib/server/tiktok-events';
import { confirmTemplateEnabled } from '@/lib/server/whatsapp';
import { sendOrderConfirmation } from '@/lib/server/wa-actions';
import { getWaSettings } from '@/lib/server/wa-store';
import { onNewOrder } from '@/lib/server/voice-actions';
import type { LandingPageConfig, OrderItem } from '@/lib/types';
import { extraFor, withExtra } from '@/lib/extra-offer';
import { serverOrderErrors } from '@/lib/order-form';

export const dynamic = 'force-dynamic';

const clean = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

// Public endpoint used by landing pages to place cash-on-delivery orders.
// Price and product come from the stored landing, never from the browser.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    const b = await req.json();
    const found = await getPublicLandingWithOrg(clean(b.landingId, 120));
    if (!found) return NextResponse.json({ success: false, error: 'Landing no encontrada.' }, { status: 404 });
    // Everything below (order, WhatsApp, calls) belongs to the landing's account.
    return await runWithOrg(found.orgId, () => placeOrder(req, b, found.landing));
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

async function placeOrder(req: NextRequest, b: any, landing: LandingPageConfig) {
  try {

    const units = Number(b.units) || 0;
    const combo = landing.combos.find((c) => c.units === units) || landing.combos[0];
    // "Oferta extra": only at the price the customer saw (the store may have changed it meanwhile).
    const extra = combo ? extraFor(landing, combo) : null;
    const extraTaken = Boolean(extra && Number(b.extraPrice) === extra.price);
    const name = clean(b.customerName, 120);
    const phone = clean(b.phone, 40);
    const city = clean(b.city, 80);
    const address = clean(b.address, 240);
    if (!combo) return NextResponse.json({ success: false, error: 'Faltan datos del pedido.' }, { status: 400 });
    // Same rules as the landing form (phone digits by country, name + surname, full address).
    const invalid = serverOrderErrors({ name, phone, city, address }, landing.country);
    if (invalid) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const id = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const order: OrderItem = {
      id,
      orderNumber: `LP-${Math.floor(10000 + Math.random() * 90000)}`,
      landingPageId: landing.id,
      productName: landing.productName,
      ...withExtra(combo, extra, extraTaken),
      customerName: name,
      phone,
      department: clean(b.department, 80),
      city,
      address,
      notes: clean(b.notes, 300),
      paymentMethod: 'cash_on_delivery',
      status: 'pending_call',
      // A click from a TikTok ad brings ttclid: count it as TikTok even if the link has no utm_source.
      utmSource: clean(b.utmSource, 80) || (clean(b.ttclid, 500) ? 'tiktok' : undefined),
      utmCampaign: clean(b.utmCampaign, 120) || undefined,
      utmContent: clean(b.utmContent, 120) || undefined,
      // Ad id from the ad's link: ?ad_id={{ad.id}} or ?utm_content={{ad.id}}.
      ...(() => {
        const id = [clean(b.adId, 30), clean(b.utmContent, 30)].find((v) => AD_ID_RE.test(v));
        return id ? { adId: id, adChannel: 'landing' as const } : {};
      })(),
      createdAt: new Date().toISOString(),
    };
    await createOrder(order);

    // Pixels: the same event_id (order.id) from here and from the browser, so each platform counts it once.
    // Never blocks the order.
    const events = await reportForm(req, b, landing, order).catch((e) => {
      console.error('Píxeles', e);
      return [] as PixelEvent[];
    });

    // WhatsApp order confirmation (template with "Confirmar pedido" / "Cancelar"). Never blocks the order.
    // Mode "customer writes first": no template now; optionally schedule one if they don't confirm in time.
    const wa = (await confirmTemplateEnabled()) ? await getWaSettings().catch(() => ({ mode: 'template' as const, fallbackMinutes: 0 })) : null;
    if (wa?.mode === 'customer_first' && wa.fallbackMinutes > 0) {
      await patchOrderData(order.id, { waFallbackAt: new Date(Date.now() + wa.fallbackMinutes * 60000).toISOString() }).catch(() => {});
    }
    if (wa?.mode === 'template') {
      const whatsapp = await sendOrderConfirmation(order, { currency: landing.currency, country: landing.country }).catch((e: any) => ({
        ok: false,
        error: e?.message || String(e),
        at: new Date().toISOString(),
      }));
      if (whatsapp) await patchOrderData(order.id, { whatsapp }).catch(() => {});
    }

    // AI confirmation call (Vapi): now, or scheduled by call hours / delay. Never blocks the order.
    await onNewOrder(order, req.nextUrl.origin);

    return NextResponse.json({ success: true, order, pixelEvents: events });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

// Tells each pixel of the landing (those with a token) about the order, and says which event the browser must send.
async function reportForm(req: NextRequest, b: any, landing: LandingPageConfig, order: OrderItem): Promise<PixelEvent[]> {
  const pixels = await serverPixels(landing);
  if (!pixels.length) return [];
  const events = await formEvents(pixels);
  const eventOf = (id: string, platform: string) => events.find((e) => e.pixelId === id && e.platform === platform)!.event;
  const at = new Date().toISOString();
  const url = clean(b.pageUrl, 500) || req.headers.get('referer') || undefined;
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || undefined;
  const userAgent = req.headers.get('user-agent') || undefined;
  const currency = landing.currency || 'COP';
  const patch: Record<string, unknown> = { pixelEvents: events };

  const meta = pixels.filter((p) => p.platform === 'meta' && p.token);
  const tiktok = pixels.filter((p) => p.platform === 'tiktok' && p.token);
  const fbclid = clean(b.fbclid, 500);
  const client: CapiClient = { ip, userAgent, fbp: req.cookies.get('_fbp')?.value, fbc: req.cookies.get('_fbc')?.value || (fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined), url };
  const tclient: TiktokClient = { ip, userAgent, ttp: req.cookies.get('_ttp')?.value, ttclid: clean(b.ttclid, 500) || undefined, url };
  const [m, t] = await Promise.all([
    Promise.all(
      meta.map((pixel) =>
        sendCapiPurchase({
          eventName: eventOf(pixel.pixelId, 'meta') as 'Purchase' | 'Lead',
          pixel,
          eventId: order.id,
          eventSourceUrl: url,
          value: order.totalAmount,
          currency,
          contentIds: [landing.id],
          contentName: landing.productName,
          numItems: order.units,
          customer: { name: order.customerName, phone: order.phone, city: order.city, region: order.department, country: landing.country },
          client,
          externalId: order.phone.replace(/\D/g, ''),
        }),
      ),
    ),
    Promise.all(
      tiktok.map((pixel) =>
        sendTiktokEvent({
          event: eventOf(pixel.pixelId, 'tiktok') as 'Purchase' | 'SubmitForm',
          pixel,
          eventId: order.id,
          value: order.totalAmount,
          currency,
          contentId: landing.id,
          contentName: landing.productName,
          quantity: order.units,
          phone: order.phone,
          country: landing.country,
          client: tclient,
        }),
      ),
    ),
  ]);
  if (meta.length) Object.assign(patch, { capi: { ...summary(meta, m).result, event: eventOf(meta[0].pixelId, 'meta'), at }, capiClient: client });
  if (tiktok.length) Object.assign(patch, { tiktok: { ...summary(tiktok, t).result, event: eventOf(tiktok[0].pixelId, 'tiktok'), at }, tiktokClient: tclient });
  await patchOrderData(order.id, patch).catch(() => {});
  return events;
}
