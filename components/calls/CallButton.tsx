'use client';

// "Llamar": a team member calls the customer's phone from the browser (Twilio Voice SDK, the store's Twilio
// account). While the call lasts a small bar stays at the bottom of the screen with the time, mute and hang up.
// When it ends, Konnexa notes the call in the customer's chat (internal notes).
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';

type Stage = 'idle' | 'starting' | 'ringing' | 'live' | 'ended';

// Twilio's errors in plain words (the usual ones); anything else as Twilio says it.
const explain = (e: any): string => {
  const code = Number(e?.code);
  const msg = String(e?.message || e?.name || '');
  if (code === 31208 || code === 31401 || /permission|NotAllowed/i.test(msg)) return 'El navegador no dejó usar el micrófono: permítelo en el candado de la barra de direcciones.';
  if (code === 20101 || code === 20104 || code === 31204 || code === 31205) return 'Twilio no aceptó la conexión. Vuelve a conectar Twilio en Integraciones → Llamadas.';
  if (code === 31005 || code === 31009 || code === 53000) return 'Se perdió la conexión con Twilio. Revisa el internet e intenta de nuevo.';
  if (code === 31486) return 'El número está ocupado.';
  return msg || 'No se pudo llamar.';
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
  const [muted, setMuted] = useState(false);
  const [secs, setSecs] = useState(0);
  const [outcome, setOutcome] = useState('');
  const device = useRef<any>(null);
  const call = useRef<any>(null);
  const digits = (phone || '').replace(/\D/g, '');

  useEffect(() => {
    if (stage !== 'live') return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  // Leaving the page hangs up.
  useEffect(
    () => () => {
      try {
        call.current?.disconnect();
        device.current?.destroy();
      } catch {}
    },
    [],
  );

  const finish = (text: string) => {
    setOutcome(text);
    setStage('ended');
    try {
      device.current?.destroy();
    } catch {}
    device.current = null;
    call.current = null;
  };

  const start = async () => {
    if (stage !== 'idle' && stage !== 'ended') return;
    setError(null);
    setMuted(false);
    setSecs(0);
    setOutcome('');
    setStage('starting');
    try {
      const res = await fetch('/api/calls/token', { cache: 'no-store', headers: headers || {} });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) {
        setStage('idle');
        setError({ text: d.error || `HTTP ${res.status}`, setup: d.code === 'not_connected' });
        return;
      }
      const { Device } = await import('@twilio/voice-sdk');
      const dev = new Device(d.token, { codecPreferences: ['opus', 'pcmu'] as any, logLevel: 'error' as any });
      device.current = dev;
      dev.on('error', (e: any) => {
        if (call.current) return;
        finish('');
        setError({ text: explain(e) });
      });
      const c = await dev.connect({ params: { To: `+${digits}` } });
      call.current = c;
      setStage('ringing');
      c.on('accept', () => setStage('live'));
      c.on('disconnect', () => finish('Llamada terminada.'));
      c.on('cancel', () => finish('Llamada cancelada.'));
      c.on('reject', () => finish('El cliente rechazó la llamada.'));
      c.on('error', (e: any) => {
        finish('');
        setError({ text: explain(e) });
      });
    } catch (e: any) {
      finish('');
      setError({ text: explain(e) });
    }
  };

  const hangUp = () => {
    try {
      call.current?.disconnect();
    } catch {}
    if (!call.current) finish('Llamada terminada.');
  };
  const toggleMute = () => {
    if (!call.current) return;
    call.current.mute(!muted);
    setMuted(!muted);
  };

  if (digits.length < 8) return null;
  const busy = stage === 'starting' || stage === 'ringing' || stage === 'live';

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        title={`Llamar a ${pretty(digits)}`}
        className={className || 'h-9 px-3 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:border-slate-300 inline-flex items-center gap-1.5 disabled:opacity-60'}
      >
        {stage === 'starting' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
        {label}
      </button>

      {(busy || stage === 'ended' || error) && (
        <div role="status" className="fixed z-[60] bottom-4 left-1/2 -translate-x-1/2 w-[min(calc(100vw-2rem),380px)] rounded-2xl bg-slate-900 text-white shadow-2xl p-4">
          <div className="flex items-start gap-3">
            <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${stage === 'live' ? 'bg-emerald-500' : error ? 'bg-red-500' : 'bg-slate-700'}`}>
              <Phone className={`w-5 h-5 ${stage === 'ringing' ? 'animate-pulse' : ''}`} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold truncate">{name || pretty(digits)}</p>
              <p className="text-[12px] text-slate-300">
                {error
                  ? error.text
                  : stage === 'starting'
                    ? 'Preparando la llamada…'
                    : stage === 'ringing'
                      ? `Llamando a ${pretty(digits)}…`
                      : stage === 'live'
                        ? `En llamada · ${mmss(secs)}`
                        : `${outcome}${secs ? ` Duró ${mmss(secs)}.` : ''} Se anota en las notas del chat.`}
              </p>
              {error?.setup && (
                <Link href="/integrations" className="mt-1 inline-block text-[12px] font-semibold text-sky-300 hover:underline">
                  Ir a Integraciones → Llamadas
                </Link>
              )}
            </div>
            {!busy && (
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
          {busy && stage !== 'starting' && (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={toggleMute}
                disabled={stage !== 'live'}
                className="flex-1 h-10 rounded-xl bg-slate-700 hover:bg-slate-600 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />} {muted ? 'Activar micrófono' : 'Silenciar'}
              </button>
              <button type="button" onClick={hangUp} className="flex-1 h-10 rounded-xl bg-red-600 hover:bg-red-700 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5">
                <PhoneOff className="w-4 h-4" /> Colgar
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
