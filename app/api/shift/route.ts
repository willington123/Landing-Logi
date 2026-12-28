import { NextRequest } from 'next/server';
import { cloudEnabled, db } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { botConfigured, getBotSettings, getBotStates, getChatsWaiting } from '@/lib/server/bot';
import { chatScope, getAssignments, getDoneChats } from '@/lib/server/crm-store';
import { currentRole } from '@/lib/server/tenant';
import { latestOrdersFor } from '@/lib/server/wa-store';
import { insideServiceWindow } from '@/lib/server/whatsapp';
import { whoIsIt } from '@/lib/server/who';
import { waitsForReply } from '@/lib/crm';
import { AI_SLOW_MS, asksSomething, atOffice, CHAT_DAYS, OFFICE_AGAIN_MS, orderChat, type ShiftChat, type ShiftMsg, type ShiftOffice } from '@/lib/shift';
import type { OrderItem } from '@/lib/types';

export const dynamic = 'force-dynamic';

const CHATS_MAX = 200;
const OFFICE_DAYS = 60;
const FIELDS = ['orderNumber', 'customerName', 'phone', 'city', 'department', 'productName', 'totalAmount', 'trackingNumber', 'trackingUrl', 'carrier', 'whatsapp', 'whatsappFrom', 'shipStatus', 'officeTold'];
const chunks = <T,>(list: T[], n = 200) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

async function chatsWaiting(now: number): Promise<ShiftChat[]> {
  const d = await db();
  const from = new Date(now - CHAT_DAYS * 86400_000).toISOString();
  const [asking, bot, configured, scope, role] = await Promise.all([getChatsWaiting(), getBotSettings(), botConfigured(), chatScope(), currentRole()]);
  const aiOn = bot.enabled && configured;
  const asked = (id: string) => String(asking[id]?.pausedAt || '') >= from;
  const { data, error } = await d.from('wa_conversations').select('*').gte('last_inbound_at', from).order('last_inbound_at', { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const rows: any[] = data || [];
  const have = new Set(rows.map((c) => c.id));
  for (const ids of chunks(Object.keys(asking).filter((id) => asked(id) && !have.has(id)))) {
    const more = await d.from('wa_conversations').select('*').in('id', ids);
    if (more.error) throw new Error(more.error.message);
    rows.push(...(more.data || []));
  }
  const ids = rows.map((c) => c.id as string);
  const [states, done, assign] = await Promise.all([getBotStates(ids), getDoneChats(ids), getAssignments(ids)]);
  // The team doesn't get chats that are someone else's; the owner and admins see them all.
  const mine = (id: string) => (scope.restricted ? assign[id] === scope.agentId : role !== 'member' || !assign[id] || assign[id] === scope.agentId);
  const seen = rows.filter((c) => mine(c.id)).map((c) => ({ c, waiting: waitsForReply({ ...c, doneAt: done[c.id] }), handoff: asked(c.id) }));
  // The chat's last line may be an automatic notice of ours: what the customer said is in the messages.
  const said: Record<string, ShiftMsg[]> = {};
  await Promise.all(
    chunks(seen.filter((x) => x.waiting).map((x) => x.c.id as string), 50).map(async (ids) => {
      const r = await d.from('wa_messages').select('conversation_id, direction, type, body, status, created_at').in('conversation_id', ids).gte('created_at', from).order('created_at', { ascending: false }).limit(1000);
      if (r.error) throw new Error(r.error.message);
      for (const m of (r.data || []) as any[]) (said[m.conversation_id] ||= []).push(m);
    }),
  );
  const list = seen
    .map((x) => ({ ...x, waiting: x.waiting && asksSomething(said[x.c.id] || []) !== false }))
    .filter(({ c, waiting, handoff }) => {
      if (handoff && states[c.id]?.reason === 'limit' && !waiting) return false; // the AI ran out, but nothing was asked
      if (handoff) return waiting || !(done[c.id] && done[c.id] >= (c.last_inbound_at || ''));
      return waiting && c.last_inbound_at >= from && (!aiOn || Boolean(states[c.id]?.paused) || now - new Date(c.last_inbound_at).getTime() > AI_SLOW_MS);
    })
    .sort((a, b) => Number(b.waiting) - Number(a.waiting) || String(a.c.last_inbound_at || '').localeCompare(String(b.c.last_inbound_at || '')))
    .slice(0, CHATS_MAX);
  const orders = list.length ? await latestOrdersFor(list.map((x) => x.c.id), 60_000).catch(() => ({}) as Awaited<ReturnType<typeof latestOrdersFor>>) : {};
  return list.map(({ c, waiting, handoff }) => {
    const o = orders[c.id] as any;
    return {
      id: c.id,
      name: c.name || (/^\d/.test(c.id) ? `+${c.id}` : 'Cliente'),
      lastInboundAt: c.last_inbound_at || null,
      since: (waiting ? c.last_inbound_at : states[c.id]?.pausedAt) || c.last_inbound_at || new Date(now).toISOString(),
      waiting,
      handoff,
      note: handoff ? (states[c.id]?.reason === 'limit' ? 'Se acabaron las respuestas de la IA' : states[c.id]?.note || '') : '',
      order: o ? { id: o.id, number: o.orderNumber || '', status: o.status, product: o.productName || '', total: Number(o.totalAmount) || 0 } : null,
    };
  });
}

async function packagesAtOffice(now: number): Promise<ShiftOffice[]> {
  const d = await db();
  const { data, error } = await d
    .from('orders')
    .select(`id, status, created_at, ${FIELDS.map((f) => `${f}:data->${f}`).join(', ')}`)
    .in('status', ['shipped', 'admitted'])
    .gte('created_at', new Date(now - OFFICE_DAYS * 86400_000).toISOString())
    .ilike('data->shipStatus->>text', '*oficina*')
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  const orders = ((data || []) as any[])
    .map((r) => ({ ...Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? undefined])), id: r.id, status: r.status, createdAt: r.created_at }) as unknown as OrderItem)
    .filter((o) => atOffice(o.shipStatus?.text) && now - (o.officeTold ? new Date(o.officeTold.at).getTime() : 0) > OFFICE_AGAIN_MS);
  const last: Record<string, string | null> = {};
  for (const ids of chunks(Array.from(new Set(orders.map(orderChat).filter((x) => x.length >= 8))))) {
    const r = await d.from('wa_conversations').select('id, last_inbound_at').in('id', ids);
    for (const c of r.data || []) last[c.id as string] = c.last_inbound_at as string | null;
  }
  return orders.map((o) => ({ order: o, since: o.shipStatus!.at, canText: insideServiceWindow(last[orderChat(o)]) }));
}

// Modo turno: what the other screens don't already list (chats that need a person and packages waiting at an office).
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const now = Date.now();
    const [chats, office] = await Promise.all([chatsWaiting(now), packagesAtOffice(now)]);
    return ok({ chats, office });
  } catch (e) {
    return failFrom(e);
  }
}

// The customer already knows their package is at the office. Body: { orderId }.
export async function PATCH(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { orderId } = await req.json().catch(() => ({}));
    const d = await db();
    const { data: row, error } = await d.from('orders').select('data').eq('id', String(orderId || '')).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return fail('Este pedido ya no existe.', 404);
    const saved = await d
      .from('orders')
      .update({ data: { ...(row.data as object), officeTold: { at: new Date().toISOString(), by: (await whoIsIt())?.name || null } } })
      .eq('id', String(orderId));
    if (saved.error) throw new Error(saved.error.message);
    return ok({});
  } catch (e) {
    return failFrom(e);
  }
}
