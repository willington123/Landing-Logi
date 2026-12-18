'use client';

// "Llamar": a team member calls the customer's phone through the store's Zadarma account. Konnexa opens Zadarma's
// web phone (bottom right) and asks Zadarma to ring that line first; when the advisor answers there (or in the
// Zadarma app on the phone), Zadarma dials the customer. The call is noted in the customer's chat.
import React, { useState } from 'react';
import Link from 'next/link';
import { Loader2, Phone, X } from 'lucide-react';

type Stage = 'idle' | 'starting' | 'ringing';

const LIB = 'https://my.zadarma.com/webphoneWebRTCWidget/v8/js/loader-phone-lib.js?v=23';
const FN = 'https://my.zadarma.com/webphoneWebRTCWidget/v8/js/loader-phone-fn.js?v=23';

const loadScript = (src: string) =>
  new Promise<void>((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('No se pudo abrir el teléfono web de Zadarma. Revisa el internet.'));
    document.head.appendChild(s);
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Zadarma's web phone, once per page (and per line). Returns true when it was just opened (it needs a moment to connect).
let phoneFor: string | null = null;
async function openWebPhone(headers?: Record<string, string>): Promise<boolean> {
  const res = await fetch('/api/calls/zadarma', { cache: 'no-store', headers: headers || {} });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { setup: d.code === 'not_connected' });
  if (phoneFor === d.sip) return false;
  await loadScript(LIB);
  await loadScript(FN);
  const fn = (window as any).zadarmaWidgetFn;
  if (typeof fn !== 'function') throw new Error('No se pudo abrir el teléfono web de Zadarma.');
  fn(d.key, d.sip, 'rounded', 'es', true, "{right:'10px',bottom:'5px'}");
  phoneFor = d.sip;
  return true;
}

const pretty = (digits: string) => `+${digits}`;

export default function CallButton({
  phone,
  name,
  headers,
  className,
  label = 'Llamar',
}: {
  phone: string; // country code + number, digits only
  name?: string | null;
  headers?: Record<string, string>;
  className?: string;
  label?: React.ReactNode;
}) {
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<{ text: string; setup?: boolean } | null>(null);
  const digits = (phone || '').replace(/\D/g, '');

  const start = async () => {
    if (stage === 'starting') return;
    setError(null);
    setStage('starting');
    try {
      // Let the browser use the microphone now, so the web phone can answer.
      if (navigator.mediaDevices?.getUserMedia) {
        const ok = await navigator.mediaDevices
          .getUserMedia({ audio: true })
          .then((s) => (s.getTracks().forEach((t) => t.stop()), true))
          .catch(() => false);
        if (!ok) throw new Error('El navegador no dejó usar el micrófono: permítelo en el candado de la barra de direcciones.');
      }
      if (await openWebPhone(headers)) await sleep(3000);
      const res = await fetch('/api/calls/zadarma', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(headers || {}) },
        body: JSON.stringify({ to: digits }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { setup: d.code === 'not_connected' });
      setStage('ringing');
    } catch (e: any) {
      setStage('idle');
      setError({ text: e?.message || 'No se pudo llamar.', setup: Boolean(e?.setup) });
    }
  };

  if (digits.length < 8) return null;

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={stage === 'starting'}
        title={`Llamar a ${pretty(digits)}`}
        className={className || 'h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5 disabled:opacity-60'}
      >
        {stage === 'starting' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
        {label}
      </button>

      {(stage !== 'idle' || error) && (
        <div role="status" className="fixed z-[60] top-4 left-1/2 -translate-x-1/2 w-[min(calc(100vw-2rem),400px)] rounded-2xl bg-slate-900 text-white shadow-2xl p-4">
          <div className="flex items-start gap-3">
            <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${error ? 'bg-red-500' : stage === 'ringing' ? 'bg-emerald-500' : 'bg-slate-700'}`}>
              <Phone className={`w-5 h-5 ${stage === 'ringing' ? 'animate-pulse' : ''}`} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{name || pretty(digits)}</p>
              <p className="text-[12px] text-slate-300">
                {error
                  ? error.text
                  : stage === 'starting'
                    ? 'Preparando la llamada…'
                    : 'Contesta en el teléfono de Zadarma (abajo a la derecha) o en la app Zadarma: al contestar, Zadarma marca al cliente. Queda anotado en las notas del chat.'}
              </p>
              {error?.setup && (
                <Link href="/integrations" className="mt-1 inline-block text-[12px] font-semibold text-sky-300 hover:underline">
                  Ir a Integraciones → Llamadas
                </Link>
              )}
            </div>
            {stage !== 'starting' && (
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => {
                  setStage('idle');
                  setError(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
