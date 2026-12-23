'use client';

// The person's phone. On Android, the app «Konnexa Llamadas» (android/) dials by itself what is sent from the computer;
// it is linked with a one-time code. Without the app (iPhone), the push notices of Konnexa bring the number to tap.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Headphones, Loader2, Smartphone } from 'lucide-react';
import { enablePush, pushState, type PushState } from '@/lib/push-client';
import { callVia, onPhone, type CallVia } from '@/components/calls/CallButton';

export const APP_URL = '/descargas/konnexa-llamadas.apk';
const HELP: Partial<Record<PushState['status'], string>> = {
  'ios-install': 'Toca Compartir → «Agregar a inicio», abre Konnexa desde ese ícono y conéctalo ahí.',
  blocked: 'Los avisos están bloqueados. Permite las notificaciones de Konnexa en los ajustes del navegador y vuelve a entrar.',
  unsupported: 'Este navegador no recibe avisos.',
};
const button = 'h-10 px-4 rounded-xl bg-brand-blue text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-60';
interface CallerPhone {
  id: string;
  name: string;
  alive: boolean;
}

// On a computer the person first chooses where they talk.
export default function PhoneSetup({ onReady }: { onReady?: (ready: boolean) => void }) {
  const [via, setVia] = useState<CallVia | null>(null);
  const [computer, setComputer] = useState(false);
  useEffect(() => {
    setComputer(!onPhone());
    setVia(onPhone() ? 'phone' : callVia());
  }, []);
  const choose = (v: CallVia) => {
    localStorage.setItem('kx_call_via', v);
    setVia(v);
    if (v === 'pc') onReady?.(false);
  };
  if (!via) return null;
  return (
    <div className="space-y-3">
      {computer && (
        <div role="radiogroup" aria-label="¿Por dónde quieres hablar?" className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="font-semibold text-slate-900">Hablar por:</span>
          {(
            [
              ['pc', 'El computador', Headphones],
              ['phone', 'El celular', Smartphone],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={via === id}
              onClick={() => choose(id)}
              className={`h-10 px-3 rounded-xl border font-semibold inline-flex items-center gap-1.5 ${via === id ? 'border-brand-blue bg-blue-50 text-brand-blue' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
      )}
      {via === 'pc' ? <ComputerCalls /> : <PhoneCalls onReady={onReady} />}
    </div>
  );
}

// Windows «Enlace Móvil» (Phone Link): the call goes through the person's SIM and sounds on the computer.
function ComputerCalls() {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(localStorage.getItem('kx_call_pc_ok') !== '1'), []);
  const show = (v: boolean) => {
    localStorage.setItem('kx_call_pc_ok', v ? '0' : '1');
    setOpen(v);
  };
  if (!open)
    return (
      <p className="text-[13px] text-slate-600">
        «Llamar» abre Enlace Móvil: hablas por los auriculares del computador, con tu SIM.{' '}
        <button type="button" onClick={() => show(true)} className="font-semibold text-brand-blue hover:underline">
          Ver los pasos
        </button>
      </p>
    );
  return (
    <section className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-[13px] text-slate-700 space-y-3">
      <p>
        <b className="text-slate-900">Prepáralo una sola vez.</b> Hablas por los auriculares del computador, con tu SIM. Necesitas Windows con Bluetooth y un Android.
      </p>
      <ol className="list-decimal pl-4 space-y-2">
        <li>
          Enciende el Bluetooth en los dos. En el computador abre <b>Enlace Móvil</b> (búscalo en Inicio) y elige <b>Android</b>.{' '}
          <a href="https://apps.microsoft.com/detail/9NMPJ99VJBWV" target="_blank" rel="noreferrer" className="font-semibold text-brand-blue hover:underline">
            ¿No lo tienes?
          </a>
        </li>
        <li>
          En el celular abre{' '}
          <a href="https://play.google.com/store/apps/details?id=com.microsoft.appmanager" target="_blank" rel="noreferrer" className="font-semibold text-brand-blue hover:underline">
            Enlace a Windows
          </a>
          , escanea el código del computador y acepta los permisos.
        </li>
        <li>
          En Enlace Móvil entra a <b>Llamadas</b>, sigue los pasos y llama a un conocido. Debes oírlo en el computador.
        </li>
        <li>
          Vuelve aquí y toca <b>Llamar</b> en un pedido. Si Windows pregunta con qué app, elige <b>Enlace Móvil</b> y marca <b>Siempre</b>.
        </li>
      </ol>
      <button type="button" className={button} onClick={() => show(false)}>
        Ya quedó
      </button>
    </section>
  );
}

function PhoneCalls({ onReady }: { onReady?: (ready: boolean) => void }) {
  const [phones, setPhones] = useState<CallerPhone[] | null>(null);
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tell = useRef(onReady);
  tell.current = onReady;

  const show = useCallback((list: CallerPhone[]) => {
    setPhones(list);
    tell.current?.(list.some((p) => p.alive));
  }, []);
  const read = useCallback(
    () =>
      fetch('/api/calls/app', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => d.success && show(d.phones))
        .catch(() => {}),
    [show],
  );
  // While a code is on screen it looks often, to say so as soon as the phone connects.
  useEffect(() => {
    read();
    const t = setInterval(() => document.visibilityState === 'visible' && read(), code ? 4000 : 30000);
    return () => clearInterval(t);
  }, [read, code]);
  const count = phones?.length || 0;
  useEffect(() => {
    if (count) {
      setCode('');
      setOpen(false);
    }
  }, [count]);

  const ask = async (method: 'POST' | 'DELETE', query = '') => {
    setBusy(true);
    setError('');
    try {
      const d = await fetch(`/api/calls/app${query}`, { method }).then((r) => r.json());
      if (!d.success) throw new Error(d.error);
      if (d.code) setCode(d.code);
      if (d.phones) show(d.phones);
    } catch (e: any) {
      setError(e?.message || 'No se pudo. Intenta otra vez.');
    } finally {
      setBusy(false);
    }
  };

  if (!phones) return null;
  return (
    <div className="space-y-2">
      {phones.map((p) => (
        <p key={p.id} className={`text-[13px] flex flex-wrap items-center gap-x-1.5 gap-y-1 ${p.alive ? 'text-emerald-700' : 'text-amber-700'}`}>
          {p.alive ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <Smartphone className="w-4 h-4 shrink-0" />}
          {p.alive ? `${p.name} está listo: al tocar «Llamar» en el computador, marca solo.` : `${p.name} no responde. Abre en él la app Konnexa Llamadas y revisa que diga «Listo para llamar».`}
          <button type="button" disabled={busy} onClick={() => ask('DELETE', `?phone=${p.id}`)} className="font-semibold text-slate-500 hover:underline">
            Desconectar
          </button>
        </p>
      ))}
      {!phones.length && (
        <section className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 flex gap-3 text-[13px] text-slate-700">
          <Smartphone className="w-5 h-5 text-brand-blue shrink-0" />
          <div className="min-w-0 space-y-3">
            <p>
              <b className="text-slate-900">Haz que tu Android marque solo.</b> Instala la app Konnexa Llamadas: tocas «Llamar» en el computador y tu celular llama con tu SIM, sin tocarlo.
            </p>
            {!open ? (
              <button type="button" className={button} onClick={() => setOpen(true)}>
                Conectar mi Android
              </button>
            ) : (
              <ol className="list-decimal pl-4 space-y-2">
                <li>
                  En el celular, abre <b>konnexa.lat/llamadas</b> en Chrome y descarga la app:{' '}
                  <a href={APP_URL} download className="font-semibold text-brand-blue hover:underline inline-flex items-center gap-1">
                    <Download className="w-3.5 h-3.5" /> Descargar para Android
                  </a>
                </li>
                <li>Abre el archivo e instálala. Android pedirá permiso para instalar desde Chrome: acéptalo.</li>
                <li>
                  Escribe este código en la app:{' '}
                  {code ? (
                    <b className="block mt-1 text-2xl tracking-widest tabular-nums text-slate-900">
                      {code.slice(0, 4)} {code.slice(4)}
                    </b>
                  ) : (
                    <button type="button" className={`${button} mt-1`} disabled={busy} onClick={() => ask('POST')}>
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />} Ver código
                    </button>
                  )}
                  {code && <span className="block">Vence en 10 minutos y sirve una sola vez.</span>}
                </li>
                <li>Acepta los permisos que pide la app hasta que diga «Listo para llamar».</li>
              </ol>
            )}
            <Notices />
          </div>
        </section>
      )}
      {error && <p className="text-[13px] text-red-600">{error}</p>}
    </div>
  );
}

// Only on a phone: the number as a notice to tap, without installing the app.
function Notices() {
  const [state, setState] = useState<PushState['status'] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (onPhone()) pushState().then((s) => setState(s.status));
  }, []);
  if (!state) return null;
  if (state === 'on') return <p>Este celular recibe avisos: sin la app, el número te llega como aviso y tú tocas «Llamar».</p>;
  return (
    <details>
      <summary className="cursor-pointer font-semibold text-slate-900">¿iPhone, o prefieres no instalar nada?</summary>
      <p className="mt-1">El número puede llegarte como aviso y tú tocas «Llamar». También recibirás los avisos de pedidos y mensajes.</p>
      {HELP[state] ? (
        <p className="mt-1">{HELP[state]}</p>
      ) : (
        <button
          type="button"
          className="mt-1 font-semibold text-brand-blue hover:underline"
          onClick={() =>
            enablePush()
              .then((s) => setState(s.status))
              .catch((e) => setError(e?.message || 'No se pudo activar.'))
          }
        >
          Recibir avisos en este celular
        </button>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </details>
  );
}
