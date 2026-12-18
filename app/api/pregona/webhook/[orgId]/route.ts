import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { notePregonaHook, pregonaCaller, pregonaShippingUpdate } from '@/lib/server/pregona-hook';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Pregona → Konnexa: the carrier's status of a sale. JSON { id_externo, guia, transportadora, estado, novedad?, url_guia?, fecha? },
// or a list of them. Authorization: Bearer <llave de Konnexa> (or ?k=).
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const who = await pregonaCaller(req, params.orgId);
  if (!who.ok) return NextResponse.json({ ok: false, error: who.error }, { status: who.status });
  let body: any = null;
  const raw = await req.text();
  try {
    body = JSON.parse(raw);
  } catch {
    body = Object.fromEntries(new URLSearchParams(raw));
  }
  return runWithOrg(params.orgId, async () => {
    const items = (Array.isArray(body) ? body : Array.isArray(body?.envios) ? body.envios : [body]).slice(0, 50);
    const out: { id_externo: string; ok: boolean; resultado: string }[] = [];
    for (const it of items) {
      const r = await pregonaShippingUpdate(it).catch((e) => ({ ok: false, status: 500, result: `Error: ${String(e?.message || e).slice(0, 150)}` }));
      out.push({ id_externo: String(it?.id_externo ?? ''), ok: r.ok, resultado: r.result });
      await notePregonaHook(r.result);
    }
    if (items.length === 1) {
      const r = out[0];
      return NextResponse.json({ ok: r.ok, resultado: r.resultado }, { status: r.ok ? 200 : /no está en Konnexa/.test(r.resultado) ? 404 : /^Error/.test(r.resultado) ? 500 : 400 });
    }
    return NextResponse.json({ ok: out.every((r) => r.ok), resultados: out });
  });
}
