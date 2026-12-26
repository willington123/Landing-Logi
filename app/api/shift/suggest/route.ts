import { NextRequest } from 'next/server';
import { cloudEnabled, db, settingRow } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { botConfigured, chatAssistant, chatHistory, getBotSettings, getBotState, writeSuggestion } from '@/lib/server/bot';
import { assertCanSeeChat, getConversationAds } from '@/lib/server/crm-store';
import { getConversation } from '@/lib/server/wa-store';
import { insideServiceWindow } from '@/lib/server/whatsapp';
import { CHAT_ID_RE } from '@/lib/social';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// The last suggestion of each chat, so opening the same card again (or another person opening it) isn't paid twice.
const ROW = 'shift_suggest';
type Kept = Record<string, { at: string; text: string }>; // at = the customer's message it answers
const KEEP_MS = 3 * 86400_000;

// Modo turno: a reply for the person to check, change and send. Nothing is sent from here. Body: { chatId }.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { chatId } = await req.json().catch(() => ({}));
    const id = String(chatId || '');
    if (!CHAT_ID_RE.test(id)) return fail('Conversación no válida.');
    await assertCanSeeChat(id);
    const chat = await getConversation(id);
    if (!chat) return fail('Conversación no encontrada.', 404);
    // Nothing to write when it can't be sent.
    if (!insideServiceWindow(chat.last_inbound_at)) return ok({ text: '' });
    const at = chat.last_inbound_at as string;
    const kept = (await settingRow<Kept>(ROW).catch(() => null))?.[id];
    if (kept?.at === at) return ok({ text: kept.text });
    if (!(await botConfigured())) return ok({ text: '', off: true });

    const [settings, state, ads, history] = await Promise.all([getBotSettings(), getBotState(id), getConversationAds().catch(() => ({}) as Awaited<ReturnType<typeof getConversationAds>>), chatHistory(id)]);
    const ad = ads[id] || null;
    const pick = await chatAssistant(settings, { phone: id, ad, history, dryRun: true });
    const text = (await writeSuggestion({ settings: pick.settings, phone: id, customerName: chat.name, ad, history, note: state.reason === 'handoff' ? state.note : '' })) || '';

    const all = (await settingRow<Kept>(ROW).catch(() => null)) || {};
    const old = new Date(Date.now() - KEEP_MS).toISOString();
    const next: Kept = Object.fromEntries(Object.entries({ ...all, [id]: { at, text } }).filter(([, v]) => v.at >= old));
    await (await db()).from('settings').upsert({ id: ROW, data: next });
    return ok({ text });
  } catch (e) {
    return failFrom(e);
  }
}
