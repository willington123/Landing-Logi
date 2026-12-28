import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled, deleteOrders, ordersPage } from '@/lib/server/db';
import { findOrders } from '@/lib/server/order-facts';
import { ORDERS_PAGE } from '@/lib/orders-sync';
import { maybeRunScheduled } from '@/lib/server/scheduled';
import { requireManager } from '@/lib/server/integrations-api';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    // ?q=: orders by number, customer, phone or guide among all of them (the panel only holds the newest).
    const q = req.nextUrl.searchParams.get('q');
    if (q !== null) return NextResponse.json({ success: true, orders: (await findOrders(q.slice(0, 80), 60)).map((x) => x.order) });
    // ?offset=500: the next page of older orders (the panel joins them, see lib/cloud.ts).
    const offset = Math.min(1_000_000, Math.max(0, Math.floor(Number(req.nextUrl.searchParams.get('offset')) || 0)));
    // With Pedidos open, overdue WhatsApp templates and calls go out even if the scheduled task isn't running.
    if (!offset) maybeRunScheduled(req.nextUrl.origin, 'panel');
    return NextResponse.json({ success: true, ...(await ordersPage(offset, ORDERS_PAGE)) });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}

// Admin: delete one or more orders. Body: { ids: string[] }.
export async function DELETE(req: NextRequest) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    await requireManager('eliminar pedidos');
    const { ids } = await req.json().catch(() => ({}));
    const valid = Array.isArray(ids) ? Array.from(new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)))) : [];
    if (!valid.length || valid.length > 1000) return NextResponse.json({ success: false, error: 'No hay pedidos válidos para eliminar.' }, { status: 400 });
    const deleted = await deleteOrders(valid);
    return NextResponse.json({ success: true, deleted });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
