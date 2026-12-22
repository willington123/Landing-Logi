import { NextRequest } from 'next/server';
import { cloudEnabled } from '@/lib/server/db';
import { pixelsOverview, removePixel, savePixel } from '@/lib/server/pixels';
import { Forbidden, requireManager } from '@/lib/server/integrations-api';
import { currentRole } from '@/lib/server/tenant';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

function handle(e: any) {
  if (e instanceof Forbidden) return fail(e.message, 403);
  if (e?.userFacing) return fail(e.message, 400);
  return failFrom(e);
}

// The store's pixels (tokens only as a hint), the ones still written inside landings, and the landings to choose from.
export async function GET() {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const role = await currentRole();
    return ok({ ...(await pixelsOverview()), canManage: role === 'owner' || role === 'admin' });
  } catch (e) {
    return handle(e);
  }
}

// Adds a pixel, or changes one (with id; only the fields sent).
export async function PUT(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager('cambiar los píxeles');
    await savePixel(await req.json().catch(() => ({})));
    return ok(await pixelsOverview());
  } catch (e) {
    return handle(e);
  }
}

export async function DELETE(req: NextRequest) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    await requireManager('cambiar los píxeles');
    const removed = await removePixel(String(req.nextUrl.searchParams.get('id') || ''));
    return ok({ ...(await pixelsOverview()), removed });
  } catch (e) {
    return handle(e);
  }
}
