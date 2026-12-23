'use client';

// Connects the person's phone: a phone with "Avisos en este dispositivo" on gets the numbers sent from the computer.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Smartphone } from 'lucide-react';
import { enablePush, pushState, type PushState } from '@/lib/push-client';
import { onPhone } from '@/components/calls/CallButton';

const HELP: Partial<Record<PushState['status'], string>> = {
  'ios-install': 'En iPhone: toca Compartir → «Agregar a inicio», abre Konnexa desde ese ícono y conéctalo ahí.',
  blocked: 'Los avisos están bloqueados. Toca el ícono junto a la dirección → Permisos → Notificaciones → Permitir, y vuelve a entrar.',
  unsupported: 'Este navegador no recibe avisos. Abre Konnexa en Google Chrome.',
};

export default function PhoneSetup() {
  const [phone, setPhone] = useState<boolean | null>(null);
  const [count, setCount] = useState<number | null>(null); // computer: phones connected
  const [state, setState] = useState<PushState['status'] | null>(null); // phone: this device
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const p = onPhone();
    setPhone(p);
    if (p) {
      pushState().then((s) => setState(s.status));
      return;
    }
    const read = () =>
      fetch('/api/calls/phone', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => d.success && setCount(d.phones))
        .catch(() => {});
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, []);

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      setState((await enablePush()).status);
    } catch (e: any) {
      setError(e?.message || 'No se pudo conectar este celular.');
    } finally {
      setBusy(false);
    }
  };

  if (phone === null || (phone ? state === null : count === null)) return null;
  if (phone ? state === 'on' : count! > 0)
    return (
      <p className="text-[13px] text-emerald-700 flex items-center gap-1.5">
        <CheckCircle2 className="w-4 h-4 shrink-0" /> {phone ? 'Este celular está conectado: recibe los números que envíes desde el computador.' : 'Tu celular está conectado: al tocar «Llamar», el número le llega.'}
      </p>
    );

  return (
    <section className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 flex gap-3 text-[13px] text-slate-700">
      <Smartphone className="w-5 h-5 text-brand-blue shrink-0" />
      {phone ? (
        <div className="min-w-0 space-y-2">
          <p>
            <b className="text-slate-900">Conecta este celular</b> y los números que toques en el computador llegarán aquí. También recibirás los avisos de pedidos y mensajes. Para llamar desde esta pantalla no hace falta.
          </p>
          {HELP[state!] ? (
            <p>{HELP[state!]}</p>
          ) : (
            <button type="button" onClick={connect} disabled={busy} className="h-10 px-4 rounded-xl bg-brand-blue text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Conectar este celular
            </button>
          )}
          {error && <p className="text-red-600">{error}</p>}
        </div>
      ) : (
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-slate-900">Conecta tu celular para llamar desde aquí</p>
          <ol className="list-decimal pl-4 space-y-0.5">
            <li>En tu celular, abre Google Chrome y entra a Konnexa con este mismo usuario.</li>
            <li>
              Abre el menú y toca <b>Llamadas</b>.
            </li>
            <li>
              Toca <b>Conectar este celular</b> y acepta las notificaciones.
            </li>
          </ol>
        </div>
      )}
    </section>
  );
}
