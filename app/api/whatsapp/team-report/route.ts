import { NextRequest } from 'next/server';
import { allRows, cloudEnabled, db } from '@/lib/server/db';
import { getAgents, getAssignments, getDoneChats } from '@/lib/server/crm-store';
import { currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';
import { waitsForReply } from '@/lib/crm';
import { RANGES, computeTeamReport, rangeStart, type ReportMessage, type ReportOrder, type ReportRange } from '@/lib/team-report';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const DAY = 86_400_000;

// Owners and admins: what each person on the team did. ?range=today|7d|30d|month
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const role = await currentRole();
    if (role !== 'owner' && role !== 'admin') return fail('Solo el dueño o un administrador ven el rendimiento del equipo.', 403);
    const asked = req.nextUrl.searchParams.get('range');
    const range: ReportRange = RANGES.find((r) => r.id === asked)?.id || '7d';
    const now = Date.now();
    const since = rangeStart(range, now);
    const iso = (t: number) => new Date(t).toISOString();
    const d = await db();

    // Messages from 3 days before (who helped with orders closed at the start), in 4-day pieces read at the same time.
    const from = since - 3 * DAY;
    const pieces: number[] = [];
    for (let t = from; t < now; t += 4 * DAY) pieces.push(t);
    const [agents, parts, orders, chats] = await Promise.all([
      getAgents(),
      Promise.all(
        pieces.map((t) =>
          allRows<ReportMessage>((a, b) =>
            d.from('wa_messages').select('conversation_id, direction, type, body, created_at, by:payload->by').gte('created_at', iso(t)).lt('created_at', iso(Math.min(t + 4 * DAY, now))).order('created_at', { ascending: true }).order('id').range(a, b),
          ),
        ),
      ),
      // An order counts the day it was closed, so orders that came in up to 45 days before are read too.
      allRows<ReportOrder>((a, b) =>
        d
          .from('orders')
          .select('id, status, created_at, total:data->totalAmount, phone:data->>phone, from:data->>whatsappFrom, confirmedAt:data->>confirmedAt, confirmedBy:data->confirmedBy, createdBy:data->>createdBy, resolved:data->noveltyResolved')
          .gte('created_at', iso(since - 45 * DAY))
          .order('created_at', { ascending: true })
          .order('id')
          .range(a, b),
      ),
      allRows<{ id: string; last_inbound_at: string | null; last_message_at: string | null; last_message: string | null }>((a, b) =>
        d.from('wa_conversations').select('id, last_inbound_at, last_message_at, last_message').gte('last_inbound_at', iso(now - 30 * DAY)).order('id').range(a, b),
      ),
    ]);
    const open = chats.filter((c) => waitsForReply(c)); // before asking who has each one: most are answered
    const ids = open.map((c) => c.id);
    const [assign, done] = await Promise.all([getAssignments(ids), getDoneChats(ids)]);
    const waitingByAgent: Record<string, number> = {};
    for (const c of open) if (assign[c.id] && waitsForReply({ ...c, doneAt: done[c.id] })) waitingByAgent[assign[c.id]] = (waitingByAgent[assign[c.id]] || 0) + 1;
    return ok({ range, ...computeTeamReport({ since, until: now, agents, messages: parts.flat(), orders, waitingByAgent }) });
  } catch (e) {
    return failFrom(e);
  }
}
