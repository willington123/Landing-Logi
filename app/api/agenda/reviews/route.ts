import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { getAppointment, listReviewed, patchAppointmentData } from '@/lib/server/agenda';
import { askReview } from '@/lib/server/agenda-reminders';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// What customers said after their appointments, newest first.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    return ok({ reviews: await listReviewed() });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { id }: ask that customer for their opinion on WhatsApp. Answers with the link, to send it by hand if it couldn't go.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const x = await getAppointment(String((await req.json().catch(() => ({}))).id || ''));
    if (!x) return fail('Cita no encontrada.', 404);
    if (x.status !== 'completed') return fail('Primero marca que asistió.');
    return ok({ notice: await askReview(x) });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { id, hidden }: the text leaves the page; the stars still count. Only the owner or an admin.
export async function PATCH(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const x = await getAppointment(String(b.id || ''));
    if (!x?.review) return fail('Opinión no encontrada.', 404);
    await patchAppointmentData(x.id, { review: { ...x.review, hidden: Boolean(b.hidden) } });
    return ok({});
  } catch (e) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    return failFrom(e);
  }
}
