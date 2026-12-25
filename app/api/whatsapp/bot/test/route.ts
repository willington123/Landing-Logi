import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { cloudEnabled } from '@/lib/server/db';
import { botConfigured, chatAssistant, runBot } from '@/lib/server/bot';
import { assistantSettings, cleanBot } from '@/lib/bot';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Admin: try the assistant without WhatsApp (nothing is sent or saved).
// Body: { settings, history: [{ direction: 'in' | 'out', text }], phone? } - phone lets it look up that customer's orders.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  if (!(await botConfigured())) return NextResponse.json({ success: false, error: 'Se acabaron las respuestas de IA de tu plan este mes, o la IA no está disponible.' }, { status: 503 });
  try {
    const body = await req.json().catch(() => ({}));
    const settings = cleanBot({ ...(body.settings || {}), enabled: false });
    if (typeof settings === 'string') return NextResponse.json({ success: false, error: settings }, { status: 400 });
    const history = (Array.isArray(body.history) ? body.history : [])
      .slice(-30)
      .map((h: any) => ({ direction: h?.direction === 'out' ? 'out' : 'in', text: String(h?.text ?? '').slice(0, 2000) }) as const);
    if (!history.length || history[history.length - 1].direction !== 'in') return NextResponse.json({ success: false, error: 'Escribe un mensaje como cliente.' }, { status: 400 });
    const phone = String(body.phone || '').replace(/\D/g, '').slice(0, 15) || '570000000000';
    // Product assistants: the one the store picked to try, or the one Konnexa would choose for this chat.
    const want = String(body.assistantId || '');
    const forced = settings.assistants.find((a) => a.id === want);
    const pick = forced
      ? { settings: assistantSettings(settings, forced), assistant: forced }
      : want === 'general'
        ? { settings, assistant: null }
        : await chatAssistant(settings, { phone, history, dryRun: true });
    const run = await runBot({ settings: pick.settings, phone, customerName: 'Cliente de prueba', history, dryRun: true });
    return NextResponse.json({ success: true, ...run, assistant: pick.assistant ? { id: pick.assistant.id, label: pick.assistant.label, name: pick.settings.name } : null });
  } catch (e: any) {
    if (e instanceof Anthropic.AuthenticationError) return NextResponse.json({ success: false, error: 'La IA no está disponible en este momento. Ya nos llegó el aviso.' }, { status: 502 });
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ success: false, error: 'Demasiadas solicitudes a Claude en este momento. Intenta en un minuto.' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return NextResponse.json({ success: false, error: `Claude respondió con un error (${e.status}): ${e.message}` }, { status: 502 });
    return NextResponse.json({ success: false, error: e?.message || String(e) }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
