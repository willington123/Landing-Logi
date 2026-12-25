import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { runWithOrg } from '@/lib/server/tenant';
import { appointmentFromToken, availability, findBookingPage, nextSlots, openDays } from '@/lib/server/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// ?serviceId=…[&staffId=…]: the days with free times. With &date=YYYY-MM-DD: that day's times. Never who booked.
// ?next=1[&staffId=…]: the first free time of each service.
// &c=<appointment token>: moving that appointment, so its own time counts as free.
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const page = await findBookingPage(params.slug);
    if (!page) return fail('Esta página de reservas no existe o está apagada.', 404);
    const q = req.nextUrl.searchParams;
    const date = q.get('date') || '';
    const service = q.get('serviceId') || '';
    const staff = q.get('staffId') || undefined;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Fecha inválida.');
    return await runWithOrg(page.orgId, async () => {
      if (q.get('next')) return ok({ next: await nextSlots(page.agenda, staff) });
      const except = q.get('c') ? (await appointmentFromToken(q.get('c')!))?.id : undefined;
      if (!date) return ok({ days: await openDays(page.agenda, service, staff, except) });
      return ok({ slots: (await availability(page.agenda, service, date, staff, except)).map((s) => ({ time: s.time, staffId: s.staffId })) });
    });
  } catch (e) {
    return failFrom(e);
  }
}
