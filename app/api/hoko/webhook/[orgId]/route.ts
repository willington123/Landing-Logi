import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { runWithOrg } from '@/lib/server/tenant';
import { rawDb } from '@/lib/server/supabase';
import { storedIntegrations, updateIntegrations } from '@/lib/server/integrations';
import { hokoGuideUpdate } from '@/lib/server/hoko-orders';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Hoko → Konnexa: a guide changed status. Hoko doesn't sign its calls, so the URL carries the store's secret (?k=).
export async function POST(req: NextRequest, { params }: { params: { orgId: string } }) {
  const org = String(params.orgId || '');
  if (!/^[\w-]{1,80}$/.test(org)) return NextResponse.json({ ok: false }, { status: 404 });
  const { data } = await rawDb().from('organizations').select('id').eq('id', org).maybeSingle();
  if (!data) return NextResponse.json({ ok: false }, { status: 404 });
  const s = (await storedIntegrations(org)).hoko;
  const key = req.nextUrl.searchParams.get('k') || '';
  if (!s?.hookKey || !same(key, s.hookKey)) return NextResponse.json({ ok: false, error: 'clave no válida' }, { status: 401 });
  const raw = await req.text();
  let body: any = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = Object.fromEntries(new URLSearchParams(raw)); // in case Hoko posts a form
  }
  return runWithOrg(org, async () => {
    const result = await hokoGuideUpdate(body).catch((e) => `Error: ${String(e?.message || e).slice(0, 150)}`);
    // Last updates, to check the setup from Integraciones → Hoko.
    await updateIntegrations((st) =>
      st.hoko ? { ...st, hoko: { ...st.hoko, log: [{ at: new Date().toISOString(), result }, ...(st.hoko.log || [])].slice(0, 15) } } : st,
    ).catch(() => {});
    return NextResponse.json({ ok: true });
  });
}
