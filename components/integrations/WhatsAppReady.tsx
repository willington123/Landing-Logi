'use client';

// "Deja listo tu WhatsApp": the steps after connecting the number. The next one is open, with its button;
// each step is marked by what Meta and the chats say. Once all are done it folds into one line.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, CheckCircle2, Clock, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { readyDone, readyNext, type ReadyId, type ReadyStep } from '@/lib/wa-ready';

interface Info {
  connected: boolean;
  steps: ReadyStep[];
  unverified?: boolean; // Meta says the store's business portfolio isn't verified
  appointments: boolean;
  phone: string | null;
  wabaId: string | null;
  preset: { name: string; language: string };
}

async function call(url: string, method = 'GET', body?: unknown) {
  const r = await fetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.success) throw new Error(d.error || `HTTP ${r.status}`);
  return d;
}

const TITLE: Record<ReadyId, string> = {
  number: 'Número conectado',
  receive: 'Recibe tu primer mensaje',
  payment: 'Método de pago en Meta',
  name: 'Nombre que ven tus clientes',
  template: 'Plantilla de confirmación',
  test: 'Envía una prueba a tu celular',
};
const primary = 'h-10 sm:h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50';
const ghost = 'h-10 sm:h-9 px-4 rounded-lg border border-slate-200 bg-white text-slate-700 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50';

// Not a step: replies work without it, and the store may not have company papers.
const Unverified = () => (
  <div className="px-4 py-3 bg-amber-50 text-[12.5px] leading-relaxed text-amber-900">
    <p className="max-w-prose">
      <strong className="font-semibold">Tu negocio no está verificado en Meta.</strong> Puedes responderles a tus clientes. Para escribirles primero con plantillas, Meta empieza con un límite de 250 clientes al
      día; verificarte lo sube a 2.000. Si la prueba no sale, verifica primero.
    </p>
    <a href="https://business.facebook.com/settings/security" target="_blank" rel="noreferrer" className="mt-1.5 font-semibold underline inline-flex items-center gap-1 hit">
      Verificar mi negocio en Meta <ExternalLink className="w-3.5 h-3.5" />
    </a>
  </div>
);

export default function WhatsAppReady({ canManage, onChanged }: { canManage: boolean; onChanged: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<ReadyId | null>(null);
  const [watch, setWatch] = useState(0); // checks left while waiting for a message or a delivery
  const alive = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await call('/api/whatsapp/ready');
      if (alive.current) setInfo(d.connected ? d : null), setError(null);
    } catch (e: any) {
      if (alive.current) setError(e.message);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);
  // After writing to the number or sending the test: look every 8 s, for about two minutes.
  useEffect(() => {
    if (watch <= 0) return;
    const t = setTimeout(async () => {
      if (!document.hidden) await load();
      setWatch((n) => n - 1);
    }, 8000);
    return () => clearTimeout(t);
  }, [watch, load]);
  const state = (id: ReadyId) => info?.steps.find((s) => s.id === id)?.state;
  useEffect(() => {
    if (watch > 0 && info?.steps.every((s) => readyDone(s) || s.id === 'name')) setWatch(0);
  }, [info, watch]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setPicked(null);
      await load();
      onChanged();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!info)
    return error ? (
      <p className="text-xs text-slate-500">
        No se pudo revisar qué le falta a tu WhatsApp: {error}{' '}
        <button type="button" onClick={load} className="font-semibold text-brand-navy hover:underline hit">
          Reintentar
        </button>
      </p>
    ) : (
      <p className="rounded-xl border border-slate-200 px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-slate-300" /> Revisando qué le falta a tu WhatsApp…
      </p>
    );

  const steps = info.steps;
  const done = steps.filter(readyDone).length;
  if (done === steps.length)
    return (
      <div className="rounded-xl border border-emerald-200 overflow-hidden">
        <p className="bg-emerald-50/60 px-4 py-3 text-[13px] text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>
            <strong className="font-semibold">Tu WhatsApp está listo.</strong> Recibe mensajes y puede enviar.
          </span>
        </p>
        {info.unverified && <Unverified />}
      </div>
    );

  const next = readyNext(steps);
  const open = steps.find((s) => s.id === picked && !readyDone(s))?.id || next?.id || null;
  const manager = `https://business.facebook.com/wa/manage/home/${info.wabaId ? `?waba_id=${info.wabaId}` : ''}`;
  const names = `https://business.facebook.com/wa/manage/phone-numbers/${info.wabaId ? `?waba_id=${info.wabaId}` : ''}`;
  const digits = (info.phone || '').replace(/\D/g, '');

  const actions = (s: ReadyStep) => {
    if (s.id === 'receive')
      return digits ? (
        <>
          <a href={`https://wa.me/${digits}?text=Hola`} target="_blank" rel="noreferrer" onClick={() => setWatch(15)} className={primary}>
            Escribirle a {info.phone} <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button type="button" onClick={() => (load(), setWatch(15))} className={ghost}>
            Ya le escribí
          </button>
        </>
      ) : null;
    if (s.id === 'payment')
      return (
        <>
          <a href={manager} target="_blank" rel="noreferrer" className={primary}>
            Agregar la tarjeta en Meta <ExternalLink className="w-3.5 h-3.5" />
          </a>
          {canManage && s.state === 'todo' && (
            <button type="button" disabled={busy} onClick={() => act(() => call('/api/whatsapp/ready', 'POST', { paid: true }))} className={ghost}>
              Ya la agregué
            </button>
          )}
        </>
      );
    if ((s.id === 'name' || s.id === 'number') && s.state === 'problem')
      return (
        <a href={names} target="_blank" rel="noreferrer" className={primary}>
          Corregirlo en Meta <ExternalLink className="w-3.5 h-3.5" />
        </a>
      );
    if (s.id === 'template' && s.action) {
      if (s.action === 'edit' || !canManage)
        return (
          <Link href="/plantillas" className={primary}>
            Ir a Plantillas
          </Link>
        );
      const run = () =>
        s.action === 'create'
          ? call('/api/integrations/whatsapp/templates', 'POST', { preset: info.appointments ? 'appointment' : 'confirm' })
          : call('/api/integrations/whatsapp', 'PUT', { confirmTemplate: info.preset.name, templateLang: info.preset.language });
      return (
        <>
          <button type="button" disabled={busy} onClick={() => act(run)} className={primary}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {s.action === 'create' ? 'Crear la plantilla' : 'Usar esta plantilla'}
          </button>
          <Link href="/plantillas" className={ghost}>
            Elegir otra
          </Link>
        </>
      );
    }
    if (s.id === 'test' && (s.state === 'todo' || s.state === 'problem') && state('template') === 'ok')
      return (
        <form
          className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => call('/api/whatsapp/test', 'POST', { phone, kind: 'confirm' }).then(() => setWatch(15)));
          }}
        >
          <input
            type="tel"
            aria-label="Tu celular"
            placeholder="+57 300 123 4567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="h-10 sm:h-9 sm:w-52 text-[13px] bg-white border border-slate-200 rounded-lg px-3 outline-none focus:border-brand-navy/40 focus:ring-2 focus:ring-brand-navy/10"
          />
          <button disabled={busy || phone.replace(/\D/g, '').length < 10} className={primary}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Enviar prueba
          </button>
        </form>
      );
    return null;
  };

  return (
    <section className="rounded-xl border border-slate-200 overflow-hidden" aria-label="Deja listo tu WhatsApp">
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-slate-900">Deja listo tu WhatsApp</p>
          <p className="text-[12px] text-slate-500">
            {done} de {steps.length} pasos listos{!next && '. Lo que falta depende de Meta'}
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="text-[12px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 hit">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Revisar otra vez
        </button>
      </div>
      {info.unverified && <Unverified />}
      <ol className="border-t border-slate-100 divide-y divide-slate-100">
        {steps.map((s, i) => {
          const isOpen = s.id === open;
          const fin = readyDone(s);
          const dot = fin ? 'bg-emerald-500 text-white' : s.state === 'problem' ? 'bg-red-600 text-white' : s.state === 'wait' ? 'bg-amber-100 text-amber-700' : isOpen ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600';
          const title = s.id === 'template' && info.appointments ? 'Plantilla de recordatorio' : TITLE[s.id];
          const label = s.state === 'optional' ? 'Opcional' : s.state === 'wait' ? 'En espera' : s.state === 'problem' ? 'Por arreglar' : null;
          return (
            <li key={s.id} className={`px-4 py-3 flex gap-3 ${isOpen ? 'bg-slate-50' : ''}`}>
              <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-semibold ${dot}`}>
                {fin ? <Check className="w-3.5 h-3.5" aria-label="Listo" /> : s.state === 'problem' ? <AlertTriangle className="w-3.5 h-3.5" /> : s.state === 'wait' ? <Clock className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] leading-6 text-slate-900 flex flex-wrap items-center gap-x-2">
                  {!isOpen && s.state === 'todo' ? (
                    <button type="button" onClick={() => setPicked(s.id)} className="font-medium hover:underline hit">
                      {title}
                    </button>
                  ) : (
                    <span className={fin ? 'text-slate-600' : 'font-semibold'}>{title}</span>
                  )}
                  {label && <span className={`text-[11px] font-medium ${s.state === 'problem' ? 'text-red-700' : s.state === 'wait' ? 'text-amber-700' : 'text-slate-500'}`}>{label}</span>}
                </p>
                {(isOpen || s.state === 'problem' || s.state === 'wait') && <p className="text-[12.5px] text-slate-600 leading-relaxed max-w-prose">{s.text}</p>}
                {(isOpen || s.state === 'problem') && <div className="mt-2.5 flex flex-col sm:flex-row flex-wrap gap-2 empty:hidden">{actions(s)}</div>}
                {isOpen && s.id === 'payment' && <p className="mt-2 text-[12px] text-slate-500">En Meta: tu cuenta de WhatsApp → Configuración de pagos → Agregar método de pago.</p>}
                {isOpen && watch > 0 && s.id === 'receive' && (
                  <p role="status" className="mt-2 text-[12px] text-slate-500 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Esperando el mensaje…
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert" className="px-4 py-3 border-t border-slate-100 text-xs text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
