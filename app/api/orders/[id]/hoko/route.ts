import { currentOrgId } from '@/lib/server/tenant';
import { sendOrderToHoko } from '@/lib/server/hoko-orders';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// "Enviar a Hoko": creates this order in Hoko (once; already sent → returns its Hoko number).
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  try {
    await currentOrgId();
    const r = await sendOrderToHoko(params.id);
    return r.ok ? ok({ hokoOrderId: r.hokoOrderId, courier: r.courier || null, already: Boolean(r.already) }) : fail(r.error, 400);
  } catch (e) {
    return failFrom(e);
  }
}
