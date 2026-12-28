import { NextResponse } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { listConversations, restoreMissingChats, settleOldUnread } from '@/lib/server/wa-store';
import { whatsappStatus } from '@/lib/server/whatsapp';
import { chatScope, getAgents, getAssignments, getConversationAds, getConversationTags, getDoneChats, getTags, latestChatsOf } from '@/lib/server/crm-store';
import { currentOrgId, currentRole } from '@/lib/server/tenant';
import { storedIntegrations } from '@/lib/server/integrations';
import { botConfigured, getBotSettings, getBotStates, getChatsWaiting } from '@/lib/server/bot';
import { followUpsSent } from '@/lib/server/followup';
import { adNames } from '@/lib/server/ad-names';
import { getCarts } from '@/lib/server/shopify-carts';

export const dynamic = 'force-dynamic';

// Admin: WhatsApp conversations, newest first, with the linked order.
export async function GET() {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    // Confirmations that went out but whose chat wasn't saved: create those chats first.
    await restoreMissingChats().catch((e) => console.error('Chats sin guardar', e));
    await settleOldUnread().catch((e) => console.error('No leídos', e));
    // Asked for all at once, so the store's settings come in a single query.
    const scoped = chatScope();
    const [conversations, tags, agents, bot, carts, scope, role, wa, configured] = await Promise.all([
      Promise.all([getChatsWaiting(), scoped]).then(async ([waiting, s]) =>
        // Members who only see their chats: also the latest ones given to them, not just those among the store's newest.
        listConversations(200, [...Object.keys(waiting), ...(s.restricted && s.agentId ? await latestChatsOf(s.agentId) : [])]),
      ),
      getTags(),
      getAgents(),
      getBotSettings(),
      getCarts().catch(() => ({}) as Awaited<ReturnType<typeof getCarts>>),
      scoped,
      currentRole(),
      whatsappStatus(),
      botConfigured().catch(() => false),
    ]);
    // Shopify abandoned cart of each chat (the newest we wrote about), so the chat is marked from the first message.
    const cartOf: Record<string, { status: string; product: string; total: number; at: string }> = {};
    for (const c of Object.values(carts)) {
      if (!['sent', 'recovered', 'declined'].includes(c.status)) continue;
      const at = c.sentAt || c.updatedAt;
      if (cartOf[c.phone] && cartOf[c.phone].at >= at) continue;
      const product = c.items.map((i) => (i.qty > 1 ? `${i.qty} x ${i.title}` : i.title)).join(', ').slice(0, 120);
      cartOf[c.phone] = { status: c.status, product, total: c.total, at };
    }
    // What Konnexa knows of each chat in the list.
    const ids = conversations.map((c) => c.id);
    const [botStates, tagMap, assign, ads, followUps, done] = await Promise.all([
      getBotStates(ids),
      getConversationTags(ids),
      getAssignments(ids),
      getConversationAds(ids),
      followUpsSent(ids),
      getDoneChats(ids).catch(() => ({}) as Record<string, string>),
    ]);
    // Members who only see their chats get just those.
    const visible = scope.restricted ? conversations.filter((c) => assign[c.id] === scope.agentId) : conversations;
    // Which ad brought each customer: the click-to-WhatsApp ad, or else the ad of the landing order linked to the chat.
    const adOf = (c: (typeof visible)[number]) => {
      const a = ads[c.id];
      if (a) return { id: a.id, headline: a.headline || null, body: a.body || null, url: a.url || null, thumb: a.thumb || null, at: a.at, via: 'chat' as const };
      const o = c.order as any;
      return o?.adId ? { id: String(o.adId), headline: o.adHeadline || null, body: null, url: null, thumb: null, at: o.createdAt, via: 'order' as const } : null;
    };
    const names = await adNames(visible.map((c) => adOf(c)?.id || '').filter(Boolean)).catch(() => ({}) as Awaited<ReturnType<typeof adNames>>);
    const known = new Set(tags.map((t) => t.id));
    const people = new Set(agents.map((a) => a.id));
    return NextResponse.json({
      success: true,
      conversations: visible.map((c) => ({
        ...c,
        tags: (tagMap[c.id] || []).filter((id) => known.has(id)),
        cart: cartOf[c.id] || null,
        assignee: assign[c.id] && people.has(assign[c.id]) ? assign[c.id] : null,
        ad: (() => {
          const a = adOf(c);
          if (!a) return null;
          const n = names[a.id];
          return { ...a, name: n?.name || null, campaign: n?.campaign || null, adset: n?.adset || null, thumb: a.thumb || n?.thumb || null, preview: n?.preview || null };
        })(),
        // The automatic follow-up went out after the customer's last message (an older one doesn't count).
        // "No necesita respuesta" counts only for the customer's message it was set after.
        doneAt: done[c.id] && c.last_inbound_at && done[c.id] >= c.last_inbound_at ? done[c.id] : null,
        followUpAt: followUps[c.id] && c.last_inbound_at && followUps[c.id] > c.last_inbound_at ? followUps[c.id] : null,
        bot: botStates[c.id]?.paused ? { paused: true, reason: botStates[c.id].reason || null, note: botStates[c.id].note || null, at: botStates[c.id].pausedAt || null } : null,
      })),
      bot: { enabled: bot.enabled && configured, mode: bot.mode, name: bot.name },
      tags,
      agents,
      me: { agentId: scope.agentId, restricted: scope.restricted, role },
      whatsapp: wa,
      // Pages connected for Messenger / Instagram (the inbox shows their tabs even before the first chat).
      social: await currentOrgId()
        .then(storedIntegrations)
        .then((s) => {
          const pages = (s.social?.pages || []).filter((p) => p.active);
          return { messenger: pages.length > 0, instagram: pages.some((p) => p.ig) };
        })
        .catch(() => ({ messenger: false, instagram: false })),
    });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
