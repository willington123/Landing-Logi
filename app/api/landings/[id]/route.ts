import { NextResponse } from 'next/server';
import { cloudEnabled, deleteLanding } from '@/lib/server/db';
import { requireManager } from '@/lib/server/integrations-api';

export const dynamic = 'force-dynamic';

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    await requireManager('eliminar landings');
    await deleteLanding(params.id);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
