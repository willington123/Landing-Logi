'use client';

// "Llamar": the team member calls the customer from their own phone and SIM (free, it's a normal call). On a phone
// it opens the dialer. On a computer the person's phone dials it (app «Konnexa Llamadas») or gets a notice; with no phone
// connected, or if they prefer it, the one linked to the computer (Windows «Enlace Móvil», Mac with iPhone) — or the
// number can be copied. Then Konnexa asks how it went and notes it in the customer's chat.
import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Phone, X } from 'lucide-react';
import { prettyPhone as pretty } from '@/lib/phone';

export const OUTCOMES: { id: string; label: string }[] = [
  { id: 'answered', label: 'Contestó' },
  { id: 'no_answer', label: 'No contestó' },
  { id: 'busy', label: 'Ocupado / colgó' },
  { id: 'wrong', label: 'Número equivocado' },
];

export const onPhone = () => typeof navigator !== 'undefined' && /android|iphone|ipad|mobile/i.test(navigator.userAgent);

// Where the person talks when they call from a computer (kept in this browser): 'phone', their phone dials it and they
// talk there; 'pc', it opens the calls app of the computer (Windows «Enlace Móvil»), with the sound in its headphones.
export type CallVia = 'phone' | 'pc';
export const callVia = (): CallVia => {
  try {
    return localStorage.getItem('kx_call_via') === 'pc' ? 'pc' : 'phone';
  } catch {
    return 'phone';
  }
};

const post = async (url: string, body: unknown, headers?: Record<string, string>) => {
  const res = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
};
export const noteCall = (to: string, outcome: string, headers?: Record<string, string>) => post('/api/calls/note', { to, outcome }, headers);

// Sends the number to the person's phone. 'dialing': the app dialed it; 'sent': a notice to tap; 'none': no phone
// connected; 'failed': it couldn't be delivered; 'no': the app got it but couldn't dial (say why).
export type PhoneResult = { via: 'dialing' | 'sent' | 'none' | 'failed' | 'no'; error?: string };
export async function sendToPhone(c: { to: string; name?: string | null; orderId?: string }, headers?: Record<string, string>): Promise<PhoneResult> {
  try {
    let d = await post('/api/calls/phone', c, headers);
    if (d.app) {
      const job = `/api/calls/app?phone=${d.app.phone}&job=${d.app.job}`;
      for (let i = 0; i < 28; i++) {
        await new Promise((r) => setTimeout(r, 900));
        const s = await fetch(job, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
        if (s.state === 'dialing') return { via: 'dialing' };
        if (s.state === 'failed') return { via: 'no', error: s.error };
        if (s.state === 'expired') break;
      }
      // Not picked up: give up on it so it isn't dialed later, and send the notice instead.
      const x = await fetch(job, { method: 'DELETE' }).then((r) => r.json()).catch(() => ({}));
      const s = x.cancelled ? {} : await fetch(job, { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
      if (s.state === 'taken' || s.state === 'dialing') return { via: 'dialing' };
      d = await post('/api/calls/phone', { ...c, notice: true }, headers);
    }
    const via = d.sent ? 'sent' : d.phones ? 'failed' : 'none';
    return { via };
  } catch {
    return { via: 'failed' };
  }
}

export default function CallButton({
  phone,
  name,
  headers,
  className,
  orderId,
  label = 'Llamar',
}: {
  phone: string; // country code + number, digits only
  name?: string | null;
  headers?: Record<string, string>;
  className?: string;
  orderId?: string;
  label?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [via, setVia] = useState<'here' | 'pc' | 'sending' | PhoneResult['via']>('here');
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 8) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`+${digits}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const note = async (outcome: string, text: string) => {
    setSaving(outcome);
    setError('');
    try {
      await noteCall(digits, outcome, headers);
      setDone(text);
      setTimeout(() => setOpen(false), 1500);
    } catch (e: any) {
      setError(e?.message || 'No se pudo anotar.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <>
      <a
        href={`tel:+${digits}`}
        onClick={async (e) => {
          setOpen(true);
          setDone('');
          setError('');
          if (onPhone()) return setVia('here');
          if (callVia() === 'pc') return setVia('pc');
          e.preventDefault();
          setVia('sending');
          const r = await sendToPhone({ to: digits, name, orderId }, headers);
          setVia(r.via);
          if (r.via === 'no') setError(r.error || 'El celular no pudo marcar.');
          if (r.via === 'none' || r.via === 'failed') window.location.href = `tel:+${digits}`;
        }}
        title={`Llamar a ${pretty(digits)} desde tu celular`}
        className={className || 'h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5'}
      >
        <Phone className="w-4 h-4" />
        {label}
      </a>

      {open && (
        <div role="status" className="fixed z-[60] top-4 left-1/2 -translate-x-1/2 w-[min(calc(100vw-2rem),400px)] rounded-2xl bg-slate-900 text-white shadow-2xl p-4">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{name || pretty(digits)}</p>
              <p className="text-[12px] text-slate-300">
                {via === 'pc' ? (
                  <>
                    Se abre la app de llamadas de este computador con <b className="text-white">{pretty(digits)}</b>. Si no se abrió,{' '}
                  </>
                ) : via === 'sending' ? (
                  'Enviando a tu celular…'
                ) : via === 'dialing' ? (
                  <>
                    Tu celular está marcando a <b className="text-white">{pretty(digits)}</b>. Si quieres,{' '}
                  </>
                ) : via === 'no' ? (
                  <>El celular no pudo marcar. Puedes marcar tú: {' '}</>
                ) : via === 'sent' ? (
                  <>
                    <b className="text-white">{pretty(digits)}</b> ya está en tu celular: toca el aviso y luego «Llamar». ¿Prefieres hablar por aquí?{' '}
                    <a href={`tel:+${digits}`} className="font-semibold text-sky-300 hover:underline">
                      Abrir en este computador
                    </a>
                    , o{' '}
                  </>
                ) : (
                  <>
                    Llamando desde tu celular a <b className="text-white">{pretty(digits)}</b>. Si no se abrió la llamada,{' '}
                  </>
                )}
                <button type="button" onClick={copy} className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline">
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied ? 'copiado' : 'copia el número'}
                </button>
                .
              </p>
              {via === 'none' && (
                <p className="mt-1 text-[12px] text-slate-300">
                  ¿Quieres que tu celular marque solo?{' '}
                  <Link href="/llamadas" className="font-semibold text-sky-300 hover:underline">
                    Conéctalo en Llamadas
                  </Link>
                  .
                </p>
              )}
              {via === 'failed' && <p className="mt-1 text-[12px] text-amber-200">No se pudo enviar el número a tu celular.</p>}
            </div>
            <button type="button" aria-label="Cerrar" onClick={() => setOpen(false)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          {done ? (
            <p className="mt-3 text-[13px] text-emerald-300 flex items-center gap-1.5">
              <Check className="w-4 h-4" /> Anotado en el chat: {done.toLowerCase()}.
            </p>
          ) : (
            <>
              <p className="mt-3 text-[12px] text-slate-400">Al colgar, ¿cómo te fue? Queda en las notas del chat.</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {OUTCOMES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => note(o.id, o.label)}
                    disabled={saving !== null}
                    className="h-9 rounded-xl bg-slate-700 hover:bg-slate-600 text-[13px] font-semibold disabled:opacity-50"
                  >
                    {saving === o.id ? '…' : o.label}
                  </button>
                ))}
              </div>
            </>
          )}
          {error && <p className="mt-2 text-[12px] text-red-300">{error}</p>}
        </div>
      )}
    </>
  );
}
