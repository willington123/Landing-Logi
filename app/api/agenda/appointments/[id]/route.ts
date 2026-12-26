import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { AgendaError, getAgenda, getAppointment, customerCard, rescheduleAppointment, setAppointmentStatus, setReward } from '@/lib/server/agenda';
import { askReview, tellMoved, tellReward } from '@/lib/server/agenda-reminders';
import { APPOINTMENT_STATUSES } from '@/lib/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// The customer's card, as it is without counting this appointment.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const x = await getAppointment(params.id);
    if (!x) return fail('Cita no encontrada.', 404);
    return ok({ card: await customerCard(await getAgenda(), x.phone, x.id) });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { reward: true | false } to use a reward here or take it back, { status } to mark it (confirmada, asistió, no llegó, cancelada) or { date, time, staffId?, notify? } to move it (notify: tell the customer on WhatsApp).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const b = await req.json().catch(() => ({}));
    if (typeof b.reward === 'boolean') return ok({ appointment: await setReward(params.id, b.reward) });
    if (b.status !== undefined) {
      if (!APPOINTMENT_STATUSES.includes(b.status)) return fail('Estado inválido.');
      const before = b.status === 'completed' ? await getAppointment(params.id) : null;
      const appointment = await setAppointmentStatus(params.id, b.status);
      if (!appointment) return fail('Cita no encontrada.', 404);
      if (before && before.status !== 'completed') await tellReward(appointment);
      // Asked once, and only when it just happened.
      if (before && before.status !== 'completed' && !before.review && !before.reviewAsked && (await getAgenda()).askReview) await askReview(appointment);
      return ok({ appointment });
    }
    const appointment = await rescheduleAppointment(params.id, String(b.date || ''), String(b.time || ''), String(b.staffId || '') || undefined, true);
    return ok({ appointment, notice: b.notify ? await tellMoved(appointment) : null });
  } catch (e) {
    if (e instanceof AgendaError) return fail(e.message);
    return failFrom(e);
  }
}
