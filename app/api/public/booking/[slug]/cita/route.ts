import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { runWithOrg } from '@/lib/server/tenant';
import { AgendaError, appointmentFromToken, appointmentLink, bookingPageInfo, customerCard, canSelfManage, findBookingPage, patchAppointmentData, rescheduleAppointment, setAppointmentStatus, tellTeam } from '@/lib/server/agenda';
import { addNote } from '@/lib/server/crm-store';
import { canReview, formatWhen, type AgendaSettings, type Appointment } from '@/lib/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const gone = () => fail('Este enlace no sirve o la cita ya no existe.', 404);
const view = (a: AgendaSettings, x: Appointment) => ({
  start: x.start,
  end: x.end,
  status: x.status,
  serviceId: x.serviceId,
  service: a.services.find((s) => s.id === x.serviceId)?.name || 'Cita',
  staff: a.staff.find((p) => p.id === x.staffId)?.name || '',
  name: x.customerName.split(/\s+/)[0],
  canChange: canSelfManage(a, x),
  canReview: canReview(x),
  review: x.review ? { stars: x.review.stars, text: x.review.text } : null,
});

const esc = (t: string) => t.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const stamp = (iso: string) => iso.replace(/[-:]|\.\d{3}/g, '');

// The customer's own appointment (?c=<id>.<signature>). &ics=1: the file for the phone's calendar.
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const page = await findBookingPage(params.slug);
    if (!page) return gone();
    const a = page.agenda;
    return await runWithOrg(page.orgId, async () => {
      const x = await appointmentFromToken(req.nextUrl.searchParams.get('c') || '');
      if (!x) return gone();
      const info = await bookingPageInfo(page);
      if (!req.nextUrl.searchParams.get('ics')) {
        // Anybody can book on the page with someone else's number: their card shows only once they have come.
        const card = x.source !== 'page' || x.status === 'completed' ? await customerCard(a, x.phone) : null;
        return ok({ appointment: view(a, x), info, card });
      }
      const v = view(a, x);
      const link = appointmentLink(a, x.id);
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Konnexa//Citas//ES',
        'BEGIN:VEVENT',
        `UID:${x.id}@konnexa.lat`,
        `DTSTAMP:${stamp(new Date().toISOString())}`,
        `DTSTART:${stamp(x.start)}`,
        `DTEND:${stamp(x.end)}`,
        `SUMMARY:${esc(`${v.service} · ${info.business.name}`)}`,
        a.address && `LOCATION:${esc(a.address)}`,
        `DESCRIPTION:${esc([v.staff && `Con ${v.staff}.`, link && `Cambiar o cancelar: ${link}`].filter(Boolean).join('\n'))}`,
        'BEGIN:VALARM',
        'TRIGGER:-PT2H',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(v.service)}`,
        'END:VALARM',
        'END:VEVENT',
        'END:VCALENDAR',
      ].filter(Boolean);
      return new Response(lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="cita.ics"', 'Cache-Control': 'no-store' } });
    });
  } catch (e) {
    return failFrom(e);
  }
}

// Body: { c, action: 'confirm' | 'cancel' | 'move' | 'review', date?, time?, staffId?, stars?, text? }.
export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const page = await findBookingPage(params.slug);
    if (!page) return gone();
    const a = page.agenda;
    const b = await req.json().catch(() => ({}));
    return await runWithOrg(page.orgId, async () => {
      const x = await appointmentFromToken(String(b.c || ''));
      if (!x) return gone();
      const what = `${view(a, x).service} (${formatWhen(x.start, a.timezone)})`;
      if (b.action === 'confirm') {
        if (x.status === 'confirmed') return ok({ appointment: view(a, x) });
        if (!a.selfManage || x.status !== 'pending' || new Date(x.start).getTime() < Date.now()) return fail('Esta cita ya no se puede confirmar.');
        const done = await setAppointmentStatus(x.id, 'confirmed');
        await addNote(x.phone, `✅ El cliente confirmó su cita de ${what} desde su enlace.`).catch(() => {});
        return ok({ appointment: view(a, done!) });
      }
      if (b.action === 'review') {
        if (!canReview(x)) return fail('Ya no se puede opinar sobre esta cita.');
        const stars = Number(b.stars);
        if (![1, 2, 3, 4, 5].includes(stars)) return fail('Elige de 1 a 5 estrellas.');
        const review = { stars, text: String(b.text || '').trim().slice(0, 500), at: new Date().toISOString(), hidden: x.review?.hidden };
        await patchAppointmentData(x.id, { review });
        if (!x.review) {
          await addNote(x.phone, `⭐ El cliente calificó su cita de ${what} con ${stars} de 5${review.text ? `: “${review.text}”` : '.'}`).catch(() => {});
          await tellTeam(`⭐ Nueva opinión: ${stars} de 5`, x, a).catch(() => {});
        }
        return ok({ appointment: view(a, { ...x, review }) });
      }
      if (b.action !== 'cancel' && b.action !== 'move') return fail('Acción inválida.');
      if (!canSelfManage(a, x)) return fail('Ya no se puede cambiar desde aquí. Escríbele al negocio.');
      if (b.action === 'cancel') {
        const done = (await setAppointmentStatus(x.id, 'cancelled'))!;
        await addNote(x.phone, `❌ El cliente canceló su cita de ${what} desde su enlace.`).catch(() => {});
        await tellTeam('❌ Cita cancelada', done, a);
        return ok({ appointment: view(a, done) });
      }
      const moved = await rescheduleAppointment(x.id, String(b.date || ''), String(b.time || ''), String(b.staffId || '') || undefined);
      await addNote(x.phone, `🔁 El cliente movió su cita de ${what} para el ${formatWhen(moved.start, a.timezone)} desde su enlace.`).catch(() => {});
      await tellTeam('🔁 Cita movida', moved, a);
      return ok({ appointment: view(a, moved) });
    });
  } catch (e) {
    if (e instanceof AgendaError) return fail(e.message);
    return failFrom(e);
  }
}
