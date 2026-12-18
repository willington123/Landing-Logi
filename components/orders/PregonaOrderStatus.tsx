'use client';

// In the order detail: whether the order is in Pregona (APROBADA / FRENADA and why) and the "Enviar a Pregona" button.
// Nothing is asked here: the customer's data travel from the order as they are.
import React, { useEffect, useState } from 'react';
import { orderOrgHeaders } from '@/lib/inbox-stores';
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react';
import type { OrderItem } from '@/lib/types';

let connected: Promise<boolean> | null = null;
const pregonaConnected = () =>
  (connected ||= fetch('/api/integrations/pregona', { cache: 'no-store' })
    .then((r) => r.json())
    .then((d) => Boolean(d?.connected))
    .catch(() => false));

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function PregonaOrderStatus({ order, onSent }: { order: OrderItem; onSent?: () => void }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(order.pregona || null);
  useEffect(() => {
    pregonaConnected().then(setOn);
  }, []);
  useEffect(() => {
    setState(order.pregona || null);
  }, [order.id, order.pregona]);
  if (!on && !state?.id) return null;
  // Shopify orders reach Pregona straight from Shopify: Konnexa only sends the orders created in Konnexa.
  if (order.source === 'shopify' && !state?.id)
    return <p className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-[12.5px] text-slate-600">Pedido de Shopify: llega a Pregona directo desde Shopify. Konnexa solo envía los pedidos creados en Konnexa.</p>;

  const send = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/pregona`, { method: 'POST', headers: { ...orderOrgHeaders(order), 'Content-Type': 'application/json' }, body: '{}' });
      const d = await res.json().catch(() => ({}));
      if (d.success) setState(d.pregona);
      else setState({ ...(state || {}), error: d.error || `HTTP ${res.status}` });
      onSent?.();
    } finally {
      setBusy(false);
    }
  };

  const cancel = state?.cancel;
  if (state?.estado === 'APROBADA' || state?.estado === 'CANCELADA')
    return (
      <div className={`p-3 rounded-xl border text-[13px] space-y-1 ${state.estado === 'CANCELADA' ? 'bg-slate-50 border-slate-200' : 'bg-emerald-50/70 border-emerald-100'}`}>
        <span className={`flex items-center gap-2 ${state.estado === 'CANCELADA' ? 'text-slate-700' : 'text-emerald-900'}`}>
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            En Pregona · <b className="font-mono">{state.id}</b> · {state.estado === 'CANCELADA' ? 'cancelada' : 'aprobada'}
            {state.sentAt && <span className="opacity-70"> · {when(state.sentAt)}</span>}
            {state.repetida && <span className="opacity-70"> · ya estaba</span>}
          </span>
        </span>
        {cancel && !cancel.cancelled && <p className="text-[12.5px] text-red-600">No se pudo cancelar en Pregona: {cancel.reason}</p>}
        {order.shipStatus && (
          <div className="pt-1 space-y-0.5">
            <p className="text-[12.5px] text-slate-800">
              🚚 Envío: <b>{order.shipStatus.text}</b>
              {order.trackingNumber && <span> · guía {order.trackingNumber}</span>}
              {order.carrier && <span> · {order.carrier}</span>}
              <span className="text-slate-500"> · {when(order.shipStatus.at)}</span>
            </p>
            {order.shipStatus.novelty && <p className="text-[12.5px] text-amber-800">Novedad: {order.shipStatus.novelty}</p>}
            {(order.shipStatus.history || []).length > 1 && (
              <details className="text-[12px] text-slate-600">
                <summary className="cursor-pointer">Historial del envío</summary>
                <ul className="mt-1 space-y-0.5">
                  {order.shipStatus.history!.map((h, i) => (
                    <li key={i}>
                      {when(h.at)} · {h.text}
                      {h.novelty ? ` · ${h.novelty}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    );

  const can = order.status !== 'cancelled' && order.status !== 'duplicate';
  const frenada = state?.estado === 'FRENADA';
  return (
    <div className={`p-3 rounded-xl border space-y-2 ${frenada ? 'bg-red-50/60 border-red-100' : 'bg-amber-50/60 border-amber-100'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold inline-flex items-center gap-1.5 ${frenada ? 'text-red-800' : 'text-amber-900'}`}>
          {frenada ? <AlertTriangle className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />} Pregona
          {frenada && state?.id && <span className="font-mono font-normal">· {state.id} · FRENADA</span>}
        </span>
        {can && (
          <button type="button" onClick={send} disabled={busy} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {frenada ? 'Reenviar corregido' : state?.error ? 'Reintentar' : 'Enviar a Pregona'}
          </button>
        )}
      </div>
      {frenada && state?.problemas?.length ? (
        <ul className="text-[12.5px] list-disc pl-5 space-y-0.5">
          {state.problemas.map((p, i) =>
            /^la huella/i.test(p) ? (
              // Pregona's customer score: information, not a reason to fix.
              <li key={i} className="text-emerald-700">
                {p.replace(/^La Huella:\s*green,?/i, 'Huella del cliente: buena,')} <span className="text-slate-500">(dato informativo, no hay que corregirlo)</span>
              </li>
            ) : (
              <li key={i} className="text-red-700">{p}</li>
            ),
          )}
        </ul>
      ) : null}
      {frenada && <p className="text-[12px] text-slate-600">Toca «Editar pedido» arriba, corrige el dato (dirección, ciudad, cédula…) y luego pulsa «Reenviar corregido». O pide a Pregona que la corrija allá.</p>}
      <p className="text-[12.5px] text-slate-600">{state?.error ? <span className="text-red-600">{state.error}</span> : !can ? 'Pedido cancelado: no se envía.' : frenada ? null : 'Aún no está en Pregona.'}</p>
    </div>
  );
}
