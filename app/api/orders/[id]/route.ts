import { NextRequest, NextResponse } from 'next/server';
import { cloudEnabled, db, editOrder, patchOrderData, updateOrderAddress, updateOrderCustomer, updateOrderStatus } from '@/lib/server/db';
import type { OrderItem, OrderStatus } from '@/lib/types';
import { getAgents, myAgent } from '@/lib/server/crm-store';
import { getUser } from '@/lib/server/accounts';
import { sessionUserId } from '@/lib/server/tenant';
import { sellables } from '@/lib/server/products';
import { fail, failFrom, ok } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

async function whoAmI(): Promise<string | null> {
  const uid = sessionUserId();
  if (!uid) return null;
  const agent = await myAgent(await getAgents()).catch(() => null);
  if (agent) return agent.name;
  const user = await getUser(uid).catch(() => null);
  return (user?.name || user?.email?.split('@')[0] || null)?.slice(0, 60) || null;
}

const STATUSES: OrderStatus[] = ['pending_call', 'calling', 'confirmed_by_voice', 'needs_review', 'unanswered', 'retry_scheduled', 'cancelled', 'shipped', 'admitted', 'delivered', 'returned', 'duplicate', 'no_coverage'];

// One order (the search opens it before the list has loaded).
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return fail('La base de datos no está configurada.', 503);
  try {
    const { data, error } = await (await db()).from('orders').select('data, status').eq('id', params.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return fail('Este pedido ya no existe.', 404);
    return ok({ order: { ...(data.data as object), status: data.status } });
  } catch (e: any) {
    return failFrom(e);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!cloudEnabled()) return NextResponse.json({ success: false, error: 'La base de datos no está configurada.' }, { status: 503 });
  try {
    const body = await req.json().catch(() => ({}));
    const { status } = body;
    // "Ya está en Dropi", marked by hand: { inDropi: boolean, dropiRef? }
    if (status === undefined && body.inDropi !== undefined) {
      const inDropi = body.inDropi
        ? { at: new Date().toISOString(), by: await whoAmI(), ref: String(body.dropiRef ?? '').trim().slice(0, 40) || null }
        : null;
      await patchOrderData(params.id, { inDropi });
      return NextResponse.json({ success: true, inDropi });
    }
    // "Ya lo revisé" in the return risk warning: { riskReviewed: string[] } (the reasons checked)
    if (status === undefined && Array.isArray(body.riskReviewed)) {
      const reasons = body.riskReviewed.filter((x: unknown): x is string => typeof x === 'string' && /^[a-z]{1,20}$/.test(x)).slice(0, 10);
      const { data: found, error } = await (await db()).from('orders').select('data').eq('id', params.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!found) return fail('Pedido no encontrado.', 404);
      const before = ((found.data as OrderItem).riskReviewed?.reasons || []).filter((x) => !reasons.includes(x));
      const riskReviewed = { at: new Date().toISOString(), by: await whoAmI(), reasons: [...before, ...reasons] };
      const saved = await (await db()).from('orders').update({ data: { ...(found.data as object), riskReviewed } }).eq('id', params.id);
      if (saved.error) throw new Error(saved.error.message);
      return ok({ riskReviewed });
    }
    // "Editar pedido": { edit: { customerName, phone, department, city, address, notes, productId?, offerName?, units, totalAmount } }
    if (status === undefined && body.edit && typeof body.edit === 'object') {
      const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
      const e = body.edit;
      const customerName = clean(e.customerName, 80);
      const phone = clean(e.phone, 30).replace(/[^\d+\s()-]/g, '');
      const digits = phone.replace(/\D/g, '');
      const address = clean(e.address, 240);
      const city = clean(e.city, 80);
      const units = Math.round(Number(e.units));
      const totalAmount = Math.round(Number(String(e.totalAmount ?? '').replace(/[^\d]/g, '')));
      const bad = (error: string) => NextResponse.json({ success: false, error }, { status: 400 });
      if (customerName.length < 2) return bad('Escribe el nombre del cliente.');
      if (digits.length < 7 || digits.length > 15) return bad('El teléfono no es válido. Escribe los 10 dígitos del celular.');
      if (address.length < 6 || !city) return bad('Escribe la dirección completa y la ciudad.');
      if (!(units >= 1 && units <= 99)) return bad('Las unidades van de 1 a 99.');
      if (!(totalAmount >= 0) || totalAmount > 100_000_000) return bad('Escribe el total a cobrar (solo números).');
      let product: { id: string; name: string; offerName: string } | null = null;
      if (e.productId) {
        const p = (await sellables(200)).find((l) => l.id === String(e.productId));
        if (!p) return bad('Ese producto ya no existe o no está publicado.');
        const offer = (p.combos || []).find((c) => c.units === units);
        product = { id: p.id, name: p.productName || p.title, offerName: clean(e.offerName, 60) || offer?.name || `${units} ${units === 1 ? 'unidad' : 'unidades'}` };
      }
      const r = await editOrder(params.id, { customerName, phone, department: clean(e.department, 80), city, address, notes: clean(e.notes, 300), document: String(e.document ?? '').replace(/\D/g, '').slice(0, 10), product, units, totalAmount });
      if (!r) return NextResponse.json({ success: false, error: 'Pedido no encontrado.' }, { status: 404 });
      return NextResponse.json({ success: true, order: r.order, phoneChanged: r.phoneChanged });
    }
    // Customer data correction (from Mensajes): { customer: { customerName, phone, address, city, department? } }
    if (status === undefined && body.customer && typeof body.customer === 'object') {
      const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
      const c = body.customer;
      const customerName = clean(c.customerName, 80);
      const phone = clean(c.phone, 30).replace(/[^\d+\s()-]/g, '');
      const digits = phone.replace(/\D/g, '');
      const address = clean(c.address, 240);
      const city = clean(c.city, 80);
      if (customerName.length < 2) return NextResponse.json({ success: false, error: 'Escribe el nombre del cliente.' }, { status: 400 });
      if (digits.length < 7 || digits.length > 15) return NextResponse.json({ success: false, error: 'El teléfono no es válido. Escríbelo con el indicativo del país o los 10 dígitos del celular.' }, { status: 400 });
      if (address.length < 6 || !city) return NextResponse.json({ success: false, error: 'Escribe la dirección completa y la ciudad.' }, { status: 400 });
      const r = await updateOrderCustomer(params.id, { customerName, phone, address, city, department: clean(c.department, 80) });
      if (!r) return NextResponse.json({ success: false, error: 'Pedido no encontrado.' }, { status: 404 });
      return NextResponse.json({ success: true, order: r.order, phoneChanged: r.phoneChanged });
    }
    // Address correction (from Mensajes): { address, city, department? }
    if (status === undefined && body.address !== undefined) {
      const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
      const address = clean(body.address, 240);
      const city = clean(body.city, 80);
      if (address.length < 6 || !city) return NextResponse.json({ success: false, error: 'Escribe la dirección completa y la ciudad.' }, { status: 400 });
      const order = await updateOrderAddress(params.id, { address, city, department: clean(body.department, 80) });
      if (!order) return NextResponse.json({ success: false, error: 'Pedido no encontrado.' }, { status: 404 });
      return NextResponse.json({ success: true, order });
    }
    if (!STATUSES.includes(status)) return NextResponse.json({ success: false, error: 'Estado inválido.' }, { status: 400 });
    // Shipping details given with "Marcar enviado" (saved first, so flows on "Enviado" have the tracking number).
    if (status === 'shipped' && (body.carrier !== undefined || body.trackingNumber !== undefined)) {
      await patchOrderData(params.id, {
        carrier: String(body.carrier ?? '').trim().slice(0, 60) || null,
        trackingNumber: String(body.trackingNumber ?? '').trim().slice(0, 60) || null,
        shippedAt: new Date().toISOString(),
      });
    }
    const uid = sessionUserId();
    await updateOrderStatus(params.id, status, uid ? { uid, name: (await whoAmI()) || 'Equipo' } : undefined);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e.message }, { status: [401, 402, 403].includes((e as any)?.status) ? (e as any).status : 500 });
  }
}
