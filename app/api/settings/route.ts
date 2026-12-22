import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled, getSettings, saveSettings } from '@/lib/server/db';
import { requireManager } from '@/lib/server/integrations-api';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    return NextResponse.json({ success: true, settings: await getSettings() });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    await requireManager('cambiar la configuración de la tienda');
    await saveSettings(await req.json());
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
