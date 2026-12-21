'use client';

// Integraciones → Pregona → "Estados del envío": the two addresses Pregona calls (read whether an order is
// confirmed; post the carrier's status), the key that opens them, the instructions for Pregona's developer and the
// last updates received. The customer's WhatsApp notices are flows in Automatizaciones.
import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardCopy, Eye, EyeOff, Loader2, RefreshCw, Truck } from 'lucide-react';

export interface PregonaHookInfo {
  key: string;
  ordersUrl: string;
  webhookUrl: string;
  log: { at: string; result: string }[];
  lastReadAt?: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function pregonaInstructions(h: Pick<PregonaHookInfo, 'ordersUrl' | 'webhookUrl'>) {
  return `Konnexa ↔ Pregona: estados de los pedidos y del envío

Autenticación (las dos direcciones): encabezado
  Authorization: Bearer <LLAVE DE KONNEXA>
La llave se la enviamos aparte. Sin llave o con otra responde 401.

1) Leer si un pedido está confirmado (antes de despachar)
GET ${h.ordersUrl}?id_externo=<id_externo>
  id_externo: el que Konnexa envió al crear la venta (el número del pedido, ej. CA-46950; en ventas
  antiguas "ord-…"). También sirve el número del pedido, con o sin el prefijo de la página.
  También: ?ids=a,b,c (hasta 100) o sin parámetros (los últimos 200 enviados a Pregona).
Respuesta:
  {"ok": true, "pedido": {"id_externo": "CA-46950", "id_pregona": "SEC-…", "pedido": "SH-1424",
   "estado": "CONFIRMADO", "confirmado": true, "confirmado_en": "2026-12-17T19:30:00Z", "cancelado": false,
   "guia": null, "transportadora": null}}
  estado: PENDIENTE | CONFIRMADO | CANCELADO | ENVIADO | ENTREGADO | DEVUELTO
  404 {"error": "NO_EXISTE"} si el id_externo no es de Konnexa.

2) Avisarnos el estado del envío (webhook)
POST ${h.webhookUrl}
Content-Type: application/json
  {"id_externo": "CA-46950", "guia": "240012345678", "transportadora": "Interrapidísimo",
   "estado": "Guía generada", "novedad": "", "url_guia": "https://…", "fecha": "2026-12-18 10:00:00"}
  - Enviar cada vez que cambie: guía generada, en tránsito, en reparto, novedad, entregado, devuelto.
  - "novedad": el motivo cuando la hay (dirección errada, cliente ausente…); vacío si no.
  - "url_guia": el link de la guía (https), cuando lo haya.
  - Se puede enviar una lista: [{…}, {…}] (hasta 50).
  - Si una venta se partió (50002-1, 50002-2), sirve el id_externo de la parte.
Respuestas: 200 {"ok": true}; 400 faltan datos; 401 llave; 404 id_externo no existe en Konnexa; 500 reintentar.
Reenviar lo mismo no duplica nada.`;
}

export default function PregonaHook({ hook, onChanged }: { hook: PregonaHookInfo; onChanged: (msg: string) => void }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = (what: string, text: string) =>
    navigator.clipboard
      .writeText(text)
      .then(() => (setCopied(what), setTimeout(() => setCopied(null), 1500)))
      .catch(() => setError('No se pudo copiar. Selecciona el texto y cópialo a mano.'));

  const renew = async () => {
    if (!window.confirm('¿Crear una llave nueva? La actual deja de funcionar y tendrás que mandarle la nueva a Pregona.')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/integrations/pregona', { method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ newHookKey: true }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || `HTTP ${res.status}`);
      onChanged('Llave nueva creada. Mándasela a Pregona.');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const row = (label: string, value: string, what: string) => (
    <div>
      <p className="text-[11.5px] font-medium text-slate-500">{label}</p>
      <button type="button" onClick={() => copy(what, value)} className="mt-0.5 flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[11.5px] break-all hover:bg-slate-100">
        <span className="flex-1 min-w-0">{value}</span>
        {copied === what ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <ClipboardCopy className="w-4 h-4 text-slate-400 shrink-0" />}
      </button>
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-3">
      <div className="flex items-start gap-2">
        <Truck className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-slate-900">Estados del envío (Pregona → Konnexa)</p>
          <p className="text-[12px] text-slate-500">
            Pregona lee aquí si el pedido ya está confirmado y nos avisa la guía, el estado de la transportadora y las novedades. Konnexa guarda la guía, mueve el pedido (Enviado, Entregado, Devuelto) y le avisa al cliente.
          </p>
        </div>
      </div>

      <ol className="text-[12.5px] text-slate-700 space-y-1 list-decimal pl-5">
        <li>Mándale al desarrollador de Pregona las instrucciones (botón de abajo).</li>
        <li>Mándale la llave por un canal privado, aparte de las instrucciones.</li>
        <li>
          En{' '}
          <Link href="/automations" className="font-semibold text-brand-navy underline">
            Automatizaciones
          </Link>{' '}
          prende «Guía generada», «Pedido en reparto» y «Novedad en el envío» y elige la plantilla de cada uno: así le llega el WhatsApp al cliente.
        </li>
      </ol>

      <button type="button" onClick={() => copy('doc', pregonaInstructions(hook))} className="h-9 px-3 rounded-lg bg-brand-navy text-white text-[13px] font-semibold inline-flex items-center gap-1.5">
        {copied === 'doc' ? <CheckCircle2 className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />} {copied === 'doc' ? 'Instrucciones copiadas' : 'Copiar instrucciones para Pregona'}
      </button>

      {row('Leer pedidos confirmados (GET)', hook.ordersUrl, 'orders')}
      {row('Webhook de estados del envío (POST)', hook.webhookUrl, 'hook')}

      <div>
        <p className="text-[11.5px] font-medium text-slate-500">Llave (va como «Authorization: Bearer …»)</p>
        <div className="mt-0.5 flex gap-2">
          <button type="button" onClick={() => copy('key', hook.key)} className="flex-1 min-w-0 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left font-mono text-[11.5px] break-all hover:bg-slate-100">
            <span className="flex-1 min-w-0">{show ? hook.key : '•'.repeat(24)}</span>
            {copied === 'key' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <ClipboardCopy className="w-4 h-4 text-slate-400 shrink-0" />}
          </button>
          <button type="button" onClick={() => setShow((v) => !v)} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 text-slate-500 flex items-center justify-center" aria-label={show ? 'Ocultar llave' : 'Ver llave'}>
            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
          <button type="button" onClick={renew} disabled={busy} className="h-9 px-2.5 shrink-0 rounded-lg border border-slate-200 text-[12px] text-slate-600 inline-flex items-center gap-1 disabled:opacity-50" title="Crear una llave nueva">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Nueva
          </button>
        </div>
      </div>

      <div>
        <p className="text-[12px] text-slate-600 mb-2">
          {hook.lastReadAt ? (
            <>
              Pregona revisó tus pedidos por última vez: <b>{when(hook.lastReadAt)}</b>.
            </>
          ) : (
            'Pregona todavía no ha revisado tus pedidos con esta llave.'
          )}
        </p>
        <p className="text-[11.5px] font-medium text-slate-500">Últimos avisos recibidos</p>
        {hook.log.length ? (
          <ul className="mt-1 space-y-0.5 text-[12px] text-slate-700">
            {hook.log.slice(0, 8).map((l, i) => (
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
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
