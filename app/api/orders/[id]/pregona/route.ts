import { currentOrgId } from '@/lib/server/tenant';
import { sendOrderToPregona } from '@/lib/server/pregona-orders';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Enviar a Pregona": { document?, neighborhood? } fill what the order lacks, then the sale goes (again, if it was FRENADA).
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    await currentOrgId();
    const b = await req.json().catch(() => ({}));
    const r = await sendOrderToPregona(params.id, { document: typeof b.document === 'string' ? b.document : undefined, neighborhood: typeof b.neighborhood === 'string' ? b.neighborhood : undefined });
    return r.ok ? ok({ pregona: r.state, already: Boolean(r.already) }) : fail(r.error, 400);
  } catch (e) {
    return failFrom(e);
  }
}
