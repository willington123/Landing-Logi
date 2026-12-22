// The owner's daily summary by WhatsApp: what the store sold that day and what is still waiting. Sent by the
// 5-minute check. It isn't saved in Mensajes: the whole team would see the store's sales there.
import { allRows, db, getSettings } from '@/lib/server/db';
import { rawDb } from '@/lib/server/supabase';
import { currentOrgId } from '@/lib/server/tenant';
import { insideServiceWindow, sendTemplate, sendText, whatsappEnabled } from '@/lib/server/whatsapp';
import { addDays, localParts, toMin, zonedToUtc } from '@/lib/agenda';
import { cleanDaily, DEFAULT_DAILY, summaryVars, tellsYesterday, type DailySummaryResult, type DailySummarySettings, type DailySummaryState, type SummaryOrder } from '@/lib/daily-summary';
import { NOVELTY_COLUMNS, noveltyFromRow, openNovelty } from '@/lib/novelty';
import { SUMMARY_PRESET, summaryText } from '@/lib/wa-templates';

const SETTINGS = 'daily_summary';
const STATE = 'daily_summary_state';
const LATE_MIN = 180; // if the check was down, up to 3 h late; later than that, that day is skipped
const WAITING_DAYS = 30;

async function read<T>(id: string): Promise<T | null> {
  const { data, error } = await (await db()).from('settings').select('data').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data as T) ?? null;
}
async function write(id: string, data: unknown) {
  const { error } = await (await db()).from('settings').upsert({ id, data });
  if (error) throw new Error(error.message);
}

export async function getDaily(): Promise<DailySummarySettings> {
  const c = cleanDaily(await read(SETTINGS));
  return typeof c === 'string' ? DEFAULT_DAILY : c;
}
export async function getDailyState(): Promise<DailySummaryState> {
  return (await read<DailySummaryState>(STATE)) || { lastDay: '' };
}

// Turned on (or moved) after today's time: the first one goes tomorrow, not right now.
export async function saveDaily(next: DailySummarySettings, now = new Date()): Promise<DailySummaryState> {
  const [prev, state] = await Promise.all([getDaily(), getDailyState()]);
  const changed = !prev.enabled || prev.time !== next.time || prev.timezone !== next.timezone;
  const here = localParts(now, next.timezone);
  const today = here.date;
  const saved = next.enabled && changed && here.hhmm >= next.time && state.lastDay !== today ? { ...state, lastDay: today } : state;
  await write(STATE, saved);
  await write(SETTINGS, next);
  return saved;
}

export async function buildSummary(s: Pick<DailySummarySettings, 'time' | 'timezone'>, now = new Date()): Promise<string[]> {
  const today = localParts(now, s.timezone).date;
  const day = tellsYesterday(s.time) ? addDays(today, -1) : today;
  const from = zonedToUtc(day, '00:00', s.timezone).getTime();
  const to = zonedToUtc(addDays(day, 1), '00:00', s.timezone).getTime();
  const since = new Date(now.getTime() - WAITING_DAYS * 86400000).toISOString();
  const d = await db();
  const [rows, settings, org] = await Promise.all([
    allRows<any>((a, b) =>
      d
        .from('orders')
        .select(`created_at, total:data->totalAmount, ${NOVELTY_COLUMNS}`)
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(a, b),
    ),
    getSettings<{ storeName?: string; currency?: string }>().catch(() => null),
    rawDb().from('organizations').select('name').eq('id', await currentOrgId()).maybeSingle(),
  ]);
  const recent: SummaryOrder[] = rows.map((r) => ({ status: r.status, createdAt: r.created_at, totalAmount: Number(r.total) || 0, tracked: Boolean(r.ship_at || r.hoko_at || r.novelty), novelty: Boolean(openNovelty(noveltyFromRow(r))) }));
  return summaryVars({
    store: (org.data as any)?.name || settings?.storeName || 'Mi tienda',
    dayLabel: new Date(`${day}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', ''),
    day: recent.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= from && t < to;
    }),
    recent,
    currency: settings?.currency,
  });
}

// Sends it now to every phone: as a normal message if that phone wrote to the store in the last 24 h (free, and it
// needs no template), else with the approved template.
export async function sendSummary(s: DailySummarySettings, now = new Date()): Promise<DailySummaryResult[]> {
  const vars = await buildSummary(s, now);
  return Promise.all(
    s.phones.map(async (phone): Promise<DailySummaryResult> => {
      try {
        const { data } = await (await db()).from('wa_conversations').select('last_inbound_at').eq('id', phone).maybeSingle();
        const r = insideServiceWindow((data as any)?.last_inbound_at)
          ? await sendText(phone, summaryText(vars))
          : await sendTemplate(phone, { name: SUMMARY_PRESET.name, lang: SUMMARY_PRESET.language }, vars);
        return { phone, ok: r.ok, ...(r.error ? { error: r.error } : {}), ...(r.messageId ? { messageId: r.messageId } : {}) };
      } catch (e: any) {
        return { phone, ok: false, error: String(e?.message || e) };
      }
    }),
  );
}

export async function noteSent(results: DailySummaryResult[], now = new Date()) {
  await write(STATE, { ...(await getDailyState()), last: { at: now.toISOString(), results } });
}

// The scheduled one: once a day, at its time.
export async function processDailySummary(now = new Date()): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  const s = await getDaily();
  if (!s.enabled || !s.phones.length) return out;
  const here = localParts(now, s.timezone);
  const late = toMin(here.hhmm) - toMin(s.time);
  if (late < 0 || late > LATE_MIN || !(await whatsappEnabled())) return out;
  const state = await getDailyState();
  if (state.lastDay === here.date) return out;
  // Claimed before sending, only if nobody else did: two checks at once never send it twice.
  const { data, error } = await (await db())
    .from('settings')
    .update({ data: { ...state, lastDay: here.date } })
    .eq('id', STATE)
    .eq('data->>lastDay', state.lastDay)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return out;
  const results = await sendSummary(s, now).catch((e) => s.phones.map((phone) => ({ phone, ok: false, error: String(e?.message || e) })));
  await noteSent(results, now);
  results.forEach((r) => (r.ok ? out.sent++ : out.failed++));
  return out;
}

// WhatsApp accepted it and then couldn't deliver it.
export async function noteSummaryFailed(messageId: string, error: string | null) {
  const state = await read<DailySummaryState>(STATE);
  if (!state?.last?.results.some((r) => r.messageId === messageId)) return;
  const results = state.last.results.map((r) => (r.messageId === messageId ? { ...r, ok: false, error: error || 'WhatsApp no pudo entregarlo.' } : r));
  await write(STATE, { ...state, last: { ...state.last, results } });
}
