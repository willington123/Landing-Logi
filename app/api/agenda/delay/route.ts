import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { AgendaError, applyDelay, delayPlan } from '@/lib/server/agenda';
import { tellMoved } from '@/lib/server/agenda-reminders';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Voy atrasado", always today. Body: { staffId, minutes, still } answers with the plan and changes nothing;
// with { apply: <that plan>, notify } it moves the appointments and tells the customers who moved.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const b = await req.json().catch(() => ({}));
    const staffId = String(b.staffId || '');
    const minutes = Number(b.minutes);
    const still = b.still !== false;
    if (!b.apply) return ok({ plan: (await delayPlan(staffId, minutes, still)).plan });
    const { moved } = await applyDelay(staffId, minutes, still, b.apply);
    const failed: { name: string; phone: string; error: string }[] = [];
    for (let i = 0; b.notify && i < moved.length; i += 5) {
      await Promise.all(
        moved.slice(i, i + 5).map(async (x) => {
          const r = await tellMoved(x, true);
          if (!r.ok) failed.push({ name: x.customerName, phone: x.phone, error: r.error || 'No se pudo enviar.' });
        }),
      );
    }
    return ok({ moved: moved.length, failed });
  } catch (e) {
    if (e instanceof AgendaError) return fail(e.message);
    return failFrom(e);
  }
}
