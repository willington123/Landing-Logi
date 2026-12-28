// "Seguimiento": one message to customers who stopped answering without ordering.
// Sent inside WhatsApp's free 24 h window (no paid template), written by Claude from the chat.
import { allRows, db } from '@/lib/server/db';
import { eachUntil } from '@/lib/server/parallel';
import { changeChat, findChats, theseChats } from '@/lib/server/chat-rows';
import { getAutoSettings, getConversationAds, addNote } from '@/lib/server/crm-store';
import { botConfigured, chatAssistant, chatHistory, getBotSettings, getBotStates, writeFollowUp } from '@/lib/server/bot';
import { sendText, whatsappEnabled } from '@/lib/server/whatsapp';
import { latestOrdersFor, recordOutbound } from '@/lib/server/wa-store';
import { ordersOfPhone } from '@/lib/server/orders-by-phone';
import { localTime } from '@/lib/crm';
import type { AdRef } from '@/lib/ads';
import { appointmentsForPhone, isAppointmentsBusiness } from '@/lib/server/agenda';

const WINDOW_MS = 23 * 3600000; // stay safely inside the 24 h window
const AGAIN_AFTER_MS = 7 * 86400000; // at most one follow-up per chat per week
const PER_RUN = 40; // Claude calls per store per scheduled run (every 5 minutes)
const AT_ONCE = 4;

export interface FollowUpMark {
  at: string;
  sent: boolean; // false = Claude judged it better not to write, or sending failed
  error?: string;
}

const setMark = (chat: string, mark: FollowUpMark) => changeChat<FollowUpMark>('followup', chat, () => mark);

// Which of these chats really got the automatic follow-up (phone → when), for the panel's labels.
export async function followUpsSent(chats: string[]): Promise<Record<string, string>> {
  const marks = await theseChats<FollowUpMark>('followup', chats).catch(() => ({}) as Record<string, FollowUpMark>);
  return Object.fromEntries(Object.entries(marks).filter(([, m]) => m.sent).map(([id, m]) => [id, m.at]));
}

// Daytime only (8 a. m. – 8 p. m. in the store's time zone): the run later in the window sends it.
function daytime(timeZone: string, now = new Date()) {
  const { hhmm } = localTime(now, timeZone);
  return hhmm >= '08:00' && hhmm < '20:00';
}

export async function processFollowUps(now = new Date(), deadline = Date.now() + 40000): Promise<{ sent: number; skipped: number; error?: string }> {
  const out = { sent: 0, skipped: 0 };
  const settings = await getBotSettings();
  const f = settings.followUp;
  if (!f.enabled || !(await botConfigured()) || !(await whatsappEnabled())) return out;
  const auto = await getAutoSettings();
  if (!daytime(auto.timezone, now)) return out;

  const from = new Date(now.getTime() - WINDOW_MS).toISOString();
  const to = new Date(now.getTime() - f.afterHours * 3600000).toISOString();
  // All of them: the ones already written to would otherwise fill the list and hide the rest.
  const d = await db();
  const data = await allRows<any>((a, b) =>
    d
      .from('wa_conversations')
      .select('id, name, last_message_at, last_inbound_at, order_id')
      .is('order_id', null)
      .gte('last_inbound_at', from)
      .lte('last_inbound_at', to)
      .order('last_inbound_at', { ascending: true })
      .order('id')
      .range(a, b),
  );
  // We answered last (a question still waiting for us is for a person, not a follow-up), and no order linked.
  let candidates = data.filter((c: any) => !c.order_id && c.last_message_at && c.last_inbound_at && c.last_message_at > c.last_inbound_at);
  if (!candidates.length) return out;

  const ids = candidates.map((c: any) => c.id as string);
  const [marks, states, ads] = await Promise.all([theseChats<FollowUpMark>('followup', ids), getBotStates(ids), getConversationAds(ids).catch(() => ({}) as Record<string, AdRef>)]);
  candidates = candidates.filter((c: any) => {
    const m = marks[c.id];
    if (m && now.getTime() - new Date(m.at).getTime() < AGAIN_AFTER_MS) return false;
    if (states[c.id]?.paused) return false; // a person is handling it
    if (f.onlyAds && !ads[c.id]) return false;
    return true;
  });
  if (!candidates.length) return out;

  // Already bought (with another chat or from a landing) in the last 30 days.
  const monthAgo = new Date(now.getTime() - 30 * 86400000).toISOString();
  const appointmentsBiz = await isAppointmentsBusiness();

  // What there is no time for is left to the next run (5 min).
  await eachUntil(candidates.slice(0, PER_RUN), AT_ONCE, deadline, async (c: any) => {
    if ((await ordersOfPhone(c.id, { since: monthAgo, limit: 1 })).length) {
      await setMark(c.id, { at: now.toISOString(), sent: false, error: 'ya tiene pedido' });
      out.skipped++;
      return;
    }
    if (appointmentsBiz && (await appointmentsForPhone(c.id).catch(() => [])).some((x) => x.status === 'pending' || x.status === 'confirmed')) {
      await setMark(c.id, { at: now.toISOString(), sent: false, error: 'ya tiene cita' });
      out.skipped++;
      return;
    }
    // Claim it first, so an overlapping run never writes twice.
    let mine = false;
    await changeChat<FollowUpMark>('followup', c.id, (cur) => {
      mine = !cur || now.getTime() - new Date(cur.at).getTime() >= AGAIN_AFTER_MS;
      return mine ? { at: now.toISOString(), sent: false } : undefined;
    });
    if (!mine) return;
    try {
      const history = await chatHistory(c.id);
      // The product assistant that was answering this chat writes the follow-up (its products and information).
      const own = (await chatAssistant(settings, { phone: c.id, ad: ads[c.id] || null, history }).catch(() => null))?.settings || settings;
      const text = await writeFollowUp({ settings: own, phone: c.id, customerName: c.name, ad: ads[c.id] || null, history, hours: f.afterHours });
      if (!text) {
        out.skipped++;
        return;
      }
      const result = await sendText(c.id, text);
      await recordOutbound({ phone: c.id, type: 'followup', body: text, result });
      await setMark(c.id, { at: now.toISOString(), sent: result.ok, ...(result.ok ? {} : { error: result.error || 'no se pudo enviar' }) });
      if (result.ok) {
        out.sent++;
        await addNote(c.id, `⏰ Seguimiento automático: el cliente no respondía hace ${f.afterHours} h.`).catch(() => {});
      }
    } catch (e: any) {
      await setMark(c.id, { at: now.toISOString(), sent: false, error: String(e?.message || e).slice(0, 200) }).catch(() => {});
    }
  });
  return out;
}

// For the panel: follow-ups sent in the last 30 days and how many of those customers ordered afterwards.
export async function followUpStats(now = new Date()): Promise<{ sent: number; recovered: number; revenue: number }> {
  const since = new Date(now.getTime() - 30 * 86400000).toISOString();
  const sent = Object.entries(await findChats<FollowUpMark>('followup', (q) => q.gte('data->v->>at', since).eq('data->v->>sent', 'true')));
  if (!sent.length) return { sent: 0, recovered: 0, revenue: 0 };
  const orders = await latestOrdersFor(sent.map(([phone]) => phone));
  let recovered = 0;
  let revenue = 0;
  for (const [phone, m] of sent) {
    const o = orders[phone];
    if (o && o.createdAt >= m.at) {
      recovered++;
      revenue += Number(o.totalAmount) || 0;
    }
  }
  return { sent: sent.length, recovered, revenue };
}
