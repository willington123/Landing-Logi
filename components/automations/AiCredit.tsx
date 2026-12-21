'use client';

// Claude credits: a bar under the header in the whole panel when the AI stopped (no credits, bad key, plan replies
// used up) or the balance the store loaded is running low; and, in Automatizaciones → Asistente, the balance card.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Loader2, Wallet } from 'lucide-react';
import { isCloud } from '@/lib/cloud';

export interface AiStatus {
  connected: boolean;
  own: boolean; // the store pays Anthropic directly
  health: { problem: 'no_credit' | 'bad_key' | 'plan_used' | null; at?: string };
  spend: { month: number; balance: number | null; balanceAt: string | null; left: number | null };
  plan: { used: number; left: number } | null;
}

const usd = (n: number) => `US$${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const time = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const LOW = (s: AiStatus['spend']) => s.balance !== null && s.left !== null && (s.left <= 2 || s.left <= s.balance * 0.15);

function useAiStatus(poll = false) {
  const [st, setSt] = useState<AiStatus | null>(null);
  const load = useCallback(() => {
    fetch('/api/ai-status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d.success && setSt(d))
      .catch(() => {});
  }, []);
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    isCloud().then((c) => {
      if (!c) return;
      load();
      if (poll) t = setInterval(load, 3 * 60_000);
    });
    return () => t && clearInterval(t);
  }, [load, poll]);
  return { st, load };
}

// Under the header, on every page.
export default function AiCreditBar() {
  const { st } = useAiStatus(true);
  if (!st || !st.connected && !st.health.problem) return null;
  const p = st.health.problem;
  if (p) {
    const text =
      p === 'no_credit'
        ? 'Claude se quedó sin créditos: el asistente de WhatsApp no está respondiendo'
        : p === 'bad_key'
          ? 'La clave de Claude no funciona: el asistente de WhatsApp no está respondiendo'
          : 'Se acabaron las respuestas de IA de tu plan este mes: el asistente no está respondiendo';
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-2 bg-red-600 text-white text-[13px] flex flex-wrap items-center gap-x-3 gap-y-1">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span className="flex-1 min-w-[200px] font-medium">
          {text}
          {st.health.at ? ` (desde el ${time(st.health.at)})` : '.'}
        </span>
        {p === 'no_credit' ? (
          <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2 whitespace-nowrap">
            Recargar en Anthropic
          </a>
        ) : (
          <Link href={p === 'plan_used' ? '/plan' : '/integrations'} className="font-semibold underline underline-offset-2 whitespace-nowrap">
            {p === 'plan_used' ? 'Ver plan' : 'Revisar la clave'}
          </Link>
        )}
        <span className="text-[11.5px] text-white/80 w-full sm:w-auto">Se quita solo cuando Claude vuelva a responder.</span>
      </div>
    );
  }
  const lowPlan = st.plan && st.plan.left <= 30;
  if (st.own && LOW(st.spend)) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-2 bg-amber-50 border-b border-amber-200 text-[13px] text-amber-900 flex items-center gap-2">
        <Wallet className="w-4 h-4 shrink-0" />
        <span className="flex-1">Al saldo de Claude le quedan unos {usd(st.spend.left || 0)}. Recárgalo antes de que el asistente deje de responder.</span>
        <Link href="/automations#asistente" className="font-semibold underline underline-offset-2 whitespace-nowrap">
          Ver saldo
        </Link>
      </div>
    );
  }
  if (!st.own && lowPlan) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-2 bg-amber-50 border-b border-amber-200 text-[13px] text-amber-900 flex items-center gap-2">
        <Wallet className="w-4 h-4 shrink-0" />
        <span className="flex-1">Te quedan {st.plan!.left} respuestas de IA este mes.</span>
        <Link href="/plan" className="font-semibold underline underline-offset-2 whitespace-nowrap">
          Comprar más
        </Link>
      </div>
    );
  }
  return null;
}

// The bar shows what is LEFT (full = all of it).
// Automatizaciones → Asistente: how much of the Claude balance is left (estimated) and what this month cost.
export function AiCreditCard() {
  const { st, load } = useAiStatus();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!st || (!st.connected && !st.health.problem)) return null;

  if (!st.own) {
    if (!st.plan) return null;
    const total = st.plan.used + st.plan.left;
    const pct = total ? Math.max(0, (st.plan.left / total) * 100) : 0;
    return (
      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
        <p className="text-[13px] font-semibold text-slate-900">🔋 Respuestas de IA de tu plan</p>
        <Bar pct={pct} warn={st.plan.left <= 30} />
        <p className="text-[12px] text-slate-600">
          Usaste {st.plan.used} este mes · te quedan <b>{st.plan.left}</b>.{' '}
          <Link href="/plan" className="font-semibold text-brand-navy underline">
            Comprar más
          </Link>
        </p>
      </div>
    );
  }

  const s = st.spend;
  const save = async (balance: number | null) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch('/api/ai-status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ balance }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      setValue('');
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const pct = s.balance && s.left !== null ? Math.min(100, Math.max(0, (s.left / s.balance) * 100)) : 0;
  return (
    <div className={`rounded-xl border p-3 space-y-2 ${st.health.problem ? 'border-red-300 bg-red-50/50' : 'border-slate-200'}`}>
      <p className="text-[13px] font-semibold text-slate-900">🔋 Saldo de Claude</p>
      {st.health.problem === 'no_credit' && <p className="text-[12.5px] font-semibold text-red-700">Se acabaron los créditos: el asistente no responde. Recarga y escribe abajo cuánto cargaste.</p>}
      {s.balance !== null && s.left !== null ? (
        <>
          <Bar pct={pct} warn={LOW(s)} />
          <p className="text-[12px] text-slate-600">
            Quedan unos <b>{usd(s.left)}</b> de {usd(s.balance)} que cargaste el {time(s.balanceAt || undefined)}
          </p>
        </>
      ) : (
        <p className="text-[12px] text-slate-600">Escribe cuánto saldo tienes en Anthropic y Konnexa te muestra cuánto queda y te avisa antes de que se acabe.</p>
      )}
      <p className="text-[11.5px] text-slate-500">Gastado este mes ≈ {usd(s.month)} (asistente, seguimientos y landings, a precios de lista; puede variar un poco del cobro real).</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-slate-600">{s.balance ? 'Recargué / tengo ahora:' : 'Tengo de saldo:'}</span>
        <div className="flex items-center h-9 rounded-lg border border-slate-200 bg-white px-2 w-28">
          <span className="text-[12px] text-slate-400 mr-1">US$</span>
          <input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder="20" className="w-full text-[13px] outline-none" aria-label="Saldo en dólares" />
        </div>
        <button onClick={() => save(Number(value.replace(',', '.')))} disabled={busy || !value} className="h-9 px-3 rounded-lg bg-slate-900 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-40">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Guardar
        </button>
        <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-brand-navy underline">
          Ver mi saldo en Anthropic
        </a>
      </div>
      <p className="text-[11px] text-slate-400">Anthropic no deja que Konnexa lea tu saldo: míralo en su página (Billing) y escríbelo aquí cada vez que recargues.</p>
      {err && <p className="text-[12px] text-red-600">{err}</p>}
    </div>
  );
}

function Bar({ pct, warn }: { pct: number; warn: boolean }) {
  return (
    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label="Saldo que queda" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${warn || pct <= 15 ? 'bg-red-500' : pct <= 35 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.max(2, pct)}%` }} />
    </div>
  );
}
