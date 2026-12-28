import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { bookingSlugTaken, getAgenda, getAgendaToEdit, saveAgenda } from '@/lib/server/agenda';
import { currentOrgId, sessionUserId } from '@/lib/server/tenant';
import { getSubscription } from '@/lib/server/billing';
import { cleanAgenda } from '@/lib/agenda';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// The store's agenda: business type, services, professionals and reminder settings.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const agenda = await getAgenda();
    const user = sessionUserId();
    return ok({ agenda, me: (user && agenda.staff.find((p) => p.active && p.userId === user)?.id) || '' }); // me: the professional who is asking
  } catch (e) {
    return failFrom(e);
  }
}

// Only the owner or an admin change it. Body: the whole agenda (or { businessType } to switch type).
export async function PUT(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager();
    const b = await req.json().catch(() => ({}));
    const current = await getAgendaToEdit();
    const clean = cleanAgenda({ ...current, ...b, blocks: current.blocks }); // an open tab must not bring back or erase blocks
    if (typeof clean === 'string') return fail(clean);
    const sub = await getSubscription(await currentOrgId());
    if (sub.noSales && clean.businessType === 'store') return fail('Tu plan es solo para agendar. Para vender productos, cambia primero a un plan para vender en Plan y pagos.', 402);
    const active = (a: { staff: { active: boolean }[] }) => a.staff.filter((p) => p.active).length;
    const max = sub.noSales ? sub.planInfo.staff : null;
    if (max !== null && active(clean) > max && active(clean) > active(current)) {
      return fail(`Tu plan ${sub.planInfo.name} permite ${max} ${max === 1 ? 'profesional activo' : 'profesionales activos'}. Para agregar más, cambia de plan en Plan y pagos.`, 402);
    }
    if (clean.bookingSlug && (await bookingSlugTaken(clean.bookingSlug, await currentOrgId()))) return fail('Esa dirección de página de reservas ya la usa otro negocio. Elige otra.');
    await saveAgenda(clean);
    return ok({ agenda: clean });
  } catch (e) {
    if (e instanceof Forbidden) return fail(e.message, 403);
    return failFrom(e);
  }
}
