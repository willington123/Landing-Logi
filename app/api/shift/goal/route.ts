import { NextRequest } from 'next/server';
import { allRows, cloudEnabled, db, settingRow } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { getAgents } from '@/lib/server/crm-store';
import { requireManager } from '@/lib/server/integrations-api';
import { sessionUserId } from '@/lib/server/tenant';
import { isConfirmedStatus } from '@/lib/order-filters';
import { normalizePhone } from '@/lib/phone';
import { addDays, dayOf, dayStart, GOAL_MAX, isOff, ruleOn, streakOf, withRule, type GoalSaved, type GoalView } from '@/lib/shift-goal';
import { computeTeamReport, type ReportMessage, type ReportOrder } from '@/lib/team-report';
import type { OrderStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const ROW = 'shift_goal';
const LOOK_BACK = 14; // days checked at most when nobody opened Modo turno for a while
const iso = (t: number) => new Date(t).toISOString();
const NONE: GoalView = { goal: null, days: [1, 2, 3, 4, 5, 6], showTeam: true, done: 0, alone: 0, team: [], streak: 0, metToday: false, off: false };

async function save(g: GoalSaved) {
  const { error } = await (await db()).from('settings').upsert({ id: ROW, data: g });
  if (error) throw new Error(error.message);
}
const closedAt = (o: ReportOrder) => Date.parse(o.confirmedBy?.at || o.confirmedAt || o.created_at);

async function view(): Promise<GoalView> {
  const saved = await settingRow<GoalSaved>(ROW);
  const now = Date.now();
  const today = dayOf(now);
  const rule = saved && ruleOn(saved, today);
  if (!saved || !rule) return NONE;

  // Days that ended since the last visit are checked once; after that only today is read.
  const first = [saved.rules[0].from, saved.seen ? addDays(saved.seen, 1) : '', addDays(today, -LOOK_BACK)].sort().pop()!;
  const from = iso(dayStart(first < today ? first : today));
  const d = await db();
  const orders = (
    await allRows<ReportOrder>((a, b) =>
      d
        .from('orders')
        .select('id, status, created_at, phone:data->>phone, from:data->>whatsappFrom, confirmedAt:data->>confirmedAt, confirmedBy:data->confirmedBy, createdBy:data->>createdBy')
        .or(`created_at.gte."${from}",data->>confirmedAt.gte."${from}",data->confirmedBy->>at.gte."${from}"`)
        .order('created_at', { ascending: true })
        .order('id')
        .range(a, b),
    )
  ).filter((o) => isConfirmedStatus(o.status as OrderStatus));

  const count: Record<string, number> = {};
  for (const o of orders) count[dayOf(closedAt(o))] = (count[dayOf(closedAt(o))] || 0) + 1;
  const met = new Set(saved.met);
  for (let day = first; day <= today; day = addDays(day, 1)) if ((count[day] || 0) >= (ruleOn(saved, day)?.n ?? Infinity)) met.add(day);
  const next: GoalSaved = { ...saved, met: Array.from(met).sort().slice(-800), seen: addDays(today, -1) };
  if (next.met.length !== saved.met.length || next.seen !== saved.seen) await save(next).catch((e) => console.error('Meta del turno', e));

  // Who closed each one, by the same rule as Asesores (without its money, which only managers see).
  const start = dayStart(today);
  const mine = orders.filter((o) => closedAt(o) >= start);
  const chatOf = (o: ReportOrder) => (o.from || normalizePhone(o.phone || '')).replace(/\D/g, '');
  const loose = Array.from(new Set(mine.filter((o) => !o.confirmedBy && !o.createdBy).map(chatOf).filter((x) => x.length >= 8)));
  const [agents, ...parts] = await Promise.all([
    getAgents(),
    ...Array.from({ length: Math.ceil(loose.length / 100) }, (_, i) =>
      d
        .from('wa_messages')
        .select('conversation_id, direction, type, body, created_at, by:payload->by')
        .eq('direction', 'out')
        .not('payload->by', 'is', null)
        .in('conversation_id', loose.slice(i * 100, i * 100 + 100))
        .gte('created_at', iso(start - 3 * 86400_000))
        .order('created_at', { ascending: true })
        .limit(1000)
        .then((r) => (r.data || []) as unknown as ReportMessage[]),
    ),
  ]);
  const report = computeTeamReport({ since: start, until: now + 60_000, agents, messages: (parts as ReportMessage[][]).flat(), orders: mine, waitingByAgent: {} });
  const uid = sessionUserId();
  const agentId = agents.find((a) => a.userId && a.userId === uid)?.id;
  return {
    goal: rule.n,
    days: rule.days,
    showTeam: !saved.hideTeam,
    done: report.team.closed + report.alone.closed,
    alone: report.alone.closed,
    team: saved.hideTeam
      ? []
      : report.rows
          .filter((r) => r.closed > 0)
          .sort((a, b) => b.closed - a.closed || a.name.localeCompare(b.name, 'es'))
          .map((r) => ({ name: r.name, color: r.color, closed: r.closed, me: r.key === agentId || r.key === `u:${uid}` })),
    streak: streakOf(next, today),
    metToday: met.has(today),
    off: isOff(rule, today),
  };
}

export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    return ok({ ...(await view()) });
  } catch (e) {
    return failFrom(e);
  }
}

// Owner and admins. Body: { goal, days, showTeam }. goal 0 = no goal (the streak starts over).
export async function PUT(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager('cambiar la meta del equipo');
    const b = await req.json().catch(() => ({}));
    const n = Number(b.goal);
    if (!Number.isInteger(n) || n < 0 || n > GOAL_MAX) return fail(`La meta debe ser un número entre 1 y ${GOAL_MAX}.`);
    if (n === 0) {
      await save({ rules: [], met: [] });
      return ok({ ...NONE });
    }
    const days = Array.from(new Set((Array.isArray(b.days) ? b.days : []).map(Number))).filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6);
    if (!days.length) return fail('Elige al menos un día de trabajo.');
    await view(); // settles the days that already ended with the goal they had
    const saved = await settingRow<GoalSaved>(ROW);
    await save({ ...withRule(saved, { from: dayOf(Date.now()), n, days }), hideTeam: b.showTeam === false });
    return ok({ ...(await view()) });
  } catch (e) {
    return failFrom(e);
  }
}
