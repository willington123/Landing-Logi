import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { botConfigured, getBotSettings, saveBotSettings } from '@/lib/server/bot';
import { cleanBot } from '@/lib/bot';
import { followUpStats } from '@/lib/server/followup';
import { getProducts, sellables } from '@/lib/server/products';
import { productGroups } from '@/lib/products';
import { requireManager } from '@/lib/server/integrations-api';

export const dynamic = 'force-dynamic';

const noDb = () => NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });

// Admin: AI assistant settings. "configured" tells whether this store can use the AI now (platform key and replies left).
export async function GET() {
  if (!cloudEnabled()) return noDb();
  try {
    // The prices the assistant quotes and charges: the offers of the published landings and WhatsApp products.
    const { mainOf } = productGroups(await getProducts().catch(() => []));
    const prices = (await sellables(20).catch(() => []))
      .map((l) => ({
        sameAs: mainOf.get(l.id) || null, // "same product" as another one: shown under that one
        id: l.id,
        name: l.productName || l.title || 'Producto',
        kind: l.kind === 'product' ? 'product' : 'landing',
        offers: (l.combos || []).filter((c) => c.promoPrice > 0).map((c) => ({ name: c.name, units: c.units, price: c.promoPrice, regular: c.regularPrice > c.promoPrice ? c.regularPrice : null })),
      }))
      .filter((p) => p.offers.length);
    return NextResponse.json({ success: true, settings: await getBotSettings(), configured: await botConfigured(), followUpStats: await followUpStats().catch(() => null), prices });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

// Body: { settings }.
export async function PUT(req: NextRequest) {
  if (!cloudEnabled()) return noDb();
  try {
    await requireManager('cambiar el asistente');
    const { settings } = await req.json().catch(() => ({}));
    const clean = cleanBot(settings);
    if (typeof clean === 'string') return NextResponse.json({ success: false, error: clean }, { status: 400 });
    if (clean.enabled && !(await botConfigured()))
      return NextResponse.json({ success: false, error: 'Se acabaron las respuestas de IA de tu plan este mes, o la IA no está disponible. Revisa Mi plan para activar el asistente.' }, { status: 400 });
    await saveBotSettings(clean);
    return NextResponse.json({ success: true, settings: clean, configured: await botConfigured() });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
