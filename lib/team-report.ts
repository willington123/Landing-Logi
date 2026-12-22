// Rendimiento de asesores: who answered, how fast, and who closed each order. Pure, so it can be checked without a database.
import { isConfirmedStatus } from '@/lib/order-filters';
import type { OrderStatus } from '@/lib/types';
import { isClosingMessage } from '@/lib/crm';

export type ReportRange = 'today' | '7d' | '30d' | 'month';
export const RANGES: { id: ReportRange; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: 'Últimos 7 días' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: 'month', label: 'Este mes' },
];

export interface Person {
  uid?: string | null;
  name?: string | null;
}
export interface ReportMessage {
  conversation_id: string;
  direction: 'in' | 'out';
  type: string;
  body: string | null;
  created_at: string;
  by: Person | null;
}
export interface ReportOrder {
  id: string;
  status: string;
  created_at: string;
  total: number | string | null;
  phone: string | null;
  from: string | null; // chat it was confirmed or sold in
  confirmedAt: string | null;
  confirmedBy: (Person & { at?: string }) | null;
  createdBy: string | null; // name of who typed a manual order
  resolved: { at?: string; by?: string | null } | null; // delivery problem solved by hand
}
export interface ReportAgent {
  id: string;
  name: string;
  color: string;
  userId?: string | null;
}

export interface TeamRow {
  key: string;
  name: string;
  color: string | null;
  waitingNow: number; // their assigned chats where the customer waits for an answer
  chats: number;
  messages: number;
  medianReplyMin: number | null;
  closed: number;
  sold: number;
  delivered: number;
  returned: number;
  novelties: number;
}
export interface TeamReport {
  rows: TeamRow[];
  team: { chats: number; medianReplyMin: number | null; closed: number; sold: number };
  alone: { closed: number; sold: number }; // closed without anyone of the team
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const CO = 5 * HOUR; // Colombia is UTC-5 all year
export const OPEN_HOUR = 7;
export const CLOSE_HOUR = 21;

export function rangeStart(range: ReportRange, now = Date.now()): number {
  const today = Math.floor((now - CO) / DAY) * DAY + CO;
  if (range === 'today') return today;
  if (range === 'month') {
    const d = new Date(now - CO);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) + CO;
  }
  return today - (range === '7d' ? 6 : 29) * DAY;
}

/** Minutes between two moments, counting only 7 a. m. – 9 p. m. in Colombia: a message at 2 a. m. waits from 7. */
export function openMinutes(start: number, end: number): number {
  let ms = 0;
  for (let day = Math.floor((start - CO) / DAY) * DAY + CO; day < end; day += DAY) {
    ms += Math.max(0, Math.min(end, day + CLOSE_HOUR * HOUR) - Math.max(start, day + OPEN_HOUR * HOUR));
  }
  return ms / 60_000;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 10) / 10;
};
// The chat's id is the number with its country code; orders keep the local digits.
const phoneKey = (v?: string | null) => {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
};
const chatKey = (id: string) => (/^\d{10,15}$/.test(id) ? phoneKey(id) : id);
const plain = (s?: string | null) => String(s || '').trim().toLowerCase();

// messages must be in time order. They may start before `since` (to know who helped to close an order); only those from
// `since` count as work.
export function computeTeamReport(p: { since: number; until: number; agents: ReportAgent[]; messages: ReportMessage[]; orders: ReportOrder[]; waitingByAgent: Record<string, number> }): TeamReport {
  const table = new Map<string, TeamRow & { waits: number[]; ids: Set<string> }>();
  const row = (key: string, name: string, color: string | null) => {
    if (!table.has(key)) table.set(key, { key, name, color, waitingNow: 0, chats: 0, messages: 0, medianReplyMin: null, closed: 0, sold: 0, delivered: 0, returned: 0, novelties: 0, waits: [], ids: new Set() });
    return table.get(key)!;
  };
  for (const a of p.agents) row(a.id, a.name, a.color).waitingNow = p.waitingByAgent[a.id] || 0;
  const rowOf = (who: Person) => {
    const a = (who.uid && p.agents.find((x) => x.userId === who.uid)) || (!who.uid && p.agents.find((x) => plain(x.name) === plain(who.name)));
    if (a) return row(a.id, a.name, a.color);
    // The same person can come with an account (messages) or only a name (older manual orders).
    if (!who.uid) for (const r of Array.from(table.values())) if (plain(r.name) === plain(who.name)) return r;
    return row(`u:${who.uid || plain(who.name)}`, who.name || 'Equipo', null);
  };

  const waiting = new Map<string, number>();
  const replies = new Map<string, { t: number; by: Person }[]>(); // what people wrote, by chat
  for (const m of p.messages) {
    const t = Date.parse(m.created_at);
    if (m.direction === 'in') {
      if (!waiting.has(m.conversation_id) && !(m.type === 'text' && isClosingMessage(m.body))) waiting.set(m.conversation_id, t);
      continue;
    }
    const person = m.by && (m.by.uid || m.by.name) ? m.by : null;
    if (!person && m.type === 'template') continue; // an automatic notice doesn't answer the customer
    const start = waiting.get(m.conversation_id);
    waiting.delete(m.conversation_id);
    if (!person) continue;
    const k = chatKey(m.conversation_id);
    if (!replies.has(k)) replies.set(k, []);
    replies.get(k)!.push({ t, by: person });
    if (t < p.since || t > p.until) continue;
    const r = rowOf(person);
    r.messages++;
    r.ids.add(m.conversation_id);
    if (start !== undefined) r.waits.push(openMinutes(start, t));
  }

  const alone = { closed: 0, sold: 0 };
  for (const o of p.orders) {
    const solvedAt = Date.parse(o.resolved?.at || '');
    if (o.resolved?.by && solvedAt >= p.since && solvedAt <= p.until) rowOf({ name: o.resolved.by }).novelties++;

    if (!isConfirmedStatus(o.status as OrderStatus)) continue;
    const created = Date.parse(o.created_at);
    const at = Date.parse(o.confirmedBy?.at || o.confirmedAt || o.created_at);
    if (!(at >= p.since && at <= p.until)) continue;
    // One person per order: who typed it, who confirmed it in the panel, or the last one who wrote to the customer
    // between the order and its confirmation.
    let who: Person | null = o.createdBy ? { uid: o.confirmedBy?.uid, name: o.createdBy } : o.confirmedBy?.uid || o.confirmedBy?.name ? o.confirmedBy : null;
    if (!who) {
      const chat = (o.from && replies.get(chatKey(o.from))) || replies.get(phoneKey(o.phone)) || [];
      for (const x of chat) if (x.t >= created && x.t <= at) who = x.by;
    }
    const total = Number(o.total) || 0;
    if (!who) {
      alone.closed++;
      alone.sold += total;
      continue;
    }
    const r = rowOf(who);
    r.closed++;
    r.sold += total;
    if (o.status === 'delivered') r.delivered++;
    if (o.status === 'returned') r.returned++;
  }

  const all = Array.from(table.values());
  const chats = new Set<string>();
  for (const r of all) r.ids.forEach((id) => chats.add(id));
  const rows = all
    .map(({ waits, ids, ...r }) => ({ ...r, chats: ids.size, medianReplyMin: median(waits) }))
    .sort((a, b) => b.sold - a.sold || b.closed - a.closed || b.chats - a.chats || a.name.localeCompare(b.name, 'es'));
  return {
    rows,
    team: { chats: chats.size, medianReplyMin: median(all.flatMap((r) => r.waits)), closed: rows.reduce((n, r) => n + r.closed, 0), sold: rows.reduce((n, r) => n + r.sold, 0) },
    alone,
  };
}
