import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { cleanDaily, type DailySummarySettings } from '@/lib/daily-summary';
import { buildSummary, getDaily, getDailyState, noteSent, saveDaily, sendSummary } from '@/lib/server/daily-summary';
import { fail, failFrom, ok } from '@/lib/server/http';
import { waConfig } from '@/lib/server/integrations';
import { requireManager } from '@/lib/server/integrations-api';
import { listTemplates, whatsappEnabled } from '@/lib/server/whatsapp';
import { normalizePhone } from '@/lib/phone';
import { SUMMARY_PRESET, summaryText } from '@/lib/wa-templates';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const noDb = () => fail('La base de datos no está configurada.', 503);

// The store's number can't write to itself.
async function ownNumber(s: DailySummarySettings): Promise<string | null> {
  const own = normalizePhone((await waConfig())?.displayPhone || '');
  return own && s.phones.includes(own) ? 'Ese es el número de WhatsApp de la tienda. Escribe tu celular personal.' : null;
}

// The daily summary by WhatsApp: settings, how the message looks now and Meta's review of its template.
export async function GET() {
  if (!cloudEnabled()) return noDb();
  try {
    const settings = await getDaily();
    const connected = await whatsappEnabled();
    const [state, preview, templates] = await Promise.all([
      getDailyState(),
      buildSummary(settings).then(summaryText),
      connected ? listTemplates().catch(() => null) : null,
    ]);
    const mine = (templates || []).find((t) => t.name === SUMMARY_PRESET.name && t.language === SUMMARY_PRESET.language);
    // null = Meta didn't answer; 'NONE' = not created yet.
    return ok({ settings, state, preview, connected, template: templates ? mine?.status || 'NONE' : null });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { settings }.
export async function PUT(req: NextRequest) {
  if (!cloudEnabled()) return noDb();
  try {
    await requireManager('cambiar el resumen diario');
    const clean = cleanDaily((await req.json().catch(() => ({}))).settings);
    if (typeof clean === 'string') return fail(clean);
    const own = await ownNumber(clean);
    if (own) return fail(own);
    const state = await saveDaily(clean);
    return ok({ settings: clean, state, preview: summaryText(await buildSummary(clean)) });
  } catch (e) {
    return failFrom(e);
  }
}

// Sends one now to the saved phones ("Enviar uno de prueba").
export async function POST() {
  if (!cloudEnabled()) return noDb();
  try {
    await requireManager('enviar el resumen diario');
    const s = await getDaily();
    if (!s.phones.length) return fail('Guarda primero al menos un celular.');
    const results = await sendSummary(s);
    await noteSent(results);
    return ok({ state: await getDailyState() });
  } catch (e) {
    return failFrom(e);
  }
}
