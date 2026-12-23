import { NextRequest } from 'next/server';
import { requireManager } from '@/lib/server/integrations-api';
import { sendRow } from '@/lib/server/broadcasts';
import { whoIsIt } from '@/lib/server/who';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Sends one contact of the list. Body: { index }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    const index = Number(b.index);
    if (!Number.isInteger(index) || index < 0) return fail('Contacto no válido.');
    try {
      return ok({ row: await sendRow(params.id, index, (await whoIsIt())?.name) });
    } catch (e: any) {
      return fail(e.message);
    }
  } catch (e) {
    return failFrom(e);
  }
}
