// When a chat's unread messages stop counting without anybody opening it: a person already answered, or Konnexa did
// what the customer tapped ("Confirmar pedido") and nothing else was asked. A question stays unread even if an
// automatic notice went out after it. Pure, so it can be checked without a database.
import { asksSomething } from '@/lib/shift';

export interface UnreadMsg {
  direction: 'in' | 'out';
  type: string;
  body: string | null;
  status: string | null;
  by?: unknown; // the person of the team who sent it
}

// Our own answers (lib/server/wa-actions.ts, agenda-reminders.ts, shopify-carts.ts).
const DONE = /qued[oó] confirmad[oa]|^Listo, .*Cancelamos tu|^Entendido, gracias por avisarnos/i;
const NOT_DONE = /^(Este pedido ya no está pendiente|No encontramos un pedido|Esa cita ya no está activa)|necesitamos la direcci/i;

// messages: newest first. Not sure (messages missing) = still unread.
export function unreadSettled(messages: UnreadMsg[], unread: number): boolean {
  let left = unread;
  let after: UnreadMsg | null = null; // our closest message after the one being looked at
  let next: UnreadMsg | null = null; // whatever came right after it
  for (const m of messages) {
    if (left <= 0) break;
    if (m.direction === 'out') {
      if (m.status === 'failed') continue;
      if (m.by) return true; // a person wrote after everything older
      after = m;
    } else {
      if (!after) return false; // the customer wrote last
      const said = after.body || '';
      if (NOT_DONE.test(said)) return false;
      const done = next === after && DONE.test(said) && !/[?¿]/.test(m.body || '');
      if (!done && asksSomething([{ ...after, type: 'auto' }, m] as Parameters<typeof asksSomething>[0]) !== false) return false;
      left--;
    }
    next = m;
  }
  return left <= 0;
}
