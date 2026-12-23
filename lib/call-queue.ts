// Llamadas: the orders still to confirm, in the order the team should call them (from their own phone and SIM).
import type { OrderItem, OrderStatus } from '@/lib/types';

export const QUEUE_STATUSES: OrderStatus[] = ['pending_call', 'retry_scheduled', 'needs_review', 'unanswered'];
export const QUEUE_DAYS = 15;

export type CallOutcome = 'confirmed' | 'cancelled' | 'no_answer' | 'busy' | 'later' | 'wrong';
export const CALL_OUTCOMES: Record<CallOutcome, { label: string; note: string }> = {
  confirmed: { label: 'Confirmó', note: 'contestó y confirmó el pedido' },
  no_answer: { label: 'No contestó', note: 'no contestó' },
  busy: { label: 'Ocupado / colgó', note: 'ocupado o lo colgó' },
  later: { label: 'Llamar después', note: 'pidió que lo llamen después' },
  wrong: { label: 'Número equivocado', note: 'número equivocado o no existe' },
  cancelled: { label: 'Canceló', note: 'contestó y canceló el pedido' },
};
export const isCallOutcome = (v: unknown): v is CallOutcome => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CALL_OUTCOMES, v);

// Minutes until the order comes back to the list.
export const AGAIN_MINUTES: Partial<Record<CallOutcome, number>> = { no_answer: 120, busy: 60, later: 180 };

export interface TeamCall {
  at: string;
  by: string;
  outcome: CallOutcome;
}

export type QueueTab = 'now' | 'later' | 'wrong';

export function queueTab(o: OrderItem, now: number): QueueTab {
  if (o.teamCalls?.[0]?.outcome === 'wrong') return 'wrong';
  return o.callAgainAt && new Date(o.callAgainAt).getTime() > now ? 'later' : 'now';
}

// First who asked to be called at this time, then the ones nobody has called (newest first: they still remember the
// purchase), then the ones who didn't answer (fewest tries first).
export function sortQueue(list: OrderItem[], now: number): OrderItem[] {
  const group = (o: OrderItem) => (!o.teamCalls?.length ? 1 : o.teamCalls[0].outcome === 'later' ? 0 : 2);
  return [...list].sort((a, b) => {
    const later = queueTab(a, now) === 'later' && queueTab(b, now) === 'later';
    if (later) return (a.callAgainAt || '').localeCompare(b.callAgainAt || '');
    const g = group(a) - group(b);
    if (g) return g;
    if (group(a) === 0) return (a.callAgainAt || '').localeCompare(b.callAgainAt || '');
    return (a.teamCalls?.length || 0) - (b.teamCalls?.length || 0) || b.createdAt.localeCompare(a.createdAt);
  });
}

// What the phone opens when a call is sent to it. After the "#": it never reaches the server's logs.
export interface PhoneCallLink {
  tel: string; // country code + number
  name: string;
  org: string;
  order: string;
}
export const callLinkUrl = (l: PhoneCallLink) => `/llamadas#${new URLSearchParams({ tel: l.tel, n: l.name, org: l.org, p: l.order })}`;
export function readCallLink(hash: string): PhoneCallLink | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const tel = (p.get('tel') || '').replace(/\D/g, '');
  if (tel.length < 8 || tel.length > 15) return null;
  return { tel, name: (p.get('n') || '').slice(0, 80), org: p.get('org') || '', order: p.get('p') || '' };
}
