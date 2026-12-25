import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { getAgendaToEdit, saveAgenda } from '@/lib/server/agenda';
import { addDays, cleanBlock, localParts } from '@/lib/agenda';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

// Blocked time in the calendar. Anyone on the team can add or remove it, like appointments.
// Body: { staffId ('' = everybody), date, start, end, reason? }.
export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const block = cleanBlock({ ...(await req.json().catch(() => ({}))), id: undefined });
    if (!block) return fail('Revisa la hora: el final debe ser después del inicio.');
    const a = await getAgendaToEdit();
    if (block.staffId && !a.staff.some((p) => p.id === block.staffId)) return fail('Ese profesional ya no existe.');
    const old = addDays(localParts(new Date(), a.timezone).date, -60);
    const blocks = [...a.blocks.filter((b) => b.date >= old), block];
    if (blocks.length > 1000) return fail('Hay demasiados bloqueos. Quita algunos primero.');
    await saveAgenda({ ...a, blocks });
    return ok({ blocks });
  } catch (e) {
    return failFrom(e);
  }
}

// ?id=<block>
export async function DELETE(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const a = await getAgendaToEdit();
    const blocks = a.blocks.filter((b) => b.id !== req.nextUrl.searchParams.get('id'));
    if (blocks.length !== a.blocks.length) await saveAgenda({ ...a, blocks });
    return ok({ blocks });
  } catch (e) {
    return failFrom(e);
  }
}
