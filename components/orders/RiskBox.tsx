'use client';

// "Riesgo de devolución" (lib/risk.ts): the mark in the lists and the reasons in the order detail.
import React, { useEffect, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { orderOrgHeaders } from '@/lib/inbox-stores';
import { riskKey, type Risk } from '@/lib/risk';
import type { OrderItem } from '@/lib/types';

const LABEL = { high: 'Riesgo alto', some: 'Con riesgo' };

const asksChange = (r: Risk) => r.reasons.some((x) => x.id === 'change');

export function RiskBadge({ risk }: { risk?: Risk }) {
  if (!risk) return null;
  return (
    <span
      title={risk.reasons.map((r) => r.text).join('\n')}
      className={`text-[10px] font-semibold font-sans px-1.5 py-0.5 rounded whitespace-nowrap ${risk.level === 'high' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}
    >
      {asksChange(risk) ? 'Pidió un cambio' : LABEL[risk.level]}
    </span>
  );
}

export default function RiskBox({ order, risk, onChanged }: { order: OrderItem; risk?: Risk; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = riskKey(order);
  useEffect(() => {
    setBusy(false);
    setError('');
  }, [key, risk]);
  if (!risk) return null;

  const reviewed = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...orderOrgHeaders(order) },
        body: JSON.stringify({ riskReviewed: risk.reasons.map((r) => r.id) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      onChanged(); // the box goes away with the fresh order
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  const high = risk.level === 'high';
  return (
    <section aria-label="Riesgo de devolución" className={`rounded-xl border p-3 space-y-2 ${high ? 'border-red-200 bg-red-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
      <p className={`text-[13px] font-semibold flex items-center gap-1.5 ${high ? 'text-red-800' : 'text-amber-900'}`}>
        <ShieldAlert className="w-4 h-4" /> {asksChange(risk) ? 'No lo envíes así: el cliente pidió un cambio' : high ? 'Riesgo alto de devolución' : 'Puede devolverse'}
      </p>
      <ul className="list-disc pl-5 space-y-1 text-[13px] text-slate-800">
        {risk.reasons.map((r) => (
          <li key={r.id}>{r.text}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={reviewed} disabled={busy} className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-semibold text-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Ya lo revisé
        </button>
        <span className="text-[12px] text-slate-600">{asksChange(risk) ? 'Haz el cambio en «Editar pedido» y donde lo despaches (Shopify, Dropi…).' : 'Confirma con el cliente antes de enviarlo.'}</span>
      </div>
      {error && <p role="alert" className="text-[12px] text-red-600">{error}</p>}
    </section>
  );
}
