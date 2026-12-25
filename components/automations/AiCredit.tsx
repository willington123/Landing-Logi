'use client';

// Claude credits: a bar under the header in the whole panel when the AI stopped (no credits, bad key, plan replies
// used up) or, for the platform admin, the balance is running low; and, in Automatizaciones → Asistente, the plan's
// replies left. The key and the balance are in Admin plataforma → IA (components/admin/AiPanel.tsx).
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Wallet } from 'lucide-react';
import { isCloud } from '@/lib/cloud';

interface AiStatus {
  connected: boolean;
  admin: boolean; // platform admin
  health: { problem: 'no_credit' | 'bad_key' | 'plan_used' | 'paused' | null; at?: string };
  spend: { balance: number | null; left: number | null } | null; // only for the platform admin
  plan: { used: number; left: number; saver: { used: number; left: number } } | null; // saver = "modo económico", after the plan's
}

export const usd = (n: number) => `US$${n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const time = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const LOW = (s: { balance: number | null; left: number | null }) => s.balance !== null && s.left !== null && (s.left <= 2 || s.left <= s.balance * 0.15);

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
  if (!st || (!st.connected && !st.health.problem)) return null;
  const p = st.health.problem;
  if (p) {
    const text =
      p === 'no_credit'
        ? 'Claude se quedó sin créditos: el asistente no está respondiendo en ninguna tienda'
        : p === 'bad_key'
          ? 'La clave de Claude no funciona: el asistente no está respondiendo en ninguna tienda'
          : p === 'paused'
            ? 'El asistente con IA está en pausa por un problema nuestro y ya nos llegó el aviso. Mientras tanto, responde tú los chats'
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
        ) : p === 'paused' ? null : (
          <Link href={p === 'plan_used' ? '/plan' : '/admin#ia'} className="font-semibold underline underline-offset-2 whitespace-nowrap">
            {p === 'plan_used' ? 'Comprar más' : 'Cambiar la clave'}
          </Link>
        )}
        <span className="text-[11.5px] text-white/80 w-full sm:w-auto">Este aviso se quita solo cuando la IA vuelva a responder.</span>
      </div>
    );
  }
  const saving = Boolean(st.plan && st.plan.left <= 0 && st.plan.saver.left > 0);
  const lowPlan = st.plan && st.plan.left <= 30;
  if (st.spend && LOW(st.spend)) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-2 bg-amber-50 border-b border-amber-200 text-[13px] text-amber-900 flex items-center gap-2">
        <Wallet className="w-4 h-4 shrink-0" />
        <span className="flex-1">Al saldo de Claude le quedan unos {usd(st.spend.left || 0)}. Recárgalo antes de que el asistente deje de responder.</span>
        <Link href="/admin#ia" className="font-semibold underline underline-offset-2 whitespace-nowrap">
          Ver saldo
        </Link>
      </div>
    );
  }
  if (lowPlan) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-2 bg-amber-50 border-b border-amber-200 text-[13px] text-amber-900 flex items-center gap-2">
        <Wallet className="w-4 h-4 shrink-0" />
        <span className="flex-1">
          {saving
            ? 'Se acabaron las respuestas de IA de tu plan. Tu asistente sigue en modo económico, con una IA más sencilla.'
            : `Te quedan ${st.plan!.left} respuestas de IA este mes.${st.plan!.saver.left > 0 ? ' Después, tu asistente sigue en modo económico.' : ''}`}
        </span>
        <Link href="/plan" className="font-semibold underline underline-offset-2 whitespace-nowrap">
          Comprar más
        </Link>
      </div>
    );
  }
  return null;
}

// Automatizaciones → Asistente: the plan's AI replies left this month.
export function AiCreditCard() {
  const { st } = useAiStatus();
  if (!st?.plan) return null;
  const saving = st.plan.left <= 0 && st.plan.saver.left > 0;
  const total = st.plan.used + st.plan.left;
  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2">
      <p className="text-[13px] font-semibold text-slate-900">🔋 Respuestas de IA de tu plan</p>
      <Bar pct={total ? Math.max(0, (st.plan.left / total) * 100) : 0} warn={st.plan.left <= 30} />
      <p className="text-[12px] text-slate-600">
        Usaste {st.plan.used} este mes · te quedan <b>{st.plan.left}</b>.{' '}
        <Link href="/plan" className="font-semibold text-brand-navy underline">
          Comprar más
        </Link>
      </p>
      {(saving || st.plan.saver.used > 0) && (
        <p className="text-[12px] text-slate-600">
          Modo económico: {st.plan.saver.used.toLocaleString('es-CO')} respuestas este mes, sin costo extra.{saving ? ' Suma respuestas para volver al modelo que elegiste.' : ''}
        </p>
      )}
    </div>
  );
}

// Shows what is LEFT (full = all of it).
export function Bar({ pct, warn }: { pct: number; warn: boolean }) {
  return (
    <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label="Saldo que queda" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full ${warn || pct <= 15 ? 'bg-red-500' : pct <= 35 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.max(2, pct)}%` }} />
    </div>
  );
}
