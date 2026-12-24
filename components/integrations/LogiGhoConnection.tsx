'use client';

// Integraciones → Envíos → LogiGho: the address LogiGho posts each guide's changes to (guide created, in transit,
// novelty, delivered…), its "whsec_" key and the last notices. The customer's WhatsApp notices are the flows in
// Automatizaciones («Guía generada», «Pedido en reparto», «Novedad en el envío»).
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import LogiGhoSync, { type SyncInfo } from '@/components/integrations/LogiGhoSync';
import { CheckCircle2, ClipboardCopy, Loader2, Truck } from 'lucide-react';

interface Info {
  canManage: boolean;
  active: boolean;
  hasSecret: boolean;
  url: string;
  log: { at: string; result: string }[];
  api: SyncInfo | null;
}

async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json' } });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
  return d;
}

const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function LogiGhoConnection() {
  const [info, setInfo] = useState<Info | null>(null);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = () => call<Info>('/api/integrations/logigho').then(setInfo, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const run = async (k: string, fn: () => Promise<unknown>) => {
    setBusy(k);
    setError(null);
    setSaved(false);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const activate = () => run('on', () => call('/api/integrations/logigho', { method: 'POST', body: '{}' }));
  const saveSecret = () =>
    run('key', async () => {
      await call('/api/integrations/logigho', { method: 'POST', body: JSON.stringify({ secret }) });
      setSecret('');
      setSaved(true);
    });
  const off = () =>
    run('off', async () => {
      if (!window.confirm('¿Desactivar LogiGho? Konnexa dejará de recibir los estados de las guías.')) return;
      await call('/api/integrations/logigho', { method: 'DELETE' });
    });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info?.url || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
          <Truck className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-900 flex items-center gap-1.5">
            Estados de las guías (LogiGho)
            {info?.hasSecret && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          </p>
          <p className="text-[13px] text-slate-500">
            LogiGho le avisa a Konnexa cada cambio de la guía: creada, admitida, en tránsito, novedad, entregada… Konnexa guarda la guía y su link, mueve el pedido y le escribe al cliente con tus flujos de{' '}
            <Link href="/automations" className="text-sky-700 hover:underline">
              Automatizaciones
            </Link>
            .
          </p>
        </div>
      </div>

      {!info && !error && <Loader2 className="w-4 h-4 animate-spin text-slate-300" />}

      {info && !info.active && (info.canManage ? (
        <button type="button" onClick={activate} disabled={busy !== null} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
          {busy === 'on' && <Loader2 className="w-4 h-4 animate-spin" />} Activar LogiGho
        </button>
      ) : (
        <p className="text-[13px] text-slate-500">Pídele al dueño o a un administrador que active LogiGho.</p>
      ))}

      {info?.active && (
        <div className="space-y-3">
          <div>
            <p className="text-[11.5px] font-medium text-slate-500">Dirección para LogiGho (URL)</p>
            <button type="button" onClick={copy} className="mt-1 w-full flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[11.5px] break-all hover:bg-slate-100">
              <span className="flex-1 min-w-0">{info.url}</span>
              {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <ClipboardCopy className="w-4 h-4 text-slate-400 shrink-0" />}
            </button>
          </div>

          <ol className="list-decimal pl-5 space-y-1 text-[13px] text-slate-600">
            <li>
              En LogiGho entra a <b>Logi Connect → Mis conexiones → Avisos automáticos → Abrir</b> y toca <b>Crear un aviso</b>.
            </li>
            <li>
              Elige <b>Tu sistema</b>, ponle de nombre <b>Konnexa</b> y pega la dirección de arriba. <b>Siguiente</b>.
            </li>
            <li>
              Marca <b>Avisarme todo</b> y <b>Todas tus tiendas</b>. Activa <b>Incluir datos del destinatario</b> (así Konnexa encuentra el pedido por el celular del cliente) y <b>Enviar la descripción de la novedad</b>. <b>Siguiente</b>.
            </li>
            <li>
              Toca <b>Enviar prueba</b>: debe decir «¡Llegó!». Luego <b>Terminar</b>.
            </li>
            <li>
              LogiGho te muestra <b>una sola vez</b> una clave que empieza por <b>whsec_</b>: cópiala y pégala aquí abajo.
            </li>
          </ol>

          {info.canManage && (
            <div className="flex gap-2">
              <input
                type="password"
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-slate-400"
                placeholder={info.hasSecret ? 'Clave guardada (pega otra para cambiarla)' : 'Clave whsec_…'}
                value={secret}
                onChange={(e) => setSecret(e.target.value.trim())}
                autoComplete="new-password"
                spellCheck={false}
              />
              <button type="button" onClick={saveSecret} disabled={busy !== null || !secret} className="h-10 px-4 shrink-0 rounded-lg bg-slate-900 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50">
                {busy === 'key' && <Loader2 className="w-4 h-4 animate-spin" />} Guardar clave
              </button>
            </div>
          )}
          {saved && <p className="text-[12px] text-emerald-700">Clave guardada. Desde ahora Konnexa usa los avisos de LogiGho.</p>}
          {!info.hasSecret && <p className="text-[12px] text-amber-700">Sin la clave, Konnexa recibe los avisos (como la prueba) pero no cambia nada.</p>}

          <div>
            <p className="text-[11.5px] font-medium text-slate-500">Últimos avisos recibidos</p>
            {info.log.length ? (
              <ul className="mt-1 space-y-0.5 text-[12px] text-slate-700">
                {info.log.slice(0, 8).map((l, i) => (
                  <li key={i} className="break-words">
                    <span className="text-slate-400">{when(l.at)} · </span>
                    {l.result}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[12px] text-slate-400">Todavía no ha llegado ninguno.</p>
            )}
          </div>

          <LogiGhoSync info={info.api} canManage={info.canManage} reload={load} />

          {info.canManage && (
            <button type="button" onClick={off} disabled={busy !== null} className="text-[13px] text-red-600 hover:underline disabled:opacity-60">
              Desactivar
            </button>
          )}
        </div>
      )}

      {error && <p className="text-[13px] text-red-600">{error}</p>}
    </div>
  );
}
