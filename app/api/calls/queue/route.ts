import { NextRequest } from 'next/server';
import { allRows, cloudEnabled, db, updateOrderStatus } from '@/lib/server/db';
import { fail, failFrom, ok } from '@/lib/server/http';
import { addNote } from '@/lib/server/crm-store';
import { whoIsIt } from '@/lib/server/who';
import { AGAIN_MINUTES, CALL_OUTCOMES, isCallOutcome, QUEUE_DAYS, QUEUE_STATUSES, type TeamCall } from '@/lib/call-queue';
import { orderStatusName } from '@/lib/order-status';
import { normalizePhone } from '@/lib/phone';
import type { OrderItem } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FIELDS = ['orderNumber', 'customerName', 'phone', 'city', 'department', 'address', 'notes', 'productName', 'comboName', 'units', 'totalAmount', 'createdAt', 'callNotes', 'whatsapp', 'whatsappFrom', 'teamCalls', 'callAgainAt'];

// Orders to confirm by phone. ?since=<ISO>: start of the person's day, for today's figures.
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const d = await db();
    const from = new Date(Date.now() - QUEUE_DAYS * 86400000).toISOString();
    const asked = new Date(req.nextUrl.searchParams.get('since') || '').getTime();
    const since = new Date(Number.isFinite(asked) && Date.now() - asked < 2 * 86400000 ? asked : Date.now() - 86400000).toISOString();
    const [rows, called] = await Promise.all([
      allRows<any>((a, b) =>
        d
          .from('orders')
          .select(`id, status, created_at, ${FIELDS.map((f) => `${f}:data->${f}`).join(', ')}`)
          .in('status', QUEUE_STATUSES)
          .gte('created_at', from)
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(a, b),
      ),
      allRows<any>((a, b) => d.from('orders').select('id, teamCalls:data->teamCalls').gte('data->teamCalls->0->>at', since).order('created_at', { ascending: false }).order('id', { ascending: true }).range(a, b)),
    ]);
    const orders = rows.map((r) => ({ ...Object.fromEntries(FIELDS.map((f) => [f, r[f] ?? undefined])), id: r.id, status: r.status, createdAt: r.createdAt || r.created_at })) as unknown as OrderItem[];
    const today = called.flatMap((r) => (r.teamCalls as TeamCall[]).filter((c) => c.at >= since));
    return ok({ orders, today: { calls: today.length, confirmed: today.filter((c) => c.outcome === 'confirmed').length } });
  } catch (e) {
    return failFrom(e);
  }
}

// How a call went. Body: { orderId, outcome }. Confirming or cancelling does the same as in Pedidos.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { orderId, outcome } = await req.json().catch(() => ({}));
    if (!isCallOutcome(outcome)) return fail('Elige cómo te fue.');
    const d = await db();
    const { data: row, error } = await d.from('orders').select('data, status').eq('id', String(orderId || '')).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return fail('Este pedido ya no existe.', 404);
    // Someone else (or the customer, by WhatsApp) got there first.
    if (![...QUEUE_STATUSES, 'calling'].includes(row.status)) return fail(`Este pedido ya está en «${orderStatusName(row.status)}»: no se cambió nada.`, 409);
    const me = await whoIsIt();
    const o = row.data as OrderItem;
    const now = Date.now();
    const call: TeamCall = { at: new Date(now).toISOString(), by: me?.name || 'Un asesor', outcome };
    const again = AGAIN_MINUTES[outcome];
    const saved = await d
      .from('orders')
      .update({ data: { ...o, teamCalls: [call, ...(o.teamCalls || [])].slice(0, 20), callAgainAt: again ? new Date(now + again * 60000).toISOString() : null } })
      .eq('id', o.id);
    if (saved.error) throw new Error(saved.error.message);
    if (outcome === 'confirmed') await updateOrderStatus(o.id, 'confirmed_by_voice', me || undefined);
    if (outcome === 'cancelled') await updateOrderStatus(o.id, 'cancelled', me || undefined);
    const chat = (o.whatsapp?.to || o.whatsappFrom || normalizePhone(o.phone || '')).replace(/\D/g, '');
    if (chat.length >= 8) await addNote(chat, `📞 ${call.by} llamó desde su celular (${o.orderNumber}): ${CALL_OUTCOMES[outcome].note}.`).catch((e) => console.error('Nota de la llamada', e));
    return ok({});
  } catch (e) {
    return failFrom(e);
  }
}
