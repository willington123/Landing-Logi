'use client';

// In the order detail: whether the order is in Pregona (APROBADA / FRENADA and why), the cédula and barrio when the
// order lacks them, and the "Enviar a Pregona" button.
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

const hasBarrio = (o: OrderItem) => Boolean(o.neighborhood?.trim()) || /(^|,)\s*(barrio\s+\S|b\/)/i.test(o.address || '');
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function PregonaOrderStatus({ order, onSent }: { order: OrderItem; onSent?: () => void }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(order.pregona || null);
  const [doc, setDoc] = useState(order.document || '');
  const [barrio, setBarrio] = useState(order.neighborhood || '');
  useEffect(() => {
    pregonaConnected().then(setOn);
  }, []);
  useEffect(() => {
    setState(order.pregona || null);
    setDoc(order.document || '');
    setBarrio(order.neighborhood || '');
  }, [order.id, order.pregona, order.document, order.neighborhood]);
  if (!on && !state?.id) return null;

  const send = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/pregona`, { method: 'POST', headers: { ...orderOrgHeaders(order), 'Content-Type': 'application/json' }, body: JSON.stringify({ document: doc, neighborhood: barrio }) });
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
      </div>
    );

  const can = order.status !== 'cancelled';
  const frenada = state?.estado === 'FRENADA';
  const needDoc = !(order.document || '').replace(/\D/g, '');
  const needBarrio = !hasBarrio(order);
  return (
    <div className={`p-3 rounded-xl border space-y-2 ${frenada ? 'bg-red-50/60 border-red-100' : 'bg-amber-50/60 border-amber-100'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold inline-flex items-center gap-1.5 ${frenada ? 'text-red-800' : 'text-amber-900'}`}>
          {frenada ? <AlertTriangle className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />} Pregona
          {frenada && state?.id && <span className="font-mono font-normal">· {state.id} · FRENADA</span>}
        </span>
        {can && (
          <button type="button" onClick={send} disabled={busy || (needDoc && !doc.replace(/\D/g, '')) || (needBarrio && !barrio.trim())} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {frenada ? 'Reenviar corregido' : state?.error ? 'Reintentar' : 'Enviar a Pregona'}
          </button>
        )}
      </div>
      {frenada && state?.problemas?.length ? (
        <ul className="text-[12.5px] text-red-700 list-disc pl-5">
          {state.problemas.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      ) : null}
      {frenada && <p className="text-[12px] text-slate-600">Corrige el dato (dirección, ciudad, teléfono…) en el pedido y pulsa «Reenviar corregido». O pide a Pregona que la corrija allá.</p>}
      {can && (needDoc || needBarrio) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {needDoc && (
            <label className="text-[12px] text-slate-700">
              Cédula de quien recibe
              <input inputMode="numeric" value={doc} onChange={(e) => setDoc(e.target.value.replace(/\D/g, '').slice(0, 15))} placeholder="Solo números" className="mt-0.5 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
            </label>
          )}
          {needBarrio && (
            <label className="text-[12px] text-slate-700">
              Barrio
              <input value={barrio} onChange={(e) => setBarrio(e.target.value.slice(0, 120))} placeholder="Ej. Laureles" className="mt-0.5 block w-full h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px]" />
            </label>
          )}
        </div>
      )}
      <p className="text-[12.5px] text-slate-600">{state?.error ? <span className="text-red-600">{state.error}</span> : !can ? 'Pedido cancelado: no se envía.' : frenada ? null : 'Aún no está en Pregona.'}</p>
    </div>
  );
}
