import { NextRequest } from 'next/server';
import { currentOrgId } from '@/lib/server/tenant';
import { requireManager } from '@/lib/server/integrations-api';
import { BroadcastError, broadcastDetail, broadcastMeta, deleteBroadcast, pauseBroadcast, retryFailed, startBroadcast } from '@/lib/server/broadcasts';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // the send goes on after the answer

// ?solo=estado: only the state and the counts (asked every few seconds while it's sending).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    await currentOrgId();
    const b = req.nextUrl.searchParams.get('solo') === 'estado' ? await broadcastMeta(params.id) : await broadcastDetail(params.id);
    return b ? ok({ broadcast: b }) : fail('Ese envío ya no existe.', 404);
  } catch (e) {
    return failFrom(e);
  }
}

// { action: 'start', at? } · { action: 'pause' } · { action: 'retry' }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    await requireManager('hacer envíos masivos');
    const b = await req.json().catch(() => ({}));
    if (b.action === 'start') await startBroadcast(params.id, b.at ? String(b.at) : null);
    else if (b.action === 'pause') await pauseBroadcast(params.id);
    else if (b.action === 'retry') await retryFailed(params.id);
    else return fail('Acción no válida.');
    return ok({ broadcast: await broadcastMeta(params.id) });
  } catch (e) {
    return e instanceof BroadcastError ? fail(e.message) : failFrom(e);
  }
}

export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  try {
    await requireManager('hacer envíos masivos');
    await deleteBroadcast(params.id);
    return ok({});
  } catch (e) {
    return failFrom(e);
  }
}
