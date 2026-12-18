import { NextRequest, NextResponse } from 'next/server';
import { runWithOrg } from '@/lib/server/tenant';
import { rawDb } from '@/lib/server/supabase';
import { logiGhoSecret, logiGhoUpdate, noteLogiGho, rememberNotice, signatureOk } from '@/lib/server/logigho';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

// LogiGho → Konnexa: a guide changed (Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature).
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const org = String(params.orgId || '');
  if (!/^[\w-]{1,80}$/.test(org)) return json({ ok: false, error: 'tienda no encontrada' }, 404);
  const { data: exists } = await rawDb().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!exists) return json({ ok: false, error: 'tienda no encontrada' }, 404);
  const raw = await req.text();
  return runWithOrg(org, async () => {
    const cfg = await logiGhoSecret(org);
    if (!cfg.connected) return json({ ok: false, error: 'LogiGho no está activado en esta tienda' }, 403);
    // LogiGho shows the key only after creating the notice: until it's saved here, notices (like the test) are
    // received and noted, but nothing changes.
    if (!cfg.secret) {
      await noteLogiGho('Llegó un aviso de LogiGho, pero falta pegar la clave whsec_ en Konnexa: no se cambió nada.', 10);
      return json({ ok: true, aviso: 'recibido; falta la clave en Konnexa' });
    }
    const id = req.headers.get('webhook-id') || '';
    if (!signatureOk(cfg.secret, id, req.headers.get('webhook-timestamp') || '', raw, req.headers.get('webhook-signature') || '')) {
      await noteLogiGho('Aviso rechazado: la firma no coincide con la clave guardada (¿es la clave whsec_ de este aviso?).', 10);
      return json({ ok: false, error: 'firma no válida' }, 401);
    }
    if (cfg.seen.includes(id)) return json({ ok: true, repetido: true });
    let body: any = null;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ ok: false, error: 'JSON no válido' }, 400);
    }
    const r = await logiGhoUpdate(body).catch((e) => ({ ok: false, status: 500, result: `Error: ${String(e?.message || e).slice(0, 150)}` }));
    await noteLogiGho(r.result);
    if (r.status !== 500) await rememberNotice(id);
    // Answer 2xx unless it's worth retrying: an order we can't find won't appear by retrying.
    return json({ ok: r.ok, resultado: r.result }, r.status === 500 ? 500 : 200);
  });
}
