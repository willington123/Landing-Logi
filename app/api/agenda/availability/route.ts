import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { availability, getAgenda, nextSlots, openDays } from '@/lib/server/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// ?next=1: the first free time of each service. Without date: the days with free times. Free start times: ?serviceId=…&date=2026-11-04[&staffId=…][&except=<appointment being moved>][&panel=1: without minimum notice].
export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const q = req.nextUrl.searchParams;
    const date = q.get('date') || '';
    if (q.get('next')) return ok({ next: await nextSlots(await getAgenda(), q.get('staffId') || undefined) });
    if (!date) return ok({ days: await openDays(await getAgenda(), q.get('serviceId') || '', q.get('staffId') || undefined, q.get('except') || undefined) });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Fecha inválida.');
    const slots = await availability(await getAgenda(), q.get('serviceId') || '', date, q.get('staffId') || undefined, q.get('except') || undefined, q.get('panel') === '1');
    return ok({ slots });
  } catch (e) {
    return failFrom(e);
  }
}
