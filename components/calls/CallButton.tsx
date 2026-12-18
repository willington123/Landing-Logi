'use client';

// "Llamar": a team member calls the customer's phone through the store's Zadarma account. Konnexa opens Zadarma's
// web phone (bottom right) and dials the customer from it. If the web phone doesn't connect, Zadarma rings the
// team's line first (callback; the web phone or the Zadarma app) and then the customer. Noted in the customer's chat.
import React, { useState } from 'react';
import Link from 'next/link';
import { Loader2, Phone, X } from 'lucide-react';

type Stage = 'idle' | 'starting' | 'ringing';

const LIB = 'https://my.zadarma.com/webphoneWebRTCWidget/v9/js/loader-phone-lib.js?sub_v=3';
const FN = 'https://my.zadarma.com/webphoneWebRTCWidget/v9/js/loader-phone-fn.js?sub_v=2';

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
const waitFor = async (ok: () => boolean, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    try {
      if (ok()) return true;
    } catch {}
  }
  return false;
};

const w = () => window as any;
// What the web phone says when it can't work (e.g. its WebRTC integration is off).
const widgetError = () => (document.querySelector('.zdrm-webrtc-error')?.textContent || '').trim().slice(0, 200);
// The web phone is set up for the line and can dial. Zadarma v9 connects the line (JsSIP) only when dialing,
// so "ready" is: started for a SIP line, its number box exists and it shows no error.
const phoneReady = () => Boolean(w().zdrmWPhI?.apiWidget && w().zdrmWebPhone?.sipId && document.getElementById('zdrm-webphone-phonenumber-input') && !widgetError());

// Zadarma's web phone, once per page (and per line). Its loader adds more scripts on its own, so wait for them.
let phoneFor: string | null = null;
async function openWebPhone(headers?: Record<string, string>) {
  const res = await fetch('/api/calls/zadarma', { cache: 'no-store', headers: headers || {} });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { setup: d.code === 'not_connected' });
  if (phoneFor === d.sip) return;
  await loadScript(LIB);
  await loadScript(FN);
  const loaded = await waitFor(() => typeof w().zadarmaWidgetFn === 'function' && typeof w().zdrmWebrtcPhoneInterface === 'function' && typeof w().ZadarmaWebphoneAPI === 'function', 15000);
  if (!loaded) throw new Error('El teléfono web de Zadarma no terminó de cargar. Revisa el internet e intenta de nuevo.');
  w().zadarmaWidgetFn(d.key, d.sip, 'rounded', 'es', true, { right: '10px', bottom: '5px' });
  phoneFor = d.sip;
}

// Dial from the web phone itself (what its own "call" button does). False if it isn't connected yet.
function dial(digits: string) {
  if (!phoneReady()) return false;
  const input = document.getElementById('zdrm-webphone-phonenumber-input') as HTMLInputElement;
  input.value = digits;
  w().zdrmWPhI.callNum();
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
  const [mode, setMode] = useState<'direct' | 'callback'>('direct');
  const [phoneError, setPhoneError] = useState('');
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
      await openWebPhone(headers);
      // Straight from the browser when the web phone connects; otherwise Zadarma rings the team's line first (callback).
      // A moment after it's set up, Zadarma checks the key and the line: give it time to show an error.
      const ready = (await waitFor(phoneReady, 12000)) && (await sleep(1200), true);
      const direct = ready && dial(digits);
      const res = await fetch('/api/calls/zadarma', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(headers || {}) },
        body: JSON.stringify({ to: digits, direct }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw Object.assign(new Error(d.error || `HTTP ${res.status}`), { setup: d.code === 'not_connected' });
      setMode(direct ? 'direct' : 'callback');
      // Why the web phone didn't connect, as Zadarma shows it (e.g. its WebRTC integration is off).
      setPhoneError(direct ? '' : widgetError());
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
                    : mode === 'direct'
                      ? 'Llamando desde el teléfono de Zadarma (abajo a la derecha): ahí hablas y cuelgas. Queda anotado en las notas del chat.'
                      : 'Contesta en el teléfono de Zadarma (abajo a la derecha) o en la app Zadarma: al contestar, Zadarma marca al cliente. Queda anotado en las notas del chat.'}
              </p>
              {stage === 'ringing' && mode === 'callback' && phoneError && (
                <p className="mt-1 text-[12px] text-amber-300">
                  El teléfono web de Zadarma no se conectó ({phoneError}). Revisa en my.zadarma.com → Integrations and API → WebRTC que esté activo para este sitio.
                </p>
              )}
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
