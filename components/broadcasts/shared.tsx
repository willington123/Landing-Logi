'use client';

// Pieces shared by the screens of Envíos masivos.
import React from 'react';
import type { BroadcastMeta, BroadcastState } from '@/lib/broadcast';

export async function call<T = any>(url: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}
export const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const cop = (n: number) => `$${Math.round(n || 0).toLocaleString('es-CO')}`;
export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-CO')} ${n === 1 ? one : many}`;
export const percent = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)} %` : '—');

export const card = 'bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm';
export const input = 'mt-1 block w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10';
export const primary = 'h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40';
export const secondary = 'h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-40';
export const chip = (on: boolean) => `h-9 px-3 rounded-full border text-[13px] inline-flex items-center gap-1.5 transition ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`;

const PILL: Record<BroadcastState, [string, string]> = {
  draft: ['Sin enviar', 'bg-slate-100 text-slate-600'],
  scheduled: ['Programado', 'bg-sky-50 text-sky-700'],
  running: ['Enviando', 'bg-emerald-50 text-emerald-700'],
  paused: ['En pausa', 'bg-amber-50 text-amber-700'],
  done: ['Terminado', 'bg-slate-100 text-slate-600'],
};
export function StatePill({ b }: { b: Pick<BroadcastMeta, 'state'> }) {
  const [label, style] = PILL[b.state];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${style}`}>
      {b.state === 'running' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
      {label}
    </span>
  );
}
export function Progress({ b }: { b: Pick<BroadcastMeta, 'sent' | 'failed' | 'skipped' | 'total'> }) {
  const w = (n: number) => ({ width: `${(n / Math.max(1, b.total)) * 100}%` });
  return (
    <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex" role="img" aria-label={`${b.sent} de ${b.total} enviados`}>
      <div className="bg-emerald-500 transition-all" style={w(b.sent)} />
      <div className="bg-red-400 transition-all" style={w(b.failed)} />
      <div className="bg-slate-300 transition-all" style={w(b.skipped)} />
    </div>
  );
}

// The message as the customer sees it in WhatsApp.
export function Bubble({ text, image, buttons = [], photo }: { text: string; image?: string; buttons?: string[]; photo?: boolean }) {
  return (
    <div className="rounded-xl bg-[#efeae2] p-3">
      <div className="max-w-[320px] rounded-lg rounded-tl-none bg-white shadow-sm overflow-hidden">
        {photo &&
          (image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={image} alt="Foto del mensaje" className="w-full max-h-48 object-cover" />
          ) : (
            <div className="h-24 bg-slate-100 flex items-center justify-center text-[12px] text-slate-500">Aquí va la foto</div>
          ))}
        <p className="px-3 py-2 text-[13px] text-slate-800 whitespace-pre-wrap break-words">{text}</p>
        {buttons.map((x) => (
          <p key={x} className="border-t border-slate-100 py-2 text-center text-[13px] font-medium text-sky-600">
            {x}
          </p>
        ))}
      </div>
    </div>
  );
}
