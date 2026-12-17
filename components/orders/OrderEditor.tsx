'use client';

// In the order detail: what was sold (product, offer, units) and "Editar pedido" to change the product, the units,
// the total or the customer's data. Warns when the order is already in a carrier (the change doesn't travel there).
import React, { useEffect, useMemo, useState } from 'react';
import { orderOrgHeaders } from '@/lib/inbox-stores';
import { Loader2, Package, Pencil } from 'lucide-react';
import type { OrderItem } from '@/lib/types';

interface Sellable {
  id: string;
  name: string;
  kind: 'landing' | 'product';
  offers: { units: number; name: string; price: number }[];
}

const cop = (n: number) => `$${Math.round(n || 0).toLocaleString('es-CO')}`;
const digits = (s: string) => s.replace(/\D/g, '');

export default function OrderEditor({ order, onSaved }: { order: OrderItem; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Sellable[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const init = () => ({
    productId: order.landingPageId || '',
    units: String(order.units || 1),
    total: String(order.totalAmount || ''),
    customerName: order.customerName || '',
    phone: order.phone || '',
    department: order.department || '',
    city: order.city || '',
    address: order.address || '',
    notes: order.notes || '',
    document: order.document || '',
  });
  const [f, setF] = useState(init);
  useEffect(() => {
    setOpen(false);
    setDone(null);
    setError(null);
    setF(init());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    if (!open || items) return;
    fetch('/api/products', { cache: 'no-store', headers: orderOrgHeaders(order) })
      .then((r) => r.json())
      .then((d) => setItems(Array.isArray(d?.sellables) ? d.sellables : []))
      .catch(() => setItems([]));
  }, [open, items, order]);

  const product = useMemo(() => items?.find((i) => i.id === f.productId) || null, [items, f.productId]);
  const set = (k: keyof ReturnType<typeof init>, v: string) => setF((cur) => ({ ...cur, [k]: v }));
  const pickProduct = (id: string) => {
    const p = items?.find((i) => i.id === id);
    const offer = p?.offers.find((o) => o.units === Number(f.units)) || p?.offers[0];
    setF((cur) => ({ ...cur, productId: id, ...(offer ? { units: String(offer.units), total: String(offer.price) } : {}) }));
  };
  const pickOffer = (units: number) => {
    const offer = product?.offers.find((o) => o.units === units);
    setF((cur) => ({ ...cur, units: String(units), ...(offer ? { total: String(offer.price) } : {}) }));
  };

  // Where the order already is: the edit stays in Konnexa only.
  const sentTo = [
    order.pregona?.estado === 'APROBADA' ? 'Pregona (venta aprobada)' : null,
    order.hoko?.orderId ? 'Hoko' : null,
    order.dropi?.orderId ? 'Dropi' : null,
    order.trackingNumber ? 'la transportadora (ya tiene guía)' : null,
  ].filter(Boolean);
  const frenada = order.pregona?.estado === 'FRENADA';

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const productChanged = f.productId && f.productId !== order.landingPageId;
      const offer = product?.offers.find((o) => o.units === Number(f.units));
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...orderOrgHeaders(order) },
        body: JSON.stringify({
          edit: {
            customerName: f.customerName,
            phone: f.phone,
            department: f.department,
            city: f.city,
            address: f.address,
            notes: f.notes,
            document: f.document,
            units: Number(f.units),
            totalAmount: Number(digits(f.total)),
            ...(productChanged || (f.productId && offer) ? { productId: f.productId, offerName: offer?.name || '' } : {}),
          },
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setOpen(false);
      setDone(frenada ? 'Pedido guardado. Ahora toca «Reenviar corregido» en Pregona.' : sentTo.length ? `Pedido guardado en Konnexa. Ya estaba en ${sentTo.join(' y ')}: avísales el cambio allá.` : 'Pedido guardado.');
      onSaved?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const input = 'mt-0.5 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]';
  const label = 'text-[12px] text-slate-600';
  const canEdit = order.status !== 'delivered' && order.status !== 'returned';

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-slate-500 text-xs font-medium inline-flex items-center gap-1">
            <Package className="w-3.5 h-3.5" /> Producto
          </span>
          <p className="font-semibold text-slate-900 text-[13px]">{order.productName}</p>
          <p className="text-slate-500">
            {order.comboName}
            {order.units ? ` · ${order.units} ${order.units === 1 ? 'unidad' : 'unidades'}` : ''} · {cop(order.totalAmount)}
          </p>
        </div>
        {canEdit && !open && (
          <button type="button" onClick={() => (setOpen(true), setDone(null), setF(init()))} className="shrink-0 h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-800 inline-flex items-center gap-1.5 hover:bg-slate-50">
            <Pencil className="w-3.5 h-3.5" /> Editar pedido
          </button>
        )}
      </div>

      {done && <p className="text-[12.5px] text-emerald-700">{done}</p>}

      {open && (
        <div className="space-y-3 border-t border-slate-100 pt-3">
          {sentTo.length > 0 && (
            <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-2">
              Este pedido ya está en {sentTo.join(' y ')}. Lo que cambies aquí queda en Konnexa, pero <b>no viaja solo allá</b>: avísales el cambio.
            </p>
          )}
          {frenada && <p className="text-[12px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2">Pregona frenó esta venta. Corrige aquí y luego toca «Reenviar corregido».</p>}

          <div className="space-y-2">
            <label className={label}>
              Producto
              <select value={f.productId} onChange={(e) => pickProduct(e.target.value)} className={input}>
                {!items && <option value={f.productId}>Cargando…</option>}
                {items && !items.some((i) => i.id === f.productId) && <option value={f.productId}>{order.productName} (como llegó)</option>}
                {items?.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.kind === 'product' ? ' (WhatsApp)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {product && product.offers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {product.offers.map((o) => (
                  <button key={o.units} type="button" onClick={() => pickOffer(o.units)} className={`rounded-lg border px-2.5 py-1.5 text-[12px] ${Number(f.units) === o.units ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'}`}>
                    {o.name} · {cop(o.price)}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className={label}>
                Unidades
                <input inputMode="numeric" value={f.units} onChange={(e) => set('units', digits(e.target.value).slice(0, 2))} className={input} />
              </label>
              <label className={label}>
                Total a cobrar
                <input inputMode="numeric" value={f.total} onChange={(e) => set('total', digits(e.target.value).slice(0, 9))} className={input} />
              </label>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[12.5px] font-semibold text-slate-900">Cliente y entrega</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className={label}>
                Nombre
                <input value={f.customerName} onChange={(e) => set('customerName', e.target.value)} className={input} />
              </label>
              <label className={label}>
                Celular
                <input inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} className={input} />
              </label>
              <label className={label}>
                Departamento
                <input value={f.department} onChange={(e) => set('department', e.target.value)} className={input} />
              </label>
              <label className={label}>
                Ciudad
                <input value={f.city} onChange={(e) => set('city', e.target.value)} className={input} />
              </label>
            </div>
            <label className={`${label} block`}>
              Dirección (con barrio)
              <input value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="Calle 10 # 43-20, Apto 301, Barrio Laureles" className={input} />
            </label>
            <label className={`${label} block`}>
              Cédula (opcional: 5 a 10 números, no el celular; si no la sabes, déjala vacía)
              <input inputMode="numeric" value={f.document} onChange={(e) => set('document', digits(e.target.value).slice(0, 10))} className={input} />
            </label>
            <label className={`${label} block`}>
              Notas
              <input value={f.notes} onChange={(e) => set('notes', e.target.value)} className={input} />
            </label>
          </div>

          {error && <p className="text-[12.5px] text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={busy} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Guardar cambios
            </button>
            <button type="button" onClick={() => (setOpen(false), setError(null))} className="h-10 px-4 rounded-lg border border-slate-200 text-[13px] text-slate-700">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
