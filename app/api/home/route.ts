import { NextRequest } from 'next/server';
import { cloudEnabled, db } from '@/lib/server/db';
import { latestOrdersFor } from '@/lib/server/wa-store';
import { chatScope, getAgents, getAssignments, getConversationAds, getConversationTags, getTags, myAgent } from '@/lib/server/crm-store';
import { attendedChats, botConfigured, getBotSettings, getBotStates, getChatsWaiting } from '@/lib/server/bot';
import { followUpsSent } from '@/lib/server/followup';
import { rangeFromQuery } from '@/lib/server/ads-report';
import { waitsForReply } from '@/lib/crm';
import { RETAKE_AFTER_MS, WINDOW_MS, type HomeChat, type HomeData } from '@/lib/home';
import type { OrderItem } from '@/lib/types';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CONFIRMED = new Set(['confirmed_by_voice', 'shipped', 'admitted', 'delivered', 'returned']);
const LIST_MAX = 50;
const PAGE = 1000;
const MAX_PAGES = 60;

// Supabase returns at most 1000 rows per request.
async function paged<T>(query: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    const { data, error } = await query(p * PAGE, p * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data || []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

const chunks = <T,>(list: T[], n = 200) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// Inicio: chats that need a person, chats to pick up again, sales of the period and how much the AI handled alone.
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { range, fromIso, toIso, since, until } = rangeFromQuery(req.nextUrl.searchParams, 'today');
    const now = Date.now();
    const [waiting, settings, configured, agents, tags, scope] = await Promise.all([
      getChatsWaiting(),
      getBotSettings(),
      botConfigured(),
      getAgents(),
      getTags(),
      chatScope(),
    ]);
    const me = await myAgent(agents);
    // Members who only see their chats get numbers of just those.
    const visible = async (ids: string[]) => {
      if (!scope.restricted) return () => true;
      const assign = await getAssignments(ids);
      return (id: string) => assign[id] === scope.agentId;
    };
    const d = await db();

    // Waiting for a person: the AI handed it over (or hit the daily limit) and nobody has written yet.
    const helpIds = Object.keys(waiting).filter(await visible(Object.keys(waiting)));

    // The AI answered last, the customer has been quiet for 2 h and there's still time inside the 24 h window.
    const { data: quiet, error: quietErr } = await d
      .from('wa_conversations')
      .select('*')
      .gte('last_inbound_at', new Date(now - WINDOW_MS).toISOString())
      .lte('last_inbound_at', new Date(now - RETAKE_AFTER_MS).toISOString())
      .is('order_id', null)
      .order('last_inbound_at', { ascending: false })
      .limit(1000);
    if (quietErr) throw new Error(quietErr.message);
    let retakeRows = (quiet || []).filter((c: any) => c.last_message_at && c.last_message_at > c.last_inbound_at);
    if (retakeRows.length) {
      const ids = retakeRows.map((c: any) => c.id as string);
      const [states, mine] = await Promise.all([getBotStates(ids), visible(ids)]);
      retakeRows = retakeRows.filter((c: any) => !states[c.id]?.paused && mine(c.id));
    }
    if (retakeRows.length) {
      // Already ordered from a landing, Shopify or another chat (or the chat has its order linked).
      const bought = await latestOrdersFor(retakeRows.filter((c: any) => !c.order_id).map((c: any) => c.id));
      retakeRows = retakeRows.filter((c: any) => !c.order_id && !bought[c.id]);
    }

    // Conversation rows and linked orders for the lists.
    const helpRows: any[] = [];
    for (const ids of chunks(helpIds)) {
      const { data, error } = await d.from('wa_conversations').select('*').in('id', ids);
      if (error) throw new Error(error.message);
      helpRows.push(...(data || []));
    }
    const sortedHelp = helpRows.sort((a, b) => String(waiting[b.id]?.pausedAt || '').localeCompare(String(waiting[a.id]?.pausedAt || '')));
    const shown = [...sortedHelp.slice(0, LIST_MAX), ...retakeRows.slice(0, LIST_MAX)];
    const orderIds = Array.from(new Set(shown.map((c) => c.order_id).filter(Boolean))) as string[];
    const orderById: Record<string, HomeChat['order']> = {};
    if (orderIds.length) {
      const { data, error } = await d.from('orders').select('id, status, data').in('id', orderIds);
      if (error) throw new Error(error.message);
      for (const r of data || []) {
        const o = r.data as OrderItem;
        orderById[r.id] = { number: o.orderNumber, status: r.status, product: o.comboName ? `${o.productName} · ${o.comboName}` : o.productName, total: Number(o.totalAmount) || 0 };
      }
    }
    const ids = shown.map((c) => c.id as string);
    const [followUps, assign, tagMap, ads] = await Promise.all([
      followUpsSent(ids),
      getAssignments(ids),
      getConversationTags(ids),
      getConversationAds(ids).catch(() => ({}) as Record<string, unknown>),
    ]);
    const tagById = Object.fromEntries(tags.map((t) => [t.id, t]));
    const agentName = (id: string) => agents.find((a) => a.id === assign[id])?.name || null;
    const toChat = (c: any, reason: HomeChat['reason']): HomeChat => ({
      id: c.id,
      name: c.name || (/^\d/.test(c.id) ? `+${c.id}` : 'Cliente'),
      preview: c.last_message || '',
      since: reason === 'retake' ? c.last_message_at : waiting[c.id]?.pausedAt || c.last_message_at,
      lastInboundAt: c.last_inbound_at,
      waiting: waitsForReply(c),
      note: reason === 'retake' ? '' : waiting[c.id]?.note || '',
      reason,
      tags: (tagMap[c.id] || []).map((t) => tagById[t]).filter(Boolean).map((t) => ({ name: t.name, color: t.color })),
      order: (c.order_id && orderById[c.order_id]) || null,
      assignee: agentName(c.id),
      fromAd: Boolean((ads as Record<string, unknown>)[c.id]),
      followUpAt: followUps[c.id] && c.last_inbound_at && followUps[c.id] > c.last_inbound_at ? followUps[c.id] : null,
    });

    // Chats a person took over and are still with them (they go back to the AI after the hours the store chose).
    const attended = await attendedChats(settings.resumeAfterHours ? new Date(now - settings.resumeAfterHours * 3600_000).toISOString() : null);
    let attending = attended.length;
    if (me) {
      const withWhom = await getAssignments(attended);
      attending = attended.filter((id) => withWhom[id] === me.id).length;
    }

    // Sales of the period.
    const orders = await paged<{ status: string; total: number | string | null }>((a, b) =>
      d.from('orders').select('status, total:data->totalAmount').gte('created_at', fromIso).lte('created_at', toIso).order('created_at', { ascending: true }).range(a, b),
    );
    const confirmed = orders.filter((o) => CONFIRMED.has(o.status));

    // Chats of the period: who answered them.
    const msgs = await paged<{ conversation_id: string; direction: string; type: string; by: string | null }>((a, b) =>
      d
        .from('wa_messages')
        .select('conversation_id, direction, type, by:payload->by->>uid')
        .gte('created_at', fromIso)
        .lte('created_at', toIso)
        .order('created_at', { ascending: true })
        .range(a, b),
    );
    const chats = new Set<string>();
    const botChats = new Set<string>();
    const teamChats = new Set<string>();
    const inScope = await visible(msgs.map((m) => m.conversation_id));
    for (const m of msgs) {
      if (!inScope(m.conversation_id)) continue;
      if (m.direction === 'in') chats.add(m.conversation_id);
      else if (m.type === 'bot') botChats.add(m.conversation_id);
      else if (m.by) teamChats.add(m.conversation_id);
    }
    const alone = Array.from(botChats).filter((id) => chats.has(id) && !teamChats.has(id));
    const states = await getBotStates(alone);
    const solo = alone.filter((id) => !states[id]?.paused).length;
    const teamInPeriod = Array.from(teamChats).filter((id) => chats.has(id)).length;

    const { count: anyChat } = await d.from('wa_conversations').select('id', { count: 'exact', head: true });

    const data: HomeData = {
      range,
      since,
      until,
      hasChats: Boolean(anyChat),
      bot: { enabled: settings.enabled && configured, name: settings.name },
      help: { count: helpIds.length, items: sortedHelp.slice(0, LIST_MAX).map((c) => toChat(c, waiting[c.id]?.reason === 'limit' ? 'limit' : 'handoff')) },
      retake: { count: retakeRows.length, items: retakeRows.slice(0, LIST_MAX).map((c) => toChat(c, 'retake')) },
      sales: { count: confirmed.length, revenue: confirmed.reduce((n, o) => n + (Number(o.total) || 0), 0) },
      attending: { count: attending, mine: Boolean(me) },
      ai: { chats: chats.size, solo, team: teamInPeriod, waiting: helpIds.filter((id) => chats.has(id)).length },
    };
    return ok(data as unknown as Record<string, unknown>);
  } catch (e) {
    return failFrom(e);
  }
}
