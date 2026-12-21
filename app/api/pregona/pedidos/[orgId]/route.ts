import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { findByExterno, notePregonaHook, notePregonaRead, pregonaCaller, pregonaOrderView, pregonaOrders } from '@/lib/server/pregona-hook';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Pregona → Konnexa: is this order confirmed? ?id_externo=CA-46950 or ord-… (one), ?ids=a,b,c (up to 100) or nothing (the
// last 200 sent to Pregona). Authorization: Bearer <llave de Konnexa> (or ?k=).
export async function GET(req: NextRequest, { params }: { params: { orgId: string } }) {
  const who = await pregonaCaller(req, params.orgId);
  if (!who.ok) return NextResponse.json({ ok: false, error: who.error }, { status: who.status });
  return runWithOrg(params.orgId, async () => {
    try {
      await notePregonaRead();
      const one = (req.nextUrl.searchParams.get('id_externo') || '').trim();
      if (one) {
        const o = await findByExterno(one);
        if (o) return NextResponse.json({ ok: true, pedido: pregonaOrderView(o) });
        // Shown in Integraciones → Pregona, so a lookup that fails can be checked.
        await notePregonaHook(`Pregona buscó el pedido «${one.slice(0, 60)}» y no existe en Konnexa.`, 30).catch(() => {});
        return NextResponse.json({ ok: false, error: 'NO_EXISTE', id_externo: one }, { status: 404 });
      }
      const ids = (req.nextUrl.searchParams.get('ids') || '').split(',').map((x) => x.trim()).filter(Boolean);
      const list = await pregonaOrders(ids);
      return NextResponse.json({ ok: true, pedidos: list.map(pregonaOrderView) });
    } catch (e: any) {
      console.error('Pregona pedidos:', e);
      return NextResponse.json({ ok: false, error: 'falla temporal, reintente' }, { status: 500 });
    }
  });
}
